"""``/api/v1/cases``: forma camelCase, errores, sin caché y el número siempre en el cuerpo."""

from collections.abc import AsyncIterator
from datetime import datetime, timedelta

import httpx2
import pytest

from app.api.v1.cases import get_cases
from app.application.clock import MEXICO_CITY
from app.application.use_cases.automatic_lookups import ManageAutomaticLookups
from app.application.use_cases.cases import ManageCases
from app.core.config import Settings
from app.domain.cases import MAX_LABEL_CHARS, TrackPoint
from app.domain.lookup import LookupSource, LookupStatus
from app.main import create_app
from tests.unit.fake_automatic import FakeAutomaticStore
from tests.unit.fake_cases import NOW, FakeCaseStore

pytestmark = pytest.mark.anyio

URL = "/api/v1/cases"
NUMBER = "5550000001"


@pytest.fixture
def store() -> FakeCaseStore:
    return FakeCaseStore()


@pytest.fixture
async def client(store: FakeCaseStore) -> AsyncIterator[httpx2.AsyncClient]:
    application = create_app(Settings(auth_mode="dev"))
    automatic = FakeAutomaticStore(datetime(2026, 12, 1, 8, 0, tzinfo=MEXICO_CITY))
    cases = ManageCases(store, ManageAutomaticLookups(automatic, lambda: automatic.now))
    application.dependency_overrides[get_cases] = lambda: cases
    async with httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=application), base_url="http://localhost"
    ) as http:
        yield http


async def _create(client: httpx2.AsyncClient) -> int:
    created = await client.post(URL, json={"name": "Robo en Centro", "notes": "Notas"})
    assert created.status_code == 201
    case_id: int = created.json()["id"]
    return case_id


async def test_crear_listar_y_ver_en_camel_case(client: httpx2.AsyncClient) -> None:
    case_id = await _create(client)

    listed = await client.get(URL)
    one = await client.get(f"{URL}/{case_id}")

    assert listed.headers["cache-control"] == "no-store"
    item = listed.json()["items"][0]
    assert item["id"] == case_id
    assert item["status"] == "open"
    assert item["own"] is True
    assert item["numbers"] == []
    assert {"createdAt", "updatedAt", "closedAt", "ownerName"} <= item.keys()
    assert one.json()["entries"] == []


async def test_agregar_un_numero_con_su_consulta_y_quitarlo(
    client: httpx2.AsyncClient, store: FakeCaseStore
) -> None:
    case_id = await _create(client)

    added = await client.post(
        f"{URL}/{case_id}/numbers",
        json={"query": "55 5000 0001", "label": "Sospechoso", "lookupId": 12},
    )
    removed = await client.post(f"{URL}/{case_id}/numbers/remove", json={"query": NUMBER})

    assert added.status_code == 200
    entry = added.json()["entries"][0]
    assert entry["query"] == NUMBER
    assert entry["label"] == "Sospechoso"
    assert {"addedAt", "linked", "lastAt", "follow"} <= entry.keys()
    assert store.items[case_id].links == {12}
    assert removed.json()["numbers"] == []


async def test_errores_con_su_codigo(client: httpx2.AsyncClient, store: FakeCaseStore) -> None:
    foreign = store.seed_foreign()
    case_id = await _create(client)
    await client.put(f"{URL}/{case_id}", json={"name": "Robo", "status": "closed"})

    forbidden = await client.post(f"{URL}/{foreign}/numbers", json={"query": NUMBER})
    closed = await client.post(f"{URL}/{case_id}/numbers", json={"query": NUMBER})
    missing = await client.get(f"{URL}/999")
    invalid = await client.post(URL, json={"name": "   "})

    assert (forbidden.status_code, forbidden.json()["error"]["code"]) == (403, "case_forbidden")
    assert (closed.status_code, closed.json()["error"]["code"]) == (409, "case_closed")
    assert (missing.status_code, missing.json()["error"]["code"]) == (404, "case_not_found")
    assert (invalid.status_code, invalid.json()["error"]["code"]) == (422, "invalid_case")
    assert invalid.json()["error"]["details"]["problemas"][0]["campo"] == "name"


