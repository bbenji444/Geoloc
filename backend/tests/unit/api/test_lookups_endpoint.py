"""Endpoints ``/api/v1/lookups`` con la fuente de prueba y la bitácora en memoria.

Cliente asíncrono sobre la aplicación (sin ``lifespan``: sin PostgreSQL ni
Redis), para que las consultas de fondo corran en el mismo ciclo de eventos
que la prueba.
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx2
import pytest
from fastapi import FastAPI

from app.adapters.sources.fixture_source import FixtureLookupSource
from app.api.v1.lookups import get_lookup_jobs
from app.application.use_cases.lookup import RunLookup
from app.application.use_cases.lookup_jobs import LookupJobs
from app.core.config import Settings
from app.domain.lookup import MAX_QUERY_LENGTH, LookupSource, LookupStatus
from app.main import create_app
from tests.unit.fake_access import PEPPER, access_world
from tests.unit.fake_lookup import FakeClock, FakeLimiter, FakeLog, ScriptedSource

pytestmark = pytest.mark.anyio

LOOKUPS = "/api/v1/lookups"
FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "sources"


@pytest.fixture
def log() -> FakeLog:
    return FakeLog()


@pytest.fixture
def limiter() -> FakeLimiter:
    return FakeLimiter()


@pytest.fixture
def jobs(log: FakeLog, limiter: FakeLimiter) -> LookupJobs:
    run = RunLookup(FixtureLookupSource(FIXTURES), log, limiter, FakeClock())
    return LookupJobs(run, clock=FakeClock())


def _client(application: FastAPI) -> httpx2.AsyncClient:
    return httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=application), base_url="http://localhost"
    )


@pytest.fixture
async def client(jobs: LookupJobs) -> AsyncIterator[httpx2.AsyncClient]:
    application = create_app(Settings(auth_mode="dev", dev_user="benji"))
    application.dependency_overrides[get_lookup_jobs] = lambda: jobs
    async with _client(application) as http:
        yield http


async def _settle() -> None:
    for _ in range(20):
        await asyncio.sleep(0)


async def _ask(client: httpx2.AsyncClient, source: str | None, query: str) -> dict[str, Any]:
    """Pide la consulta, deja que termine y devuelve su turno."""
    started = await client.post(LOOKUPS, json={"source": source, "query": query})
    assert started.status_code == 202
    await _settle()
    response = await client.get(LOOKUPS, params={"ids": started.json()["jobId"]})
    [job] = response.json()
    return job


async def test_pedir_responde_202_con_el_turno_al_momento(client: httpx2.AsyncClient) -> None:
    response = await client.post(LOOKUPS, json={"source": "fuente_a", "query": " 5550000001 "})

    assert response.status_code == 202
    body = response.json()
    assert len(body["jobId"]) == 32
    assert body["query"] == "5550000001"
    assert body["source"] == "fuente_a"
    assert body["state"] in {"running", "done"}


async def test_al_terminar_trae_el_formato_normalizado(
    client: httpx2.AsyncClient, log: FakeLog
) -> None:
    job = await _ask(client, "fuente_a", "5550000001")

    assert job["state"] == "done"
    assert job["error"] is None
    assert job["result"] == {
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
    assert log.entries[0].user.username == "benji"


async def test_automatico_encuentra_la_compania_sola(
    client: httpx2.AsyncClient, log: FakeLog
) -> None:
    job = await _ask(client, None, "5560000001")

    assert job["source"] is None
    assert job["result"]["source"] == "fuente_b"
    assert job["result"]["mnc"] == "140"
    # Se preguntó a las dos.
    assert {entry.source for entry in log.entries} == {LookupSource.A, LookupSource.B}


async def test_automatico_sin_datos_en_ninguna_es_not_found(client: httpx2.AsyncClient) -> None:
    job = await _ask(client, None, "5550000077")

    assert job["state"] == "done"
    assert job["result"]["status"] == "not_found"
    assert job["result"]["source"] is None


@pytest.mark.parametrize(
    ("source", "query"),
    [("fuente_a", "5550000002"), ("fuente_a", "5550000003"), ("fuente_b", "5560000002")],
)
async def test_sin_coordenadas_responde_null_y_nunca_cero(
    client: httpx2.AsyncClient, source: str, query: str
) -> None:
    result = (await _ask(client, source, query))["result"]

    assert result["status"] == "found_without_coordinates"
    assert result["lat"] is None
    assert result["lng"] is None
    assert result["externalUrl"] is None
    assert result["radiusM"] is None
    # El resto de los datos sí llega (las dos compañías mandan el Cell ID).
    assert result["cellId"] is not None


async def test_altan_coordenadas_como_texto_y_sin_imei(client: httpx2.AsyncClient) -> None:
    result = (await _ask(client, "fuente_b", "5560000001"))["result"]

    assert (result["lat"], result["lng"]) == (20.6767, -103.3475)
    assert result["imei"] is None


async def test_si_la_fuente_manda_radio_se_entrega(client: httpx2.AsyncClient) -> None:
    result = (await _ask(client, "fuente_a", "5550000004"))["result"]

    assert result["radiusM"] == 850.0


async def test_fuente_caida_queda_en_el_turno_y_en_la_bitacora(
    client: httpx2.AsyncClient, log: FakeLog
) -> None:
    job = await _ask(client, "fuente_a", "5550000099")

    assert job["state"] == "failed"
    assert job["result"] is None
    assert job["error"]["code"] == "source_unavailable"
    assert log.entries[0].status is LookupStatus.SOURCE_ERROR


async def test_cancelar_detiene_la_consulta(log: FakeLog) -> None:
    source = ScriptedSource({LookupSource.A: "wait", LookupSource.B: "wait"})
    waiting = LookupJobs(RunLookup(source, log, FakeLimiter(), FakeClock()), clock=FakeClock())
    application = create_app(Settings(auth_mode="dev", dev_user="benji"))
    application.dependency_overrides[get_lookup_jobs] = lambda: waiting
    async with _client(application) as client:
        started = (await client.post(LOOKUPS, json={"query": "5550000001"})).json()
        await _settle()

        response = await client.delete(f"{LOOKUPS}/{started['jobId']}")
        await _settle()

    assert response.status_code == 200
    assert response.json()["state"] == "cancelled"
    assert sorted(source.cancelled) == [LookupSource.A, LookupSource.B]
    assert [entry.status for entry in log.entries] == [LookupStatus.CANCELLED] * 2


async def test_cancelar_un_turno_que_no_existe_responde_404(client: httpx2.AsyncClient) -> None:
    response = await client.delete(f"{LOOKUPS}/{'0' * 32}")

    assert response.status_code == 404


async def test_un_turno_con_forma_rara_no_llega_ni_a_buscarse(client: httpx2.AsyncClient) -> None:
    assert (await client.delete(f"{LOOKUPS}/5550000001")).status_code == 422


async def test_preguntar_turnos_desconocidos_no_trae_nada(client: httpx2.AsyncClient) -> None:
    response = await client.get(LOOKUPS, params={"ids": f"{'0' * 32},{'1' * 32}"})

    assert response.status_code == 200
    assert response.json() == []


async def test_no_se_pueden_preguntar_demasiados_turnos_a_la_vez(
    client: httpx2.AsyncClient,
) -> None:
    ids = ",".join(f"{n:032x}" for n in range(101))

    assert (await client.get(LOOKUPS, params={"ids": ids})).status_code == 422


async def test_pasado_el_tope_responde_429(
    client: httpx2.AsyncClient, limiter: FakeLimiter
) -> None:
    limiter.allowed = False

    response = await client.post(LOOKUPS, json={"source": "fuente_a", "query": "5550000001"})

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
async def test_peticion_invalida_responde_422(
    client: httpx2.AsyncClient, body: dict[str, str]
) -> None:
    assert (await client.post(LOOKUPS, json=body)).status_code == 422


async def test_el_numero_no_queda_en_los_logs(
    client: httpx2.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)

    await _ask(client, None, "5550001234")
    await _ask(client, "fuente_a", "5550000099")

    assert caplog.records
    for record in caplog.records:
        assert "5550001234" not in str(record.__dict__)
        assert "5550000099" not in str(record.__dict__)


async def test_sin_entrar_no_se_consulta() -> None:
    application = create_app(Settings(auth_mode="keys", auth_key_pepper=PEPPER.decode()))
    application.state.authenticator = access_world().auth

    async with _client(application) as client:
        response = await client.post(LOOKUPS, json={"source": "fuente_a", "query": "5550000001"})

    assert response.status_code == 401
