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
    response = client.post(LOOKUPS, json={"source": "fuente_a", "query": " REF-1001 "})

    assert response.status_code == 200
    assert response.json() == {
        "lookupId": 1,
        "status": "found",
        "query": "REF-1001",
        "source": "fuente_a",
        "label": "Nodo Principal A3522",
        "recordCode": "024449030",
        "sectorCode": "595",
        "carrierCode": "334-20",
        "lat": 19.4234,
        "lng": -99.1252,
        "externalUrl": "https://www.google.com/maps?q=19.4234,-99.1252",
    }
    assert response.headers["cache-control"] == "no-store"
    assert log.entries[0].user.username == "benji"


@pytest.mark.parametrize(
    ("source", "query"),
    [("fuente_a", "REF-1002"), ("fuente_a", "REF-1003"), ("fuente_b", "REF-2002")],
)
def test_sin_coordenadas_responde_null_y_nunca_cero(
    client: TestClient, source: str, query: str
) -> None:
    body = client.post(LOOKUPS, json={"source": source, "query": query}).json()

    assert body["status"] == "found_without_coordinates"
    assert body["lat"] is None
    assert body["lng"] is None
    assert body["externalUrl"] is None
    assert body["label"] is not None


def test_coordenadas_como_texto_se_vuelven_numeros(client: TestClient) -> None:
    body = client.post(LOOKUPS, json={"source": "fuente_b", "query": "REF-2001"}).json()

    assert (body["lat"], body["lng"]) == (20.6767, -103.3475)


def test_sin_resultados_responde_200_con_not_found(client: TestClient, log: FakeLog) -> None:
    response = client.post(LOOKUPS, json={"source": "fuente_b", "query": "REF-9999"})

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "not_found"
    assert body["lat"] is None
    assert body["label"] is None
    assert log.entries[0].status is LookupStatus.NOT_FOUND


def test_fuente_caida_responde_503_y_queda_en_la_bitacora(client: TestClient, log: FakeLog) -> None:
    response = client.post(LOOKUPS, json={"source": "fuente_a", "query": "REF-FALLA"})

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "source_unavailable"
    assert log.entries[0].status is LookupStatus.SOURCE_ERROR


def test_pasado_el_tope_responde_429(client: TestClient, limiter: FakeLimiter) -> None:
    limiter.allowed = False

    response = client.post(LOOKUPS, json={"source": "fuente_a", "query": "REF-1001"})

    assert response.status_code == 429
    assert response.json()["error"]["code"] == "too_many_lookups"


@pytest.mark.parametrize(
    "body",
    [
        {"source": "fuente_a", "query": "   "},
        {"source": "fuente_a", "query": "x" * (MAX_QUERY_LENGTH + 1)},
        {"source": "a", "query": "REF-1001"},
        {"source": "fuente_a"},
    ],
)
def test_peticion_invalida_responde_422(client: TestClient, body: dict[str, str]) -> None:
    assert client.post(LOOKUPS, json=body).status_code == 422


def test_la_ruta_solo_acepta_post(client: TestClient) -> None:
    # Con GET el identificador tendría que ir en la URL.
    assert client.get(LOOKUPS, params={"query": "REF-1001"}).status_code == 405


def test_el_identificador_no_queda_en_los_logs(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    secret = "REF-SECRETO-1001"

    client.post(LOOKUPS, json={"source": "fuente_a", "query": secret})
    client.post(LOOKUPS, json={"source": "fuente_a", "query": "REF-FALLA"})

    assert caplog.records
    for record in caplog.records:
        assert secret not in record.getMessage()
        assert secret not in str(record.__dict__)
        assert "REF-FALLA" not in str(record.__dict__)


def test_sin_entrar_no_se_consulta() -> None:
    application = create_app(Settings(auth_mode="keys", auth_key_pepper=PEPPER.decode()))
    application.state.authenticator = access_world().auth

    response = TestClient(application).post(
        LOOKUPS, json={"source": "fuente_a", "query": "REF-1001"}
    )

    assert response.status_code == 401
