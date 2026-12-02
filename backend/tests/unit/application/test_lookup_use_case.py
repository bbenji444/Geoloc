"""Hacer una consulta (``RunLookup``) con la fuente, la bitácora y el freno en memoria."""

import asyncio
import gc
import logging

import pytest

from app.application.use_cases.lookup import LookupRequest, RunLookup
from app.domain.access import AuthUser, Role
from app.domain.errors import InvalidRequestError
from app.domain.lookup import (
    LookupSource,
    LookupStatus,
    SourceRecord,
    SourceUnavailableError,
    TooManyLookupsError,
)
from tests.unit.fake_lookup import FakeClock, FakeLimiter, FakeLog, FakeSource, ScriptedSource

pytestmark = pytest.mark.anyio

ANA = AuthUser(2, "ana", "Ana", Role.USER)
SECRET_QUERY = "REF-SECRETO-77"


def _world(
    records: dict[str, SourceRecord] | None = None, *, fail: bool = False, allowed: bool = True
) -> tuple[RunLookup, FakeSource, FakeLog, FakeLimiter]:
    source = FakeSource(records or {}, fail=fail)
    log = FakeLog()
    limiter = FakeLimiter(allowed)
    return RunLookup(source, log, limiter, FakeClock()), source, log, limiter


async def test_con_coordenadas_queda_found_y_en_la_bitacora() -> None:
    record = SourceRecord(device_model="Modelo de prueba", lat="19.4234", lng="-99.1252")
    run, source, log, _ = _world({"REF-1001": record})

    outcome = await run.run(
        ANA, LookupRequest(LookupSource.A, "  REF-1001 ", via_gateway=True, client_ip="10.0.0.9")
    )

    assert outcome.status is LookupStatus.FOUND
    assert outcome.lookup_id == 1
    assert outcome.location is not None
    assert (outcome.location.lat, outcome.location.lng) == (19.4234, -99.1252)
    assert source.asked == [(LookupSource.A, "REF-1001")]
    [entry] = log.entries
    assert entry.user == ANA
    assert entry.query == "REF-1001"
    assert entry.status is LookupStatus.FOUND
    assert entry.result == outcome.location
    assert entry.duration_ms == 25
    assert entry.via_gateway is True
    assert entry.client_ip == "10.0.0.9"


async def test_sin_coordenadas_nunca_cero_cero() -> None:
    run, _, log, _ = _world(
        {"REF-1002": SourceRecord(device_model="Modelo sin punto", lat="", lng="")}
    )

    outcome = await run.run(ANA, LookupRequest(LookupSource.B, "REF-1002"))

    assert outcome.status is LookupStatus.FOUND_WITHOUT_COORDINATES
    assert outcome.location is not None
    assert (outcome.location.lat, outcome.location.lng) == (None, None)
    assert log.entries[0].status is LookupStatus.FOUND_WITHOUT_COORDINATES


async def test_sin_resultados_queda_not_found_y_se_registra() -> None:
    run, _, log, _ = _world()

    outcome = await run.run(ANA, LookupRequest(LookupSource.A, "REF-9999"))

    assert outcome.status is LookupStatus.NOT_FOUND
    assert outcome.location is None
    assert [e.status for e in log.entries] == [LookupStatus.NOT_FOUND]


async def test_si_la_fuente_falla_igual_queda_en_la_bitacora() -> None:
    run, _, log, _ = _world(fail=True)

    with pytest.raises(SourceUnavailableError):
        await run.run(ANA, LookupRequest(LookupSource.B, "REF-1001"))

    [entry] = log.entries
    assert entry.status is LookupStatus.SOURCE_ERROR
    assert entry.result is None


async def test_el_freno_corta_antes_de_preguntar_a_la_fuente() -> None:
    run, source, log, limiter = _world(allowed=False)

    with pytest.raises(TooManyLookupsError):
        await run.run(ANA, LookupRequest(LookupSource.A, "REF-1001"))

    assert limiter.counted == ["ana"]
    assert source.asked == []
    assert log.entries == []


async def test_identificador_vacio_no_se_consulta_ni_cuenta() -> None:
    run, source, _, limiter = _world()

    with pytest.raises(InvalidRequestError):
        await run.run(ANA, LookupRequest(LookupSource.A, "   "))

    assert source.asked == []
    assert limiter.counted == []


async def test_el_identificador_nunca_va_al_log(caplog: pytest.LogCaptureFixture) -> None:
    run, _, _, _ = _world({SECRET_QUERY: SourceRecord(lat=19.4, lng=-99.1)})
    caplog.set_level(logging.DEBUG)

    await run.run(ANA, LookupRequest(LookupSource.A, SECRET_QUERY))

    assert caplog.records
    for record in caplog.records:
        assert SECRET_QUERY not in record.getMessage()
        assert SECRET_QUERY not in str(record.__dict__)


