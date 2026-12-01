"""Mandar los avisos por correo de la bandeja (F6, ADR-0002).

Cada minuto, después de las corridas, toma los avisos pendientes cuyo
intento ya llegó y los manda por el buzón conectado (``MailSenderPort``).
Si falla algo pasajero, el aviso vuelve a la fila con la espera que sigue
(1, 5, 15, 30, 60, 120 y 240 minutos, como el monitor); si la falla no se
arregla reintentando (llave o destino inválidos) o ya no hay más intentos,
queda ``failed``.

El log lleva el id del aviso y el error del buzón (ya sin destinatario ni
cuerpo); nunca el número ni el correo.

No hace: no arma el aviso (``domain/automatic_notices.py``) ni decide cada
cuándo se llama (``app/main.py``).
"""

import logging
from collections.abc import Callable
from datetime import datetime

from app.application.ports.automatic_lookups import AutomaticRunsPort, DbScopePort
from app.application.ports.mail_sender import MailSenderPort, MailSendError
from app.domain.automatic_notices import next_attempt_at

logger = logging.getLogger(__name__)

# Avisos por vuelta: con el tope diario, una persona no junta más de 48.
BATCH_SIZE = 20


class SendAutomaticNotices:
    """Vacía la bandeja de avisos.

    Args:
        runs: La bandeja (como el sistema).
        sender: El buzón.
        scope: A nombre de quién va cada consulta a la base.
        now: Este momento en la Ciudad de México.
    """

    def __init__(
        self,
        runs: AutomaticRunsPort,
        sender: MailSenderPort,
        scope: DbScopePort,
        now: Callable[[], datetime],
    ) -> None:
        self._runs = runs
        self._sender = sender
        self._scope = scope
        self._now = now

    async def send_due(self) -> int:
        """Manda los avisos que tocan.

        Returns:
            Cuántos salieron.
        """
        with self._scope.system():
            notices = await self._runs.due_notices(self._now(), BATCH_SIZE)
        sent = 0
        for notice in notices:
            try:
                ref = await self._sender.send(
                    to=notice.destination,
                    subject=notice.content.subject,
                    html_body=notice.content.html_body,
                )
            except MailSendError as error:
                attempts = notice.attempts + 1
                retry = next_attempt_at(attempts, self._now()) if error.retryable else None
                with self._scope.system():
                    await self._runs.notice_failed(notice.notice_id, error.message, retry)
                logger.warning(
                    "El aviso por correo no salió",
                    extra={
                        "notice_id": notice.notice_id,
                        "attempts": attempts,
                        "retry": retry is not None,
                        "error": error.message,
                    },
                )
                continue
            with self._scope.system():
                await self._runs.notice_sent(notice.notice_id, ref)
            sent += 1
        return sent
