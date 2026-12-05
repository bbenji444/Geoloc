"""Los correos a los que va el reporte de una búsqueda automática.

Benji, 02/12/2026: «simplemente nosotros pongamos el correo o los correos a
los que queremos que nos llegue el reporte». Aquí se revisa esa lista con
la forma de correo que acepta el monitor (``domain/deliveries.py``), más un
tope por búsqueda.

Vive aparte de ``automatic_reports.py`` porque ``automatic_lookups.py`` la
usa al revisar el formulario, y ``automatic_reports.py`` importa de ese
módulo (así no hay un ciclo).

No hace: no manda nada ni arma el correo (``automatic_reports.py``).
"""

import re
from collections.abc import Iterable

from app.domain.errors import ScheduleValidationError

# Correos por búsqueda: el equipo que sigue un caso cabe de sobra; más que
# eso ya es una lista de distribución (que se escribe como un solo correo).
MAX_REPORT_EMAILS = 5
# Largo máximo de una dirección de correo (RFC 5321, sección 4.5.3.1.3).
MAX_EMAIL_CHARS = 254
# La misma forma que acepta el monitor (domain/deliveries.py, ``_EMAIL``):
# algo@algo.algo, sin espacios. La prueba de verdad es que el correo llegue.
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
# El nombre del campo en la pantalla, para que el error salga junto a él.
REPORT_EMAILS_FIELD = "reportEmails"


def _invalid(message: str) -> ScheduleValidationError:
    # La misma forma que los errores del horario (domain/automatic_lookups.py).
    return ScheduleValidationError(
        message, {"problemas": [{"campo": REPORT_EMAILS_FIELD, "mensaje": message}]}
    )


def clean_report_emails(raw: Iterable[str]) -> tuple[str, ...]:
    """Revisa los correos a los que va el reporte.

    Quita espacios, pasa a minúsculas y quita repetidos (conserva el orden
    en que se escribieron).

    Args:
        raw: Los correos como los escribió la persona.

    Returns:
        Los correos limpios; vacío = sin reporte por correo.

    Raises:
        ScheduleValidationError: Si alguno no parece correo, es demasiado
            largo o son más de ``MAX_REPORT_EMAILS``.

    Example:
        >>> clean_report_emails([" Ana@Ejemplo.test ", "ana@ejemplo.test"])
        ('ana@ejemplo.test',)
    """
    clean: list[str] = []
    for value in raw:
        email = value.strip().lower()
        if not email or email in clean:
            continue
        if len(email) > MAX_EMAIL_CHARS or not _EMAIL.match(email):
            raise _invalid("Revisa los correos del reporte: uno no parece un correo válido.")
        clean.append(email)
    if len(clean) > MAX_REPORT_EMAILS:
        raise _invalid(f"El reporte puede ir a {MAX_REPORT_EMAILS} correos como máximo.")
    return tuple(clean)
