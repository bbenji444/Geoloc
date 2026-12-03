"""El reporte PDF por correo de cada corrida automática (``SendAutomaticReports``).

El PDF y Composio son falsos: nada sale a ningún lado.
"""

import asyncio
import logging
from dataclasses import replace
from datetime import date, datetime

import pytest

from app.application.clock import MEXICO_CITY
from app.application.ports.mail_sender import MailAttachment, MailSendError
from app.application.use_cases.automatic_clock import RunAutomaticLookups
from app.application.use_cases.automatic_reports import FinishedRun, SendAutomaticReports
from app.application.use_cases.lookup import RunLookup
from app.domain.access import AuthUser, Role
from app.domain.automatic_lookups import RunStatus, ScheduledLookup
from app.domain.lookup import LookupSource, SourceRecord
from app.domain.schedule import RunSchedule
from tests.unit.fake_automatic import FakeRuns, FakeScope
from tests.unit.fake_lookup import FakeClock, FakeLimiter, FakeLog, FakeSource
from tests.unit.fake_mail import FakeMailSender

pytestmark = pytest.mark.anyio

ANA = AuthUser(5, "ana", "Ana", Role.USER)
TEST_NUMBER = "5550000001"
EMAILS = ("equipo@ejemplo.test", "jefa@ejemplo.test")
PDF = MailAttachment("reporte-consulta-1.pdf", b"%PDF-1.7 falso")
SCHEDULED = ScheduledLookup(
    lookup_id=7,
    user_id=ANA.user_id,
    query=TEST_NUMBER,
    source=LookupSource.A,
    note="Caso 123",
    schedule=RunSchedule((420, 900, 1380)),
    ends_on=date(2026, 12, 7),
    notify_email=False,
    active_since=datetime(2026, 12, 1, 6, 0, tzinfo=MEXICO_CITY),
    report_emails=EMAILS,
)
SLOT = datetime(2026, 12, 1, 15, 0, tzinfo=MEXICO_CITY)


class FakeReports:
    """Dibuja un PDF falso y anota con qué y a nombre de quién se pidió."""

    def __init__(self, scope: FakeScope, *, fail: Exception | None = None) -> None:
        self.scope = scope
        self.fail = fail
        self.asked: list[tuple[str, int, int | None, str]] = []

    async def pdf(self, user: AuthUser, lookup_id: int, case_id: int | None) -> MailAttachment:
        self.asked.append((user.username, lookup_id, case_id, self.scope.current))
        if self.fail is not None:
            raise self.fail
        return PDF


class Setup:
    def __init__(
        self,
        *,
        sender: FakeMailSender | None = None,
        report_error: Exception | None = None,
    ) -> None:
        self.runs = FakeRuns(scheduled=[SCHEDULED], owners={ANA.user_id: (ANA, None)})
        self.scope = FakeScope()
        self.reports = FakeReports(self.scope, fail=report_error)
        self.sender = sender or FakeMailSender()
        self.use_case = SendAutomaticReports(self.runs, self.reports, self.sender, self.scope)

    def run(self, scheduled: ScheduledLookup = SCHEDULED) -> FinishedRun:
        return FinishedRun(scheduled, ANA, 1, SLOT, RunStatus.FOUND, 41)


async def test_manda_el_pdf_a_cada_correo_a_nombre_de_la_duena() -> None:
    setup = Setup()

    sent = await setup.use_case.send(setup.run())

    assert sent == len(EMAILS)
    assert [mail.to for mail in setup.sender.sent] == list(EMAILS)
    assert all(mail.attachment == PDF for mail in setup.sender.sent)
    first = setup.sender.sent[0]
    assert first.subject == "Reporte 55 •••• 0001 · corrida 01/12/2026, 15:00 (CDMX)"
    assert "reporte-consulta-1.pdf" in first.html_body
    assert "Telcel" in first.html_body
    assert TEST_NUMBER not in first.subject + first.html_body
    # El PDF se pide a nombre de Ana, con la consulta de la corrida.
    assert setup.reports.asked == [("ana", 41, None, "ana")]


async def test_si_es_seguimiento_de_una_carpeta_pide_el_reporte_de_la_carpeta() -> None:
    setup = Setup()
    setup.runs.cases[SCHEDULED.lookup_id] = 3

    await setup.use_case.send(setup.run())

    assert setup.reports.asked == [("ana", 41, 3, "ana")]


