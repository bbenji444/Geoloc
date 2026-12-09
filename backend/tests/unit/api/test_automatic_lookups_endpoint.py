"""``/api/v1/automatic-lookups``: forma camelCase, errores y sin caché."""

from collections.abc import AsyncIterator
from datetime import datetime

import httpx2
import pytest

from app.api.v1.automatic_lookups import get_automatic_lookups
from app.application.clock import MEXICO_CITY
from app.application.use_cases.automatic_lookups import ManageAutomaticLookups
from app.core.config import Settings
from app.main import create_app
from tests.unit.fake_automatic import FakeAutomaticStore

pytestmark = pytest.mark.anyio

URL = "/api/v1/automatic-lookups"
NOW = datetime(2026, 12, 1, 8, 0, tzinfo=MEXICO_CITY)
BODY = {
    "query": "55 5000 0001",
    "source": "fuente_a",
    "note": "Caso 123",
    "times": ["07:00", "15:00", "23:00"],
    "days": [],
    "endsOn": "2026-12-07",
    "notifyEmail": True,
    "isActive": True,
}


@pytest.fixture
def store() -> FakeAutomaticStore:
    return FakeAutomaticStore(NOW)


@pytest.fixture
async def client(store: FakeAutomaticStore) -> AsyncIterator[httpx2.AsyncClient]:
    application = create_app(Settings(auth_mode="dev"))
    manage = ManageAutomaticLookups(store, lambda: store.now)
    application.dependency_overrides[get_automatic_lookups] = lambda: manage
    async with httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=application), base_url="http://localhost"
    ) as http:
        yield http


async def test_crear_y_listar_en_camel_case(client: httpx2.AsyncClient) -> None:
    created = await client.post(URL, json=BODY)
    listed = await client.get(URL)

    assert created.status_code == 201
    item = created.json()
    assert item["query"] == "5550000001"
    assert item["times"] == ["07:00", "15:00", "23:00"]
    assert item["endsOn"] == "2026-12-07"
    assert item["totalRuns"] == 20
    assert item["runsPerDay"] == 3
    assert item["upcoming"][0].startswith("2026-12-01T15:00:00")
    assert item["lastRun"] is None
    assert created.headers["cache-control"] == "no-store"
    body = listed.json()
    assert body["dailyRuns"] == 3
    assert "dailyLimit" not in body
    assert [row["id"] for row in body["items"]] == [item["id"]]
    assert listed.headers["cache-control"] == "no-store"


async def test_las_reglas_regresan_422_con_el_campo(client: httpx2.AsyncClient) -> None:
    past = await client.post(URL, json={**BODY, "endsOn": "2026-11-30"})
    bad_time = await client.post(URL, json={**BODY, "times": ["7 de la mañana"]})

    assert past.status_code == 422
    error = past.json()["error"]
    assert error["code"] == "invalid_schedule"
    assert error["details"]["problemas"][0]["campo"] == "endsOn"
    assert bad_time.json()["error"]["details"]["problemas"][0]["campo"] == "times"


async def test_sin_consultas_por_hacer_regresa_422_al_crear_y_al_editar(
    client: httpx2.AsyncClient, store: FakeAutomaticStore
) -> None:
    today_only = {**BODY, "endsOn": "2026-12-01"}
    lookup_id = (await client.post(URL, json=today_only)).json()["id"]
    # A las 23:30 ya pasaron las tres de hoy y no hay más.
    store.now = datetime(2026, 12, 1, 23, 30, tzinfo=MEXICO_CITY)

    created = await client.post(URL, json=today_only)
    edited = await client.put(f"{URL}/{lookup_id}", json={**today_only, "note": "Otra nota"})
    listed = await client.get(URL)

    for response in (created, edited):
        assert response.status_code == 422
        error = response.json()["error"]
        assert error["code"] == "invalid_schedule"
        [problem] = error["details"]["problemas"]
        assert problem["campo"] == "endsOn"
        assert "ya no queda ninguna consulta por hacer" in problem["mensaje"]
    # La guardada sigue igual y ya no suma al tope del día.
    body = listed.json()
    assert [row["note"] for row in body["items"]] == ["Caso 123"]
    assert body["dailyRuns"] == 0


