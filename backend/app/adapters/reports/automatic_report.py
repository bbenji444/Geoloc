"""El reporte (PDF y HTML) del correo de una corrida automática, el de «Generar reporte».

``GeneratedAutomaticReport`` cumple ``AutomaticReportPort`` usando el mismo
``GenerateReports`` de los botones de la pantalla (ADR-0005): el PDF y el
HTML que llegan por correo son idénticos a los que se descargan, y cada
generación queda en la bitácora igual (``report.case_generated`` o ``report.lookup_generated``, sin
el número completo), a nombre de la dueña de la búsqueda y sin IP, porque no
la pidió un navegador.

- Si la búsqueda es el seguimiento de un número de una carpeta: el reporte de
  **la carpeta** (todos sus números y el trayecto de cada uno), con todo el
  historial de cada número (la corrida no elige periodo; de un número con
  más de 500 consultas van las 500 más recientes) y el radio de coincidencia
  de fábrica (500 m).
- Si no, o si la carpeta ya no se puede leer (la borraron entre la corrida y
  el reporte): el de **la consulta** de esa corrida.

Quién lo usa: ``SendAutomaticReports``, armado en ``app/main.py``. Quien
llama ya puso la base a nombre de la dueña (``DbScopePort.user``).

No hace: no manda nada, no guarda el reporte ni decide a quién va.
"""

from app.application.ports.mail_sender import MailAttachment
from app.application.use_cases.reports import GenerateReports
from app.domain.access import AuthUser
from app.domain.errors import CaseNotFoundError
from app.domain.reports import ReportFormat


class GeneratedAutomaticReport:
    """``AutomaticReportPort`` sobre ``GenerateReports``.

    Args:
        reports: El caso de uso de los reportes (``app.state.reports``).
    """

    def __init__(self, reports: GenerateReports) -> None:
        self._reports = reports

    async def report(
        self, user: AuthUser, lookup_id: int, case_id: int | None, fmt: ReportFormat
    ) -> MailAttachment:
        """Ver ``AutomaticReportPort.report``."""
        if case_id is not None:
            try:
                report = await self._reports.case(user, None, case_id, fmt)
            except CaseNotFoundError:
                pass
            else:
                return MailAttachment(report.filename, report.content)
        report = await self._reports.lookup(user, None, lookup_id, fmt)
        return MailAttachment(report.filename, report.content)