async def test_sin_correos_no_genera_ni_manda_nada() -> None:
    setup = Setup()

    sent = await setup.use_case.send(setup.run(replace(SCHEDULED, report_emails=())))

    assert sent == 0
    assert setup.reports.asked == []
    assert setup.sender.attempts == 0


async def test_si_composio_falla_con_uno_sigue_con_los_demas(
    caplog: pytest.LogCaptureFixture,
) -> None:
    failure = MailSendError("Composio: 502 Bad Gateway", retryable=True)
    setup = Setup(sender=FakeMailSender(fail=failure, fail_for=frozenset({EMAILS[0]})))

    with caplog.at_level(logging.WARNING):
        sent = await setup.use_case.send(setup.run())

    assert sent == 1
    assert [mail.to for mail in setup.sender.sent] == [EMAILS[1]]
    [record] = [r for r in caplog.records if r.message == "El reporte por correo no salió"]
    assert record.__dict__["recipient"] == 1
    # Ni el correo ni el número en el log.
    assert EMAILS[0] not in caplog.text
    assert TEST_NUMBER not in caplog.text


async def test_una_falla_inesperada_del_buzon_no_se_propaga(
    caplog: pytest.LogCaptureFixture,
) -> None:
    class Broken(FakeMailSender):
        async def send(self, **_: object) -> str:
            raise RuntimeError(f"falló para {EMAILS[0]}")

    setup = Setup(sender=Broken())

    with caplog.at_level(logging.WARNING):
        sent = await setup.use_case.send(setup.run())

    assert sent == 0
    assert EMAILS[0] not in caplog.text


async def test_si_el_pdf_falla_el_correo_sale_sin_adjunto_y_lo_dice(
    caplog: pytest.LogCaptureFixture,
) -> None:
    setup = Setup(report_error=RuntimeError(f"sin datos de {TEST_NUMBER}"))

    with caplog.at_level(logging.WARNING):
        sent = await setup.use_case.send(setup.run())

    assert sent == len(EMAILS)
    assert all(mail.attachment is None for mail in setup.sender.sent)
    assert "no está disponible" in setup.sender.sent[0].html_body
    assert "No se pudo generar el PDF del reporte automático" in caplog.text
    assert TEST_NUMBER not in caplog.text


class ClockSetup:
    """El reloj con el reporte conectado."""

    def __init__(
        self,
        *,
        sender: FakeMailSender | None = None,
        reports_class: type[SendAutomaticReports] = SendAutomaticReports,
    ) -> None:
        self.now = datetime(2026, 12, 1, 15, 2, tzinfo=MEXICO_CITY)
        self.runs = FakeRuns(scheduled=[SCHEDULED], owners={ANA.user_id: (ANA, None)})
        self.scope = FakeScope()
        self.reports = FakeReports(self.scope)
        self.sender = sender or FakeMailSender()
        source = FakeSource({TEST_NUMBER: SourceRecord(lat="19.4", lng="-99.1")})
        lookup = RunLookup(source, FakeLog(), FakeLimiter(), FakeClock())
        self.clock = RunAutomaticLookups(
            self.runs,
            lookup,
            self.scope,
            lambda: self.now,
            reports=reports_class(self.runs, self.reports, self.sender, self.scope),
        )

    async def tick(self) -> None:
        await asyncio.gather(*await self.clock.tick())


async def test_el_reloj_manda_el_reporte_tras_la_corrida() -> None:
    setup = ClockSetup()

    await setup.tick()

    assert setup.runs.finished[1].status is RunStatus.FOUND
    assert [mail.to for mail in setup.sender.sent] == list(EMAILS)
    assert setup.reports.asked == [("ana", 1, None, "ana")]


async def test_si_el_reporte_revienta_la_corrida_queda_anotada() -> None:
    class Exploding(SendAutomaticReports):
        async def send(self, run: FinishedRun) -> int:
            raise RuntimeError("se cayó el reporte")

    setup = ClockSetup(reports_class=Exploding)

    await setup.tick()

    assert setup.runs.finished[1].status is RunStatus.FOUND


async def test_el_reloj_sin_consulta_no_manda_reporte() -> None:
    setup = ClockSetup()
    setup.runs.owners.clear()

    await setup.tick()

    assert setup.runs.finished[1].status is RunStatus.FAILED
    assert setup.sender.attempts == 0