async def test_guarda_y_regresa_los_correos_del_reporte(
    client: httpx2.AsyncClient, store: FakeAutomaticStore
) -> None:
    emails = [" Equipo@Ejemplo.test", "jefa@ejemplo.test", "equipo@ejemplo.test"]

    created = await client.post(URL, json={**BODY, "reportEmails": emails})
    lookup_id = created.json()["id"]
    cleared = await client.put(f"{URL}/{lookup_id}", json={**BODY, "reportEmails": []})
    without = await client.post(URL, json=BODY)

    assert created.status_code == 201
    assert created.json()["reportEmails"] == ["equipo@ejemplo.test", "jefa@ejemplo.test"]
    assert cleared.json()["reportEmails"] == []
    assert without.json()["reportEmails"] == []
    # La bitácora dice cuántos, nunca cuáles.
    assert store.audits[0].payload["reportes_a"] == 2
    assert "jefa@ejemplo.test" not in str(store.audits[0].payload)


async def test_un_correo_mal_escrito_regresa_422_en_su_campo(client: httpx2.AsyncClient) -> None:
    bad = await client.post(URL, json={**BODY, "reportEmails": ["equipo@ejemplo"]})
    many = await client.post(
        URL, json={**BODY, "reportEmails": [f"p{i}@ejemplo.test" for i in range(6)]}
    )

    assert bad.status_code == 422
    assert bad.json()["error"]["details"]["problemas"][0]["campo"] == "reportEmails"
    assert many.status_code == 422
    assert many.json()["error"]["details"]["problemas"][0]["campo"] == "reportEmails"


INTERVAL_BODY = {
    **BODY,
    "times": [],
    "mode": "interval",
    "interval": {"start": "14:00", "everyMinutes": 30, "count": 6},
    "days": [4],
    "endsOn": "2026-12-31",
}


async def test_cada_x_minutos_y_rango_de_fechas_en_camel_case(
    client: httpx2.AsyncClient,
) -> None:
    thursdays = await client.post(URL, json=INTERVAL_BODY)
    ranged = await client.post(
        URL,
        json={
            **INTERVAL_BODY,
            "days": [],
            "interval": {"start": "09:00", "everyMinutes": 20, "until": "13:00"},
            "startsOn": "2026-12-04",
            "endsOn": "2026-12-08",
        },
    )
    old_style = (await client.post(URL, json=BODY)).json()

    assert thursdays.status_code == 201
    item = thursdays.json()
    assert item["mode"] == "interval"
    assert item["interval"] == {
        "start": "14:00",
        "everyMinutes": 30,
        "count": 6,
        "until": None,
        "last": "16:30",
        "crossesMidnight": False,
    }
    assert item["times"] == ["14:00", "14:30", "15:00", "15:30", "16:00", "16:30"]
    assert item["startsOn"] is None
    assert item["runsPerDay"] == 6
    assert item["upcoming"][0].startswith("2026-12-03T14:00:00")
    range_item = ranged.json()
    assert range_item["interval"]["count"] == 13
    assert range_item["interval"]["until"] == "13:00"
    assert range_item["startsOn"] == "2026-12-04"
    assert range_item["totalRuns"] == 65
    assert range_item["upcoming"][0].startswith("2026-12-04T09:00:00")
    # Sin `mode`, como antes: horas fijas.
    assert old_style["mode"] == "times"
    assert old_style["interval"] is None


async def test_los_problemas_de_la_regla_nueva_regresan_su_campo(
    client: httpx2.AsyncClient,
) -> None:
    def field(response: httpx2.Response) -> str:
        assert response.status_code == 422
        return str(response.json()["error"]["details"]["problemas"][0]["campo"])

    no_rule = await client.post(URL, json={**INTERVAL_BODY, "interval": None})
    too_often = await client.post(
        URL, json={**INTERVAL_BODY, "interval": {"start": "14:00", "everyMinutes": 721, "count": 3}}
    )
    zero = await client.post(
        URL, json={**INTERVAL_BODY, "interval": {"start": "14:00", "everyMinutes": 30, "count": 0}}
    )
    bad_until = await client.post(
        URL,
        json={**INTERVAL_BODY, "interval": {"start": "14:00", "everyMinutes": 30, "until": "4pm"}},
    )
    backwards = await client.post(
        URL, json={**INTERVAL_BODY, "startsOn": "2026-12-09", "endsOn": "2026-12-08"}
    )

    assert field(no_rule) == "intervalStart"
    assert field(too_often) == "intervalEvery"
    assert field(zero) == "intervalCount"
    assert field(bad_until) == "intervalUntil"
    assert field(backwards) == "startsOn"


