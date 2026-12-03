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
    assert (body["dailyRuns"], body["dailyLimit"]) == (3, 48)
    assert [row["id"] for row in body["items"]] == [item["id"]]
    assert listed.headers["cache-control"] == "no-store"


async def test_las_reglas_regresan_422_con_el_campo(client: httpx2.AsyncClient) -> None:
    far = await client.post(URL, json={**BODY, "endsOn": "2027-02-01"})
    bad_time = await client.post(URL, json={**BODY, "times": ["7 de la mañana"]})

    assert far.status_code == 422
    error = far.json()["error"]
    assert error["code"] == "invalid_schedule"
    assert error["details"]["problemas"][0]["campo"] == "endsOn"
    assert bad_time.json()["error"]["details"]["problemas"][0]["campo"] == "times"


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
