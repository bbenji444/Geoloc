"""El aviso por correo de una corrida automática (F6, ADR-0002).

Benji eligió (01/12/2026) el correo **sin ubicación**: avisa que hay un
resultado nuevo y lo demás se ve en el localizador. El asunto y el cuerpo
llevan el número tapado («55 •••• 5088»), cómo salió y la hora; nunca
coordenadas, antena ni IMEI.

Las esperas entre intentos son las de los envíos del monitor
(``domain/deliveries.py``): 1, 5, 15, 30, 60, 120 y 240 minutos, unas 8 horas
en total.

No hace: no manda nada (``MailSenderPort``) ni decide a quién (el caso de
uso usa el correo de la cuenta).
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from html import escape

from app.domain.automatic_lookups import RunStatus, masked_phone

# Esperas entre intentos (las del monitor); después del último, se da por fallido.
RETRY_DELAYS_MINUTES = (1, 5, 15, 30, 60, 120, 240)
MAX_ATTEMPTS = len(RETRY_DELAYS_MINUTES) + 1

# Las mismas palabras del historial (Benji, 29/11/2026: «solamente pon
# exitoso y error»); la que no consultó lo dice.
_STATUS_WORD = {
    RunStatus.FOUND: "Exitoso",
    RunStatus.FOUND_WITHOUT_COORDINATES: "Error",
    RunStatus.NOT_FOUND: "Error",
    RunStatus.SOURCE_ERROR: "Error",
    RunStatus.FAILED: "Error",
    RunStatus.CANCELLED: "Cancelada",
    RunStatus.MISSED: "Omitida",
    RunStatus.RUNNING: "En curso",
}
# El porqué de un «Error», sin datos del teléfono.
_STATUS_DETAIL = {
    RunStatus.FOUND_WITHOUT_COORDINATES: "la compañía respondió sin ubicación",
    RunStatus.NOT_FOUND: "fuera de alcance",
    RunStatus.SOURCE_ERROR: "la compañía no respondió",
    RunStatus.FAILED: "no se pudo consultar",
}


def status_word(status: RunStatus) -> str:
    """Cómo salió una corrida, en una palabra («Exitoso», «Error»…)."""
    return _STATUS_WORD[status]


@dataclass(frozen=True, slots=True)
class NoticeContent:
    """Asunto y cuerpo (HTML) de un aviso.

    Attributes:
        subject: Asunto.
        html_body: Cuerpo en HTML sencillo.
    """

    subject: str
    html_body: str


def notice_content(
    *, query: str, status: RunStatus, slot: datetime, note: str, link: str | None
) -> NoticeContent:
    """Arma el aviso de una corrida.

    Args:
        query: El número (sale tapado).
        status: Cómo terminó la corrida.
        slot: Su hora programada (Ciudad de México).
        note: La nota de la búsqueda («Caso 123»), o vacía.
        link: Dónde abrir el localizador, si se conoce.

    Returns:
        El asunto y el cuerpo, sin ubicación.

    Example:
        >>> from datetime import datetime
        >>> notice_content(query="5550005088", status=RunStatus.FOUND,
        ...                slot=datetime(2026, 12, 1, 15, 0), note="", link=None).subject
        'Búsqueda automática: 55 •••• 5088 · Exitoso'
    """
    phone = masked_phone(query)
    word = status_word(status)
    detail = _STATUS_DETAIL.get(status)
    outcome = f"{word} ({detail})" if detail else word
    lines = [
        f"<p>Búsqueda automática de <strong>{escape(phone)}</strong>.</p>",
        f"<p>Resultado: <strong>{escape(outcome)}</strong>.</p>",
        f"<p>Hora programada: {slot:%d/%m/%Y, %H:%M} (Ciudad de México).</p>",
    ]
    if note:
        lines.append(f"<p>Nota: {escape(note)}</p>")
    where = f'<a href="{escape(link, quote=True)}">el localizador</a>' if link else "el localizador"
    lines.append(f"<p>Por seguridad, la ubicación solo se ve en {where}.</p>")
    return NoticeContent(f"Búsqueda automática: {phone} · {word}", "\n".join(lines))


def next_attempt_at(attempts: int, now: datetime) -> datetime | None:
    """Cuándo reintentar después de ``attempts`` intentos fallidos.

    Args:
        attempts: Intentos hechos (el que acaba de fallar incluido).
        now: Este momento.

    Returns:
        El momento del siguiente intento, o ``None`` si ya no hay más.

    Example:
        >>> from datetime import datetime
        >>> next_attempt_at(1, datetime(2026, 12, 1, 15, 0))
        datetime.datetime(2026, 12, 1, 15, 1)
    """
    if attempts < 1 or attempts > len(RETRY_DELAYS_MINUTES):
        return None
    return now + timedelta(minutes=RETRY_DELAYS_MINUTES[attempts - 1])