async def test_el_trayecto_va_por_post_con_el_numero_en_el_cuerpo(
    client: httpx2.AsyncClient, store: FakeCaseStore
) -> None:
    case_id = await _create(client)
    await client.post(f"{URL}/{case_id}/numbers", json={"query": NUMBER})
    store.points[NUMBER] = [
        TrackPoint(
            lookup_id=index + 1,
            at=NOW + timedelta(minutes=10 * index),
            source=LookupSource.A,
            status=LookupStatus.FOUND,
            lat=19.4326 + index / 1000,
            lng=-99.1332,
            radius_m=900.0,
            cell_id="2001",
            in_case=True,
            automatic=index == 1,
            # IMEI inventado (TAC de prueba, no es de nadie).
            imei="350000000000006" if index == 0 else None,
            device_model="Equipo de prueba" if index == 0 else None,
        )
        for index in range(3)
    ]

    track = await client.post(f"{URL}/{case_id}/track", json={"query": NUMBER})

    assert track.status_code == 200
    assert track.headers["cache-control"] == "no-store"
    body = track.json()
    assert [point["lookupId"] for point in body["points"]] == [1, 2, 3]
    assert body["points"][1]["automatic"] is True
    assert body["points"][0]["radiusM"] == 900.0
    # La ficha del punto muestra el equipo (Benji, 04/12/2026).
    assert body["points"][0]["imei"] == "350000000000006"
    assert body["points"][0]["deviceModel"] == "Equipo de prueba"
    assert body["points"][1]["imei"] is None
    assert body["located"] == 3
    assert body["distanceM"] > 0
    assert body["averageKmh"] is not None
    assert body["includeAll"] is False


async def test_el_seguimiento_crea_una_busqueda_automatica(client: httpx2.AsyncClient) -> None:
    case_id = await _create(client)
    await client.post(f"{URL}/{case_id}/numbers", json={"query": NUMBER})

    # El mismo cuerpo que crear una automática (modo cada X minutos).
    follow = await client.post(
        f"{URL}/{case_id}/follow",
        json={
            "query": NUMBER,
            "source": "fuente_a",
            "mode": "interval",
            "interval": {"start": "09:00", "everyMinutes": 60, "count": 3},
            "endsOn": "2026-12-07",
            "notifyEmail": False,
        },
    )
    again = await client.post(
        f"{URL}/{case_id}/follow",
        json={"query": NUMBER, "source": "fuente_a", "times": ["12:00"], "endsOn": "2026-12-07"},
    )

    assert follow.status_code == 201
    body = follow.json()
    assert body["automatic"]["times"] == ["09:00", "10:00", "11:00"]
    assert body["automatic"]["mode"] == "interval"
    assert body["automatic"]["note"] == "Caso: Robo en Centro"
    assert body["case"]["entries"][0]["follow"]["automaticLookupId"] == body["automatic"]["id"]
    # Ya tiene uno prendido: 422 con el campo, como en «Automáticas».
    assert (again.status_code, again.json()["error"]["code"]) == (422, "invalid_case")


async def test_el_seguimiento_da_422_con_el_campo_como_automaticas(
    client: httpx2.AsyncClient,
) -> None:
    case_id = await _create(client)
    await client.post(f"{URL}/{case_id}/numbers", json={"query": NUMBER})
    base = {"query": NUMBER, "source": "fuente_a", "endsOn": "2026-12-07"}

    bad_time = await client.post(f"{URL}/{case_id}/follow", json={**base, "times": ["9 am"]})
    too_far = await client.post(
        f"{URL}/{case_id}/follow", json={**base, "times": ["09:00"], "endsOn": "2027-03-01"}
    )
    bad_email = await client.post(
        f"{URL}/{case_id}/follow",
        json={**base, "times": ["09:00"], "reportEmails": ["no-es-correo"]},
    )

    for response in (bad_time, too_far, bad_email):
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "invalid_schedule"
    fields = [
        response.json()["error"]["details"]["problemas"][0]["campo"]
        for response in (too_far, bad_email)
    ]
    assert fields == ["endsOn", "reportEmails"]


async def test_editar_la_etiqueta_va_por_patch_con_el_numero_en_el_cuerpo(
    client: httpx2.AsyncClient, store: FakeCaseStore
) -> None:
    case_id = await _create(client)
    await client.post(f"{URL}/{case_id}/numbers", json={"query": NUMBER, "label": "Viejo"})

    renamed = await client.patch(
        f"{URL}/{case_id}/numbers", json={"query": "55 5000 0001", "label": "Demo — Galaxy S23"}
    )
    too_long = await client.patch(
        f"{URL}/{case_id}/numbers", json={"query": NUMBER, "label": "x" * (MAX_LABEL_CHARS + 1)}
    )
    missing = await client.patch(
        f"{URL}/{case_id}/numbers", json={"query": "5550000009", "label": "Otro"}
    )
    foreign = await client.patch(
        f"{URL}/{store.seed_foreign()}/numbers", json={"query": NUMBER, "label": "Otro"}
    )

    assert renamed.status_code == 200
    assert renamed.headers["cache-control"] == "no-store"
    assert renamed.json()["entries"][0]["label"] == "Demo — Galaxy S23"
    assert (too_long.status_code, too_long.json()["error"]["code"]) == (422, "invalid_case")
    assert too_long.json()["error"]["details"]["problemas"][0]["campo"] == "label"
    assert (missing.status_code, foreign.status_code) == (404, 403)


