"""``POST /api/v1/lookups/history`` con el historial en memoria.

Sin ``lifespan`` (sin PostgreSQL): el historial se reemplaza por uno de
prueba. Que cada quien vea solo las suyas lo revisa la prueba de integración
(``tests/integration/test_lookups_repository.py``).
"""

from collections.abc import AsyncIterator
from datetime import UTC, datetime

import httpx2
import pytest

from app.api.v1.lookups import get_lookup_history
from app.application.use_cases.lookup_history import ReadLookupHistory
from app.core.config import Settings
from app.domain.lookup import Location, LookupSource, LookupStatus
from app.domain.lookup_history import HistoryOutcome, LookupRecord
from app.main import create_app
from tests.unit.fake_lookup import FakeHistory

pytestmark = pytest.mark.anyio

HISTORY = "/api/v1/lookups/history"
WHEN = datetime(2026, 11, 29, 18, 5, tzinfo=UTC)

FOUND = LookupRecord(
    lookup_id=3,
    created_at=WHEN,
    source=LookupSource.B,
    query="5560000001",
    status=LookupStatus.FOUND,
    result=Location(
        query="5560000001",
        source=LookupSource.B,
        cell_id="26012164",
        lac="101",
        mcc="334",
        mnc="140",
        imei=None,
        device_model="iPhone",
        lat=20.6767,
        lng=-103.3475,
        radius_m=850.0,
        external_url="https://www.google.com/maps?q=20.6767,-103.3475",
    ),
    duration_ms=83000,
)
NOT_FOUND = LookupRecord(
    lookup_id=2,
    created_at=WHEN,
    source=LookupSource.A,
    query="5550000004",
    status=LookupStatus.NOT_FOUND,
    result=None,
    duration_ms=140000,
    automatic=True,
)


@pytest.fixture
def store() -> FakeHistory:
    return FakeHistory([FOUND, NOT_FOUND])


@pytest.fixture
async def client(store: FakeHistory) -> AsyncIterator[httpx2.AsyncClient]:
    application = create_app(Settings(auth_mode="dev"))
    application.dependency_overrides[get_lookup_history] = lambda: ReadLookupHistory(store)
    async with httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=application), base_url="http://localhost"
    ) as http:
        yield http


async def test_responde_las_consultas_con_su_resultado_en_camel_case(
    client: httpx2.AsyncClient,
) -> None:
    response = await client.post(HISTORY, json={})

    assert response.status_code == 200
    body = response.json()
    assert body["nextBefore"] is None
    found, not_found = body["items"]
    assert found["lookupId"] == 3
    assert found["status"] == "found"
    assert found["source"] == "fuente_b"
    assert (found["lat"], found["lng"], found["radiusM"]) == (20.6767, -103.3475, 850.0)
    assert found["cellId"] == "26012164"
    assert found["elapsedMs"] == 83000
    assert found["receivedAt"].startswith("2026-11-29T18:05:00")
    assert not_found["status"] == "not_found"
    assert (not_found["lat"], not_found["cellId"]) == (None, None)
    assert (found["automatic"], not_found["automatic"]) == (False, True)


async def test_no_se_guarda_en_ningun_intermediario(client: httpx2.AsyncClient) -> None:
    response = await client.post(HISTORY, json={})

    assert response.headers["cache-control"] == "no-store"


async def test_pasa_el_filtro_el_cursor_y_el_tamano(
    client: httpx2.AsyncClient, store: FakeHistory
) -> None:
    response = await client.post(HISTORY, json={"located": True, "before": 9, "limit": 1})

    assert response.status_code == 200
    [item] = response.json()["items"]
    assert item["lookupId"] == 3
    query, limit = store.asked[0]
    assert (query.located, query.before, limit) == (True, 9, 2)


async def test_con_mas_paginas_da_el_cursor(client: httpx2.AsyncClient) -> None:
    response = await client.post(HISTORY, json={"limit": 1})

    assert response.json()["nextBefore"] == 3


async def test_rechaza_un_cursor_o_un_tamano_fuera_de_rango(client: httpx2.AsyncClient) -> None:
    assert (await client.post(HISTORY, json={"before": 0})).status_code == 422
    assert (await client.post(HISTORY, json={"limit": 0})).status_code == 422
    assert (await client.post(HISTORY, json={"limit": 10_000})).status_code == 422


async def test_el_buscador_usa_solo_los_digitos_del_cuerpo(
    client: httpx2.AsyncClient, store: FakeHistory
) -> None:
    response = await client.post(HISTORY, json={"digits": " 55 6000-0 "})

    assert response.status_code == 200
    [item] = response.json()["items"]
    assert item["lookupId"] == 3
    assert store.asked[0][0].digits == "5560000"


async def test_el_buscador_vacio_no_filtra(client: httpx2.AsyncClient, store: FakeHistory) -> None:
    response = await client.post(HISTORY, json={"digits": " - "})

    assert len(response.json()["items"]) == 2
    assert store.asked[0][0].digits is None


async def test_mas_de_diez_digitos_es_un_error_claro(client: httpx2.AsyncClient) -> None:
    response = await client.post(HISTORY, json={"digits": "55500000011"})

    assert response.status_code == 422
    assert "10 dígitos" in response.text


async def test_ya_no_se_puede_pedir_por_get(client: httpx2.AsyncClient) -> None:
    # Por GET los dígitos irían en la URL (especificación, sección 8).
    assert (await client.get(HISTORY)).status_code == 405


async def test_pasa_los_filtros_de_compania_y_resultado(
    client: httpx2.AsyncClient, store: FakeHistory
) -> None:
    response = await client.post(HISTORY, json={"source": "fuente_a", "outcome": "success"})

    assert response.status_code == 200
    query, _ = store.asked[0]
    assert (query.source, query.outcome) == (LookupSource.A, HistoryOutcome.SUCCESS)


async def test_rechaza_una_compania_o_un_resultado_que_no_existe(
    client: httpx2.AsyncClient,
) -> None:
    assert (await client.post(HISTORY, json={"source": "otra"})).status_code == 422
    assert (await client.post(HISTORY, json={"outcome": "quiza"})).status_code == 422


async def test_con_ubicacion_y_sin_exito_a_la_vez_es_un_error_claro(
    client: httpx2.AsyncClient,
) -> None:
    response = await client.post(HISTORY, json={"located": True, "outcome": "failure"})

    assert response.status_code == 422
    assert "no pueden ir juntos" in response.text
