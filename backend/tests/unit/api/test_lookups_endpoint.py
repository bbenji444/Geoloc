"""Endpoint ``POST /api/v1/lookups`` con la fuente de prueba y la bitácora en memoria.

TestClient sin ``with``: no corre el ``lifespan`` (sin PostgreSQL ni Redis).
"""

import logging
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.adapters.sources.fixture_source import FixtureLookupSource
from app.api.v1.lookups import get_run_lookup
from app.application.use_cases.lookup import RunLookup
from app.core.config import Settings
from app.domain.lookup import MAX_QUERY_LENGTH, LookupStatus
from app.main import create_app
from tests.unit.fake_access import PEPPER, access_world
from tests.unit.fake_lookup import FakeClock, FakeLimiter, FakeLog

LOOKUPS = "/api/v1/lookups"
FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "sources"


@pytest.fixture
def log() -> FakeLog:
    return FakeLog()


@pytest.fixture
def limiter() -> FakeLimiter:
    return FakeLimiter()


@pytest.fixture
def app(log: FakeLog, limiter: FakeLimiter) -> Iterator[FastAPI]:
    application = create_app(Settings(auth_mode="dev"))
    use_case = RunLookup(FixtureLookupSource(FIXTURES), log, limiter, FakeClock())
    application.dependency_overrides[get_run_lookup] = lambda: use_case
    yield application
    application.dependency_overrides.clear()


@pytest.fixture
def client(app: FastAPI) -> TestClient:
    return TestClient(app)


def test_con_coordenadas_responde_el_formato_normalizado(client: TestClient, log: FakeLog) -> None:
    response = client.post(LOOKUPS, json={"source": "fuente_a", "query": " 5550000001 "})

    assert response.status_code == 200
    assert response.json() == {
        "lookupId": 1,
        "status": "found",
        "query": "5550000001",
        "source": "fuente_a",
        "cellId": "10000001",
        "lac": "101",
        "mcc": "334",
        "mnc": "20",
        "imei": "350000000000001",
        "deviceModel": "Apple Inc Apple iPhone 15 (A0000)",
        "lat": 19.432608,
        "lng": -99.133209,
        "radiusM": None,
        "externalUrl": "https://www.google.com/maps?q=19.432608,-99.133209",
    }
    assert response.headers["cache-control"] == "no-store"
    assert log.entries[0].user.username == "benji"


@pytest.mark.parametrize(
    ("source", "query"),
    [("fuente_a", "5550000002"), ("fuente_a", "5550000003"), ("fuente_b", "5560000002")],
)
def test_sin_coordenadas_responde_null_y_nunca_cero(
    client: TestClient, source: str, query: str
) -> None:
    body = client.post(LOOKUPS, json={"source": source, "query": query}).json()

    assert body["status"] == "found_without_coordinates"
    assert body["lat"] is None
    assert body["lng"] is None
    assert body["externalUrl"] is None
    assert body["radiusM"] is None
    # El resto de los datos sí llega (las dos compañías mandan el Cell ID).
    assert body["cellId"] is not None


def test_coordenadas_como_texto_se_vuelven_numeros(client: TestClient) -> None:
    body = client.post(LOOKUPS, json={"source": "fuente_b", "query": "5560000001"}).json()

    assert (body["lat"], body["lng"]) == (20.6767, -103.3475)
    # Altán no manda IMEI.
    assert body["imei"] is None
    assert body["mnc"] == "140"


def test_si_la_fuente_manda_radio_se_entrega(client: TestClient) -> None:
    body = client.post(LOOKUPS, json={"source": "fuente_a", "query": "5550000004"}).json()

    assert body["radiusM"] == 850.0


def test_sin_resultados_responde_200_con_not_found(client: TestClient, log: FakeLog) -> None:
    response = client.post(LOOKUPS, json={"source": "fuente_b", "query": "5550009999"})

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "not_found"
    assert body["lat"] is None
    assert body["imei"] is None
    assert log.entries[0].status is LookupStatus.NOT_FOUND


def test_fuente_caida_responde_503_y_queda_en_la_bitacora(client: TestClient, log: FakeLog) -> None:
    response = client.post(LOOKUPS, json={"source": "fuente_a", "query": "5550000099"})

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "source_unavailable"
    assert log.entries[0].status is LookupStatus.SOURCE_ERROR


def test_pasado_el_tope_responde_429(client: TestClient, limiter: FakeLimiter) -> None:
    limiter.allowed = False

    response = client.post(LOOKUPS, json={"source": "fuente_a", "query": "5550000001"})

    assert response.status_code == 429
    assert response.json()["error"]["code"] == "too_many_lookups"


@pytest.mark.parametrize(
    "body",
    [
        {"source": "fuente_a", "query": "   "},
        {"source": "fuente_a", "query": "x" * (MAX_QUERY_LENGTH + 1)},
        {"source": "a", "query": "5550000001"},
        {"source": "fuente_a"},
    ],
)
def test_peticion_invalida_responde_422(client: TestClient, body: dict[str, str]) -> None:
    assert client.post(LOOKUPS, json=body).status_code == 422


def test_la_ruta_solo_acepta_post(client: TestClient) -> None:
    # Con GET el identificador tendría que ir en la URL.
    assert client.get(LOOKUPS, params={"query": "5550000001"}).status_code == 405


def test_el_identificador_no_queda_en_los_logs(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    secret = "5550001234"

    client.post(LOOKUPS, json={"source": "fuente_a", "query": secret})
    client.post(LOOKUPS, json={"source": "fuente_a", "query": "5550000099"})

    assert caplog.records
    for record in caplog.records:
        assert secret not in record.getMessage()
        assert secret not in str(record.__dict__)
        assert "5550000099" not in str(record.__dict__)


def test_sin_entrar_no_se_consulta() -> None:
    application = create_app(Settings(auth_mode="keys", auth_key_pepper=PEPPER.decode()))
    application.state.authenticator = access_world().auth

    response = TestClient(application).post(
        LOOKUPS, json={"source": "fuente_a", "query": "5550000001"}
    )

    assert response.status_code == 401
