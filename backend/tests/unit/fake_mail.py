"""Buzón en memoria que cumple ``MailSenderPort`` (para pruebas).

Guarda cada correo que se le pide y, si se le da un error, lo lanza en vez
de «mandar». No manda nada a ningún lado.
"""

from collections.abc import Sequence
from dataclasses import dataclass

from app.application.ports.mail_sender import MailAttachment, MailSendError


@dataclass(frozen=True, slots=True)
class SentMail:
    to: str
    subject: str
    html_body: str
    attachments: tuple[MailAttachment, ...] = ()


class FakeMailSender:
    def __init__(
        self, *, fail: MailSendError | None = None, fail_for: frozenset[str] = frozenset()
    ) -> None:
        self.fail = fail
        # Solo falla para estas direcciones (si se da ``fail``).
        self.fail_for = fail_for
        self.sent: list[SentMail] = []
        self.attempts = 0

    async def send(
        self,
        *,
        to: str,
        subject: str,
        html_body: str,
        attachments: Sequence[MailAttachment] = (),
    ) -> str:
        self.attempts += 1
        if self.fail is not None and (not self.fail_for or to in self.fail_for):
            raise self.fail
        self.sent.append(SentMail(to, subject, html_body, tuple(attachments)))
        return f"fake-{len(self.sent)}"
