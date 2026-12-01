"""El reloj de las búsquedas automáticas (``RunAutomaticLookups``)."""

import asyncio
from dataclasses import replace
from datetime import date, datetime

import pytest

from app.application.clock import MEXICO_CITY
from app.application.use_cases.automatic_clock import RunAutomaticLookups
from app.application.use_cases.lookup import RunLookup
from app.domain.access import AuthUser, Role
from app.domain.automatic_lookups import RunStatus, ScheduledLookup
from app.domain.lookup import LookupSource, SourceRecord
from app.domain.schedule import RunSchedule
from tests.unit.fake_automatic import FakeRuns, FakeScope
from tests.unit.fake_lookup import FakeClock, FakeLimiter, FakeLog, FakeSource

pytestmark = pytest.mark.anyio

ANA = AuthUser(5, "ana", "Ana", Role.USER)
TEST_NUMBER = "5550000001"
SCHEDULED = ScheduledLookup(
    lookup_id=7,
    user_id=ANA.user_id,
    query=TEST_NUMBER,
    source=LookupSource.A,
    note="Caso 123",
    schedule=RunSchedule((420, 900, 1380)),
    ends_on=date(2026, 12, 7),
    notify_email=True,
    active_since=datetime(2026, 12, 1, 6, 0, tzinfo=MEXICO_CITY),
)


def cdmx(hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 12, 1, hour, minute, tzinfo=MEXICO_CITY)


class Setup:
    def __init__(
        self,
        *,
        source: FakeSource | None = None,
        limiter: FakeLimiter | None = None,
        email: str | None = "ana@ejemplo.test",
    ) -> None:
        self.now = cdmx(15, 2)
        self.log = FakeLog()
        self.source = source or FakeSource({TEST_NUMBER: SourceRecord(lat="19.4", lng="-99.1")})
        self.runs = FakeRuns(scheduled=[SCHEDULED], owners={ANA.user_id: (ANA, email)})
        self.scope = FakeScope()
        lookup = RunLookup(self.source, self.log, limiter or FakeLimiter(), FakeClock())
        self.clock = RunAutomaticLookups(
            self.runs, lookup, self.scope, lambda: self.now, "https://localizador.test/"
        )

    async def tick(self) -> None:
        tasks = await self.clock.tick()
        await asyncio.gather(*tasks)


async def test_corre_la_que_toca_a_nombre_de_su_duena_y_deja_el_aviso() -> None:
    setup = Setup()

    await setup.tick()

    [entry] = setup.log.entries
    assert entry.user == ANA
    assert entry.automatic_lookup_id == SCHEDULED.lookup_id
    assert setup.source.asked == [(LookupSource.A, TEST_NUMBER)]
    assert setup.runs.claimed == {"7|2026-12-01T15:00": (1, RunStatus.RUNNING)}
    finished = setup.runs.finished[1]
    assert (finished.status, finished.lookup_id) == (RunStatus.FOUND, 1)
    [(run_id, user_id, to, content)] = setup.runs.notices
    assert (run_id, user_id, to) == (1, ANA.user_id, "ana@ejemplo.test")
    assert content.subject == "Búsqueda automática: 55 •••• 0001 · Exitoso"
    assert 'href="https://localizador.test/"' in content.html_body
    assert "ana" in setup.scope.seen


async def test_no_corre_dos_veces_la_misma_hora() -> None:
    setup = Setup()

    await setup.tick()
    setup.now = cdmx(15, 3)
    await setup.tick()

    assert len(setup.log.entries) == 1


async def test_pasado_el_margen_queda_omitida_sin_consultar() -> None:
    setup = Setup()
    setup.now = cdmx(16, 0)

    await setup.tick()

    assert setup.runs.claimed == {"7|2026-12-01T15:00": (1, RunStatus.MISSED)}
    assert setup.log.entries == []
    assert setup.runs.notices == []


async def test_sin_correo_o_sin_aviso_no_deja_nada_en_la_bandeja() -> None:
    no_email = Setup(email=None)
    no_notice = Setup()
    no_notice.runs.scheduled = [replace(SCHEDULED, notify_email=False)]

    await no_email.tick()
    await no_notice.tick()

    assert no_email.runs.notices == no_notice.runs.notices == []
    assert no_email.runs.finished[1].status is RunStatus.FOUND


async def test_si_la_duena_ya_no_esta_no_consulta() -> None:
    setup = Setup()
    setup.runs.owners = {}

    await setup.tick()

    assert setup.log.entries == []
    assert setup.runs.finished[1].status is RunStatus.FAILED


async def test_si_la_compania_falla_queda_como_error_y_avisa() -> None:
    setup = Setup(source=FakeSource({}, fail=True))

    await setup.tick()

    finished = setup.runs.finished[1]
    assert finished.status is RunStatus.SOURCE_ERROR
    assert finished.error == "La fuente no respondió."
    assert setup.runs.notices[0][3].subject.endswith("· Error")


async def test_el_freno_por_minuto_la_deja_fallida() -> None:
    setup = Setup(limiter=FakeLimiter(allowed=False))

    await setup.tick()

    assert setup.runs.finished[1].status is RunStatus.FAILED
    assert setup.log.entries == []


async def test_fuera_de_alcance_se_anota_y_avisa_error() -> None:
    setup = Setup(source=FakeSource({}))

    await setup.tick()

    assert setup.runs.finished[1].status is RunStatus.NOT_FOUND


async def test_si_se_apaga_a_la_mitad_queda_cancelada() -> None:
    setup = Setup()
    gate = asyncio.Event()

    async def stuck(source: LookupSource, query: str) -> SourceRecord | None:
        await gate.wait()
        return None

    setup.source.fetch = stuck  # type: ignore[method-assign]  # una fuente que no contesta
    [task] = await setup.clock.tick()
    await asyncio.sleep(0)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    assert setup.runs.finished[1].status is RunStatus.CANCELLED


async def test_al_arrancar_cancela_las_que_quedaron_a_la_mitad() -> None:
    setup = Setup()
    setup.runs.abandoned = 2

    assert await setup.clock.recover() == 2
    assert setup.scope.seen == ["system"]