async def test_pausar_borrar_y_corridas(
    client: httpx2.AsyncClient, store: FakeAutomaticStore
) -> None:
    lookup_id = (await client.post(URL, json=BODY)).json()["id"]

    paused = await client.put(f"{URL}/{lookup_id}", json={**BODY, "isActive": False})
    runs = await client.get(f"{URL}/{lookup_id}/runs")
    deleted = await client.delete(f"{URL}/{lookup_id}")
    again = await client.delete(f"{URL}/{lookup_id}")
    missing = await client.put(f"{URL}/{lookup_id}", json=BODY)

    assert paused.json()["isActive"] is False
    assert paused.json()["upcoming"] == []
    assert (runs.status_code, runs.json()) == (200, [])
    assert deleted.status_code == 204
    assert again.status_code == missing.status_code == 404
    assert [audit.action for audit in store.audits] == [
        "automatic_lookup.created",
        "automatic_lookup.paused",
        "automatic_lookup.deleted",
    ]


def test_con_el_correo_prendido_exige_composio() -> None:
    blank = {"composio_api_key": None, "composio_user_id": None, "mail_account_id": None}
    with pytest.raises(ValueError, match="COMPOSIO_API_KEY, COMPOSIO_USER_ID, MAIL_ACCOUNT_ID"):
        Settings(auth_mode="dev", mail_enabled=True, **blank)

    ready = Settings(
        auth_mode="dev",
        mail_enabled=True,
        composio_api_key="llave-de-prueba",
        composio_user_id="usuario-de-prueba",
        mail_account_id="cuenta-de-prueba",
    )
    assert ready.mail_provider == "outlook"


EVERY_RULE: dict[str, object] = {
    "startsAt": "2026-12-01T23:19",
    "endsAt": "2026-12-01T23:23",
    "everyMinutes": 4,
}
EVERY_BODY: dict[str, object] = {
    "query": "55 5000 6666",
    "source": "fuente_a",
    "mode": "every",
    "every": EVERY_RULE,
}


async def test_desde_hasta_y_cada_cuanto_sin_topes(client: httpx2.AsyncClient) -> None:
    # El caso del jefe de Benji (06/12/2026): 23:19 y 23:23, cuatro minutos.
    created = await client.post(URL, json=EVERY_BODY)

    assert created.status_code == 201
    item = created.json()
    assert item["mode"] == "every"
    assert item["every"] == {
        "startsAt": "2026-12-01T23:19:00",
        "endsAt": "2026-12-01T23:23:00",
        "everyMinutes": 4,
        "total": 2,
    }
    assert item["totalRuns"] == 2
    assert [slot[:16] for slot in item["upcoming"]] == ["2026-12-01T23:19", "2026-12-01T23:23"]
    assert (item["startsOn"], item["endsOn"]) == ("2026-12-01", "2026-12-01")

    # Un año entero cada minuto también se guarda: no hay techo.
    year = {**EVERY_RULE, "endsAt": "2027-12-01T23:19", "everyMinutes": 1}
    long_one = await client.post(URL, json={**EVERY_BODY, "every": year})
    assert long_one.status_code == 201


async def test_desde_hasta_y_cada_cuanto_explica_lo_que_falla(client: httpx2.AsyncClient) -> None:
    backwards = {**EVERY_BODY, "every": {**EVERY_RULE, "endsAt": "2026-12-01T23:00"}}
    zero = {**EVERY_BODY, "every": {**EVERY_RULE, "everyMinutes": 0}}

    for body, field in ((backwards, "endsAt"), (zero, "everyMinutes")):
        response = await client.post(URL, json=body)
        assert response.status_code == 422
        assert response.json()["error"]["details"]["problemas"][0]["campo"] == field
