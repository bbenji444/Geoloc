"""El correo con el reporte PDF de cada corrida automática.

Benji, 02/12/2026: «al igual que el monitor de noticias, simplemente nosotros
pongamos el correo o los correos a los que queremos que nos llegue el
reporte y ya». Cada búsqueda automática guarda una lista de correos
(``report_emails``, revisada en ``domain/report_emails.py``); tras cada
corrida que hizo una consulta, a cada uno le llega un correo corto con el
reporte PDF adjunto.

A diferencia del aviso de la ADR-0002 (sin ubicación, al correo de la
cuenta), aquí la persona escribe a mano a quién va el reporte, y el PDF sí
lleva el punto: es el mismo reporte que se genera en la pantalla. El asunto
y el cuerpo siguen llevando el número tapado («55 •••• 5088»), porque se
ven en una pantalla bloqueada o en la lista del buzón.

``report_mail_content`` arma el asunto y el cuerpo con la forma del correo
de los envíos programados del monitor (``delivery_reports._body``).

No hace: no manda nada (``MailSenderPort``), no dibuja el PDF
(``AutomaticReportPort``) ni decide cuándo se manda (el reloj).
"""

from dataclasses import dataclass
from datetime import datetime
from html import escape

from app.domain.automatic_lookups import RunStatus, masked_phone
from app.domain.automatic_notices import status_word
from app.domain.lookup import LookupSource

# Cómo se llama cada compañía en el correo (frontend: LOOKUP_SOURCES).
_COMPANY = {LookupSource.A: "Telcel", LookupSource.B: "Altán"}


@dataclass(frozen=True, slots=True)
class ReportMailContent:
    """Asunto y cuerpo (HTML) del correo del reporte.

    Attributes:
        subject: Asunto.
        html_body: Cuerpo en HTML sencillo, ya escapado.
    """

    subject: str
    html_body: str


def report_mail_content(  # noqa: PLR0913 — cada dato del correo, por nombre (*)
    *,
    query: str,
    source: LookupSource,
    status: RunStatus,
    slot: datetime,
    note: str,
    attachment_name: str | None,
) -> ReportMailContent:
    """Arma el correo del reporte de una corrida.

    Copia la forma del correo de los envíos del monitor: saludo, un título
    con qué y cuándo, una lista corta y la línea del adjunto.

    Args:
        query: El número (sale tapado).
        source: La compañía consultada.
        status: Cómo terminó la corrida.
        slot: Su hora programada (Ciudad de México).
        note: La nota de la búsqueda («Caso: Robo»), o vacía.
        attachment_name: El nombre del PDF adjunto, o ``None`` si no se pudo
            generar.

    Returns:
        El asunto y el cuerpo.

    Example:
        >>> from datetime import datetime
        >>> report_mail_content(query="5550005088", source=LookupSource.A,
        ...     status=RunStatus.FOUND, slot=datetime(2026, 12, 2, 15, 0), note="",
        ...     attachment_name="r.pdf").subject
        'Reporte 55 •••• 5088 · corrida 02/12/2026, 15:00 (CDMX)'
    """
    phone = masked_phone(query)
    when = f"{slot:%d/%m/%Y, %H:%M}"
    items = [
        f"<li><b>Compañía:</b> {escape(_COMPANY[source])}</li>",
        f"<li><b>Resultado:</b> {escape(status_word(status))}</li>",
    ]
    if note:
        items.append(f"<li><b>Nota:</b> {escape(note)}</li>")
    attachment = (
        f"<p>El reporte completo va adjunto: <i>{escape(attachment_name)}</i>.</p>"
        if attachment_name
        else "<p>El PDF de esta corrida no está disponible; puedes generarlo desde el "
        "localizador.</p>"
    )
    body = (
        "<p>Hola,</p>"
        "<p>Este es el reporte automático del Localizador (Oráculo).</p>"
        f"<h3>Búsqueda automática {escape(phone)} · {escape(when)} (CDMX)</h3>"
        f"<ul>{''.join(items)}</ul>"
        f"{attachment}"
        "<p>— Envíos automáticos de Oráculo</p>"
    )
    return ReportMailContent(f"Reporte {phone} · corrida {when} (CDMX)", body)
