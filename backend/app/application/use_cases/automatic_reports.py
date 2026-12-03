"""Mandar el reporte PDF de una corrida automática a sus correos.

Benji, 02/12/2026: «al igual que el monitor de noticias, simplemente nosotros
pongamos el correo o los correos a los que queremos que nos llegue el
reporte y ya». Al terminar una corrida que hizo una consulta, si la búsqueda
tiene correos para el reporte (``report_emails``):

1. se genera el PDF **a nombre de la dueña** (``AutomaticReportPort``): el
   de la carpeta si la búsqueda es el seguimiento de un número de una, si no
   el de la consulta de la corrida;
2. se manda un correo a cada dirección con el PDF adjunto
   (``MailSenderPort``), con el asunto y el cuerpo del monitor
   (``domain/automatic_reports.py``).

Nada de esto puede tumbar la corrida: si el PDF falla, el correo sale sin
adjunto y lo dice; si un correo no sale, se anota en el log y se sigue con
el siguiente. El log lleva ids, la posición del destinatario y el error del
buzón (que ya viene sin la dirección), **nunca el número ni el correo**.

Sin bandeja ni reintentos, a propósito: el reporte de la siguiente corrida
ya trae lo nuevo, y así no se guardan PDF con ubicaciones en la base.

No hace: no decide cuándo corre (``automatic_clock.py``) ni dibuja el PDF.
"""

import logging
from dataclasses import dataclass
from datetime import datetime

from app.application.ports.automatic_lookups import AutomaticRunsPort, DbScopePort
from app.application.ports.automatic_report import AutomaticReportPort
from app.application.ports.mail_sender import MailAttachment, MailSenderPort, MailSendError
from app.domain.access import AuthUser
from app.domain.automatic_lookups import RunStatus, ScheduledLookup
from app.domain.automatic_reports import report_mail_content

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class FinishedRun:
    """Una corrida que ya terminó y consultó.

    Attributes:
        scheduled: La búsqueda automática.
        owner: Su dueña (a su nombre se genera el reporte).
        run_id: El id de la corrida.
        slot: Su hora programada (Ciudad de México).
        status: Cómo terminó.
        lookup_id: La consulta que hizo.
    """

    scheduled: ScheduledLookup
    owner: AuthUser
    run_id: int
    slot: datetime
    status: RunStatus
    lookup_id: int


class SendAutomaticReports:
    """Manda el reporte PDF de una corrida a los correos de su búsqueda.

    Args:
        runs: De qué carpeta es seguimiento la búsqueda (como el sistema).
        reports: Quien dibuja el PDF.
        sender: El buzón (Composio).
        scope: A nombre de quién va cada consulta a la base.
    """

    def __init__(
        self,
        runs: AutomaticRunsPort,
        reports: AutomaticReportPort,
        sender: MailSenderPort,
        scope: DbScopePort,
    ) -> None:
        self._runs = runs
        self._reports = reports
        self._sender = sender
        self._scope = scope

    async def send(self, run: FinishedRun) -> int:
        """Manda el reporte de la corrida a cada correo de su búsqueda.

        Nunca lanza (salvo que cancelen la tarea): las fallas quedan en el log.

        Args:
            run: La corrida terminada.

        Returns:
            Cuántos correos salieron.
        """
        recipients = run.scheduled.report_emails
        if not recipients:
            return 0
        ids = {"automatic_lookup_id": run.scheduled.lookup_id, "run_id": run.run_id}
        attachment = await self._attachment(run, ids)
        content = report_mail_content(
            query=run.scheduled.query,
            source=run.scheduled.source,
            status=run.status,
            slot=run.slot,
            note=run.scheduled.note,
            attachment_name=attachment.filename if attachment else None,
        )
        sent = 0
        for position, to in enumerate(recipients, start=1):
            try:
                await self._sender.send(
                    to=to,
                    subject=content.subject,
                    html_body=content.html_body,
                    attachment=attachment,
                )
            except MailSendError as error:
                # El texto del error ya viene sin la dirección (adaptador).
                logger.warning(
                    "El reporte por correo no salió",
                    extra={**ids, "recipient": position, "error": error.message},
                )
                continue
            except Exception as error:
                # Solo el tipo: el texto de una falla inesperada podría traer
                # la dirección o el cuerpo.
                logger.warning(
                    "Falla inesperada al mandar el reporte por correo",
                    extra={**ids, "recipient": position, "error": type(error).__name__},
                )
                continue
            sent += 1
        logger.info(
            "Reporte de corrida automática mandado",
            extra={**ids, "sent": sent, "recipients": len(recipients)},
        )
        return sent

    async def _attachment(self, run: FinishedRun, ids: dict[str, int]) -> MailAttachment | None:
        try:
            with self._scope.system():
                case_id = await self._runs.case_of(run.scheduled.lookup_id)
            with self._scope.user(run.owner):
                return await self._reports.pdf(run.owner, run.lookup_id, case_id)
        except Exception as error:
            # Sin el texto: puede traer datos de la consulta. El correo sale
            # sin adjunto y lo dice.
            logger.warning(
                "No se pudo generar el PDF del reporte automático",
                extra={**ids, "error": type(error).__name__},
            )
            return None
