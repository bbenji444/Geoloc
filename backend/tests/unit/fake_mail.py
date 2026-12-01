"""Buzón en memoria que cumple ``MailSenderPort`` (para pruebas).

Guarda cada correo que se le pide y, si se le da un error, lo lanza en vez
de «mandar». No manda nada a ningún lado.
"""

from dataclasses import dataclass

from app.application.ports.mail_sender import MailSendError


@dataclass(frozen=True, slots=True)
class SentMail:
    to: str
    subject: str
    html_body: str


class FakeMailSender:
    def __init__(self, *, fail: MailSendError | None = None) -> None:
        self.fail = fail
        self.sent: list[SentMail] = []
        self.attempts = 0

    async def send(self, *, to: str, subject: str, html_body: str) -> str:
        self.attempts += 1
        if self.fail is not None:
            raise self.fail
        self.sent.append(SentMail(to, subject, html_body))
        return f"fake-{len(self.sent)}"
