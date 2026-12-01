"""Vaciar la bandeja de avisos por correo (``SendAutomaticNotices``)."""

from datetime import datetime, timedelta

import pytest

from app.application.clock import MEXICO_CITY
from app.application.ports.automatic_lookups import QueuedNotice
from app.application.ports.mail_sender import MailSendError
from app.application.use_cases.automatic_notices import BATCH_SIZE, SendAutomaticNotices
from app.domain.automatic_notices import MAX_ATTEMPTS, NoticeContent
from tests.unit.fake_automatic import FakeRuns, FakeScope
from tests.unit.fake_mail import FakeMailSender

pytestmark = pytest.mark.anyio

NOW = datetime(2026, 12, 1, 15, 3, tzinfo=MEXICO_CITY)
CONTENT = NoticeContent("Búsqueda automática: 55 •••• 0001 · Exitoso", "<p>Hola</p>")


def notice(notice_id: int = 1, attempts: int = 0) -> QueuedNotice:
    return QueuedNotice(notice_id, "ana@ejemplo.test", CONTENT, attempts)


def sender_for(runs: FakeRuns, mail: FakeMailSender) -> SendAutomaticNotices:
    return SendAutomaticNotices(runs, mail, FakeScope(), lambda: NOW)


async def test_manda_los_pendientes_y_los_marca() -> None:
    runs = FakeRuns(queued=[notice(1), notice(2)])
    mail = FakeMailSender()

    assert await sender_for(runs, mail).send_due() == 2

    assert runs.sent == {1: "fake-1", 2: "fake-2"}
    assert mail.sent[0].to == "ana@ejemplo.test"
    assert mail.sent[0].subject == CONTENT.subject


async def test_una_falla_pasajera_espera_lo_que_toca() -> None:
    runs = FakeRuns(queued=[notice(attempts=2)])
    mail = FakeMailSender(fail=MailSendError("503 del proveedor", retryable=True))

    assert await sender_for(runs, mail).send_due() == 0

    # Tercer intento fallido: la siguiente espera es de 15 minutos.
    assert runs.failed == {1: ("503 del proveedor", NOW + timedelta(minutes=15))}


async def test_una_falla_permanente_o_el_ultimo_intento_ya_no_reintentan() -> None:
    permanent = FakeRuns(queued=[notice()])
    last = FakeRuns(queued=[notice(attempts=MAX_ATTEMPTS - 1)])

    refused = FakeMailSender(fail=MailSendError("403", retryable=False))
    down = FakeMailSender(fail=MailSendError("503", retryable=True))

    await sender_for(permanent, refused).send_due()
    await sender_for(last, down).send_due()

    assert permanent.failed == {1: ("403", None)}
    assert last.failed == {1: ("503", None)}


async def test_toma_los_avisos_por_tandas() -> None:
    runs = FakeRuns(queued=[notice(i) for i in range(BATCH_SIZE + 1)])

    assert await sender_for(runs, FakeMailSender()).send_due() == BATCH_SIZE
    assert len(runs.queued) == 1