def _history_point(lookup_id: int, *, lat: float | None) -> TrackPoint:
    return TrackPoint(
        lookup_id=lookup_id,
        at=NOW + timedelta(minutes=lookup_id),
        source=LookupSource.B,
        status=LookupStatus.FOUND if lat is not None else LookupStatus.FOUND_WITHOUT_COORDINATES,
        lat=lat,
        lng=-99.1332 if lat is not None else None,
        radius_m=None,
        cell_id=None,
        in_case=False,
        automatic=False,
    )


async def test_el_desplegable_del_historial_va_por_post_con_el_numero_en_el_cuerpo(
    client: httpx2.AsyncClient, store: FakeCaseStore
) -> None:
    case_id = await _create(client)
    store.history = {NUMBER: [_history_point(4, lat=19.43), _history_point(5, lat=None)]}

    numbers = await client.post(f"{URL}/{case_id}/history/numbers", json={"prefix": "55 50"})
    lookups = await client.post(f"{URL}/{case_id}/history/lookups", json={"query": NUMBER})
    short = await client.post(f"{URL}/{case_id}/history/numbers", json={"prefix": "5"})

    assert numbers.status_code == 200
    assert numbers.headers["cache-control"] == "no-store"
    item = numbers.json()["items"][0]
    assert item == {
        "query": NUMBER,
        "lookups": 2,
        "located": 1,
        "lastAt": item["lastAt"],
        "inCase": False,
    }
    body = lookups.json()
    assert [point["lookupId"] for point in body["items"]] == [5, 4]
    assert body["items"][0]["source"] == "fuente_b"
    assert body["items"][0]["lat"] is None
    assert body["nextBefore"] is None
    assert (short.status_code, short.json()["error"]["code"]) == (422, "invalid_case")
    assert short.json()["error"]["details"]["problemas"][0]["campo"] == "prefix"


async def test_agregar_un_numero_y_ligar_las_consultas_elegidas(
    client: httpx2.AsyncClient, store: FakeCaseStore
) -> None:
    case_id = await _create(client)
    store.history = {NUMBER: [_history_point(index, lat=19.43) for index in (4, 5, 6)]}

    added = await client.post(
        f"{URL}/{case_id}/numbers",
        json={"query": NUMBER, "label": "Víctima", "lookupIds": [4, 6]},
    )
    all_linked = await client.post(
        f"{URL}/{case_id}/numbers", json={"query": NUMBER, "linkAll": True}
    )
    bad = await client.post(f"{URL}/{case_id}/numbers", json={"query": NUMBER, "lookupIds": [0]})

    assert added.status_code == 200
    assert added.json()["entries"][0]["label"] == "Víctima"
    assert all_linked.status_code == 200
    assert store.items[case_id].links == {4, 5, 6}
    assert store.last_links is not None
    assert store.last_links.every is True
    assert bad.status_code == 422


async def test_el_historial_se_filtra_por_ubicacion_en_el_cuerpo(
    client: httpx2.AsyncClient, store: FakeCaseStore
) -> None:
    case_id = await _create(client)
    store.history = {NUMBER: [_history_point(4, lat=19.43), _history_point(5, lat=None)]}

    located = await client.post(
        f"{URL}/{case_id}/history/lookups", json={"query": NUMBER, "located": True}
    )
    missing = await client.post(
        f"{URL}/{case_id}/history/lookups", json={"query": NUMBER, "located": False}
    )
    every = await client.post(
        f"{URL}/{case_id}/history/lookups", json={"query": NUMBER, "located": None}
    )
    numbers = await client.post(
        f"{URL}/{case_id}/history/numbers", json={"prefix": "5550", "located": False}
    )
    linked = await client.post(
        f"{URL}/{case_id}/numbers", json={"query": NUMBER, "linkAll": True, "located": True}
    )
    bad = await client.post(
        f"{URL}/{case_id}/history/lookups", json={"query": NUMBER, "located": "quizá"}
    )

    assert [point["lookupId"] for point in located.json()["items"]] == [4]
    assert [point["lookupId"] for point in missing.json()["items"]] == [5]
    assert [point["lookupId"] for point in every.json()["items"]] == [5, 4]
    assert [item["query"] for item in numbers.json()["items"]] == [NUMBER]
    assert linked.status_code == 200
    assert store.items[case_id].links == {4}
    assert store.last_links is not None
    assert store.last_links.located is True
    assert bad.status_code == 422


async def test_borrar_responde_204(client: httpx2.AsyncClient) -> None:
    case_id = await _create(client)

    deleted = await client.delete(f"{URL}/{case_id}")
    again = await client.delete(f"{URL}/{case_id}")

    assert deleted.status_code == 204
    assert again.status_code == 404
