"""Consultas en segundo plano (``LookupJobs``): turno, estado, cancelar y olvidar."""

import asyncio
import itertools

import pytest

from app.application.use_cases.lookup import LookupRequest, RunLookup
from app.application.use_cases.lookup_jobs import JobState, LookupJobs
from app.domain.access import AuthUser, Role
from app.domain.errors import InvalidRequestError, NotFoundError
from app.domain.lookup import (
    LookupSource,
    LookupStatus,
    SourceRecord,
    SourceUnavailableError,
    TooManyLookupsError,
)
from tests.unit.fake_lookup import FakeLimiter, FakeLog, ScriptedSource

pytestmark = pytest.mark.anyio

ANA = AuthUser(2, "ana", "Ana", Role.USER)
LUIS = AuthUser(3, "luis", "Luis", Role.USER)
POINT = SourceRecord(cell_id="10000001", lat="19.4234", lng="-99.1252")


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def _jobs(
    answers: dict[LookupSource, object], **options: int
) -> tuple[LookupJobs, ScriptedSource, FakeLog, Clock]:
    source = ScriptedSource(answers)
    log = FakeLog()
    clock = Clock()
    ids = (f"{n:032x}" for n in itertools.count(1))
    jobs = LookupJobs(
        RunLookup(source, log, FakeLimiter(), clock),
        clock=clock,
        new_id=lambda: next(ids),
        **options,
    )
    return jobs, source, log, clock


async def _settle() -> None:
    # Deja correr las tareas de fondo hasta que no tengan nada que hacer.
    for _ in range(10):
        await asyncio.sleep(0)


async def test_responde_el_turno_sin_esperar_y_luego_trae_el_resultado() -> None:
    jobs, _, _, clock = _jobs({LookupSource.A: POINT, LookupSource.B: "wait"})

    job = await jobs.start(ANA, LookupRequest(None, " 5550000001 "))

    assert job.state is JobState.RUNNING
    assert job.query == "5550000001"
    clock.now += 3.5
    await _settle()
    [same] = jobs.status(ANA, [job.job_id])
    assert same.state is JobState.DONE
    assert same.outcome is not None
    assert same.outcome.source is LookupSource.A
    assert same.elapsed_ms(clock.now + 60) == 3500


async def test_varias_a_la_vez_cada_una_por_su_cuenta() -> None:
    jobs, source, _, _ = _jobs({LookupSource.A: "wait", LookupSource.B: POINT})

    first = await jobs.start(ANA, LookupRequest(LookupSource.A, "5550000001"))
    second = await jobs.start(ANA, LookupRequest(LookupSource.B, "5560000001"))
    await _settle()

    states = {job.job_id: job.state for job in jobs.status(ANA, [first.job_id, second.job_id])}
    assert states == {first.job_id: JobState.RUNNING, second.job_id: JobState.DONE}
    source.release.set()
    await _settle()
    assert jobs.status(ANA, [first.job_id])[0].state is JobState.DONE


async def test_cancelar_detiene_la_consulta_y_la_bitacora_lo_registra() -> None:
    jobs, source, log, _ = _jobs({LookupSource.A: "wait", LookupSource.B: "wait"})
    job = await jobs.start(ANA, LookupRequest(None, "5550000001"))
    await _settle()

    cancelled = jobs.cancel(ANA, job.job_id)
    await _settle()

    assert cancelled.state is JobState.CANCELLED
    assert sorted(source.cancelled) == [LookupSource.A, LookupSource.B]
    assert [e.status for e in log.entries] == [LookupStatus.CANCELLED] * 2


async def test_cancelar_una_terminada_la_deja_igual() -> None:
    jobs, _, _, _ = _jobs({LookupSource.A: POINT})
    job = await jobs.start(ANA, LookupRequest(LookupSource.A, "5550000001"))
    await _settle()

    assert jobs.cancel(ANA, job.job_id).state is JobState.DONE


async def test_el_error_de_la_compania_queda_en_el_turno() -> None:
    error = SourceUnavailableError("La compañía no respondió.", source=LookupSource.A)
    jobs, _, _, _ = _jobs({LookupSource.A: error})

    job = await jobs.start(ANA, LookupRequest(LookupSource.A, "5550000001"))
    await _settle()

    assert job.state is JobState.FAILED
    assert job.error is error


async def test_un_error_inesperado_no_deja_el_turno_en_curso_para_siempre() -> None:
    jobs, _, _, _ = _jobs({LookupSource.A: RuntimeError("algo raro con 5550000001")})

    job = await jobs.start(ANA, LookupRequest(LookupSource.A, "5550000001"))
    await _settle()

    assert job.state is JobState.FAILED
    assert job.error is not None
    assert "5550000001" not in job.error.message


async def test_el_turno_de_otra_persona_no_se_ve_ni_se_cancela() -> None:
    jobs, _, _, _ = _jobs({LookupSource.A: "wait"})
    job = await jobs.start(ANA, LookupRequest(LookupSource.A, "5550000001"))

    assert jobs.status(LUIS, [job.job_id]) == []
    with pytest.raises(NotFoundError):
        jobs.cancel(LUIS, job.job_id)
    assert job.state is JobState.RUNNING


async def test_un_numero_vacio_avisa_al_momento() -> None:
    jobs, source, _, _ = _jobs({})

    with pytest.raises(InvalidRequestError):
        await jobs.start(ANA, LookupRequest(None, "   "))

    assert source.asked == []


async def test_tope_de_consultas_en_curso_por_persona() -> None:
    jobs, _, _, _ = _jobs({LookupSource.A: "wait"}, max_running_per_user=2)
    for number in ("5550000001", "5550000002"):
        await jobs.start(ANA, LookupRequest(LookupSource.A, number))

    with pytest.raises(TooManyLookupsError):
        await jobs.start(ANA, LookupRequest(LookupSource.A, "5550000003"))
    # Otra persona no se ve afectada.
    await jobs.start(LUIS, LookupRequest(LookupSource.A, "5550000003"))


async def test_los_turnos_terminados_se_olvidan_con_el_tiempo() -> None:
    jobs, _, _, clock = _jobs({LookupSource.A: POINT}, keep_seconds=60)
    job = await jobs.start(ANA, LookupRequest(LookupSource.A, "5550000001"))
    await _settle()

    clock.now += 59
    assert jobs.status(ANA, [job.job_id]) != []
    clock.now += 2
    assert jobs.status(ANA, [job.job_id]) == []


async def test_al_apagar_cancela_lo_que_siga_en_curso() -> None:
    jobs, source, log, _ = _jobs({LookupSource.A: "wait"})
    job = await jobs.start(ANA, LookupRequest(LookupSource.A, "5550000001"))
    await _settle()

    await jobs.shutdown()

    assert job.state is JobState.CANCELLED
    assert source.cancelled == [LookupSource.A]
    assert log.entries[0].status is LookupStatus.CANCELLED