# --- Modo automático: Telcel y Altán a la vez -------------------------------

POINT = SourceRecord(cell_id="10000001", lat="19.4234", lng="-99.1252")


def _auto(answers: dict[LookupSource, object]) -> tuple[RunLookup, ScriptedSource, FakeLog]:
    source = ScriptedSource(answers)
    log = FakeLog()
    return RunLookup(source, log, FakeLimiter(), FakeClock()), source, log


async def test_automatico_pregunta_a_las_dos_y_gana_la_que_trae_datos() -> None:
    run, source, log = _auto({LookupSource.A: None, LookupSource.B: POINT})

    outcome = await run.run(ANA, LookupRequest(None, "5560000001"))

    assert outcome.source is LookupSource.B
    assert outcome.status is LookupStatus.FOUND
    assert sorted(source.asked) == [LookupSource.A, LookupSource.B]
    # Las dos preguntas quedan en la bitácora, cada una con su compañía.
    assert {(e.source, e.status) for e in log.entries} == {
        (LookupSource.A, LookupStatus.NOT_FOUND),
        (LookupSource.B, LookupStatus.FOUND),
    }


async def test_automatico_deja_de_esperar_a_la_otra_y_la_registra_cancelada() -> None:
    run, source, log = _auto({LookupSource.A: POINT, LookupSource.B: "wait"})

    outcome = await run.run(ANA, LookupRequest(None, "5550000001"))

    assert outcome.source is LookupSource.A
    assert source.cancelled == [LookupSource.B]
    assert {(e.source, e.status) for e in log.entries} == {
        (LookupSource.A, LookupStatus.FOUND),
        (LookupSource.B, LookupStatus.CANCELLED),
    }


async def test_automatico_sin_datos_en_ninguna_es_no_encontrado_sin_compania() -> None:
    run, _, log = _auto({LookupSource.A: None, LookupSource.B: None})

    outcome = await run.run(ANA, LookupRequest(None, "5550009999"))

    assert outcome.status is LookupStatus.NOT_FOUND
    assert outcome.source is None
    assert len(log.entries) == 2


async def test_automatico_una_falla_y_la_otra_trae_datos_gana_la_de_datos() -> None:
    error = SourceUnavailableError("No respondió.", source=LookupSource.A)
    run, _, _ = _auto({LookupSource.A: error, LookupSource.B: POINT})

    outcome = await run.run(ANA, LookupRequest(None, "5560000001"))

    assert outcome.source is LookupSource.B


async def test_automatico_recoge_el_error_de_la_que_perdio() -> None:
    error = SourceUnavailableError("No respondió.", source=LookupSource.A)
    run, _, _ = _auto({LookupSource.A: error, LookupSource.B: POINT})
    complaints: list[dict[str, object]] = []
    loop = asyncio.get_running_loop()
    loop.set_exception_handler(lambda _loop, context: complaints.append(context))

    for _ in range(3):
        await run.run(ANA, LookupRequest(None, "5560000001"))
    gc.collect()
    await asyncio.sleep(0)
    loop.set_exception_handler(None)

    assert complaints == []


async def test_automatico_una_falla_y_la_otra_no_lo_tiene_avisa_el_error() -> None:
    error = SourceUnavailableError("No respondió.", source=LookupSource.B)
    run, _, _ = _auto({LookupSource.A: None, LookupSource.B: error})

    with pytest.raises(SourceUnavailableError) as caught:
        await run.run(ANA, LookupRequest(None, "5550009999"))

    assert caught.value.source is LookupSource.B


async def test_automatico_cuenta_una_sola_vez_en_el_freno() -> None:
    source = ScriptedSource({LookupSource.A: POINT, LookupSource.B: None})
    limiter = FakeLimiter()
    run = RunLookup(source, FakeLog(), limiter, FakeClock())

    await run.run(ANA, LookupRequest(None, "5550000001"))

    assert limiter.counted == ["ana"]


async def test_cancelar_deja_las_preguntas_en_curso_como_canceladas() -> None:
    run, source, log = _auto({LookupSource.A: "wait", LookupSource.B: "wait"})

    task = asyncio.create_task(run.run(ANA, LookupRequest(None, "5550000001")))
    await asyncio.sleep(0)
    await asyncio.sleep(0)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    assert sorted(source.cancelled) == [LookupSource.A, LookupSource.B]
    assert sorted(e.status for e in log.entries) == [LookupStatus.CANCELLED] * 2
