"""Puerto del reporte PDF que se adjunta al correo de una corrida automática.

``AutomaticReportPort`` da los bytes del PDF de **la consulta que hizo una
corrida** o, si la búsqueda automática es el seguimiento de un número de una
carpeta, el de **la carpeta** (todo su trayecto, que es lo que sirve para
seguir un caso). Quien llama ya puso la base a nombre de la dueña de la
búsqueda (``DbScopePort.user``): el reporte se lee con sus permisos, como si
lo pidiera desde la pantalla.

Su adaptador (``adapters/reports/automatic_report.py``) usa el mismo
``GenerateReports`` de los botones «Generar reporte» (ADR-0005): el PDF que
llega por correo es idéntico al que se descarga.

Quién lo usa: ``SendAutomaticReports``.

No hace: no manda nada ni decide a quién (``SendAutomaticReports``).
"""

from typing import Protocol

from app.application.ports.mail_sender import MailAttachment
from app.domain.access import AuthUser


class AutomaticReportPort(Protocol):
    """Dibuja el reporte PDF de una corrida."""

    async def pdf(self, user: AuthUser, lookup_id: int, case_id: int | None) -> MailAttachment:
        """El reporte en PDF, listo para adjuntar.

        Args:
            user: La dueña de la búsqueda automática (a su nombre se lee).
            lookup_id: La consulta que hizo la corrida.
            case_id: La carpeta de la que es seguimiento, o ``None``.

        Returns:
            El PDF con su nombre de archivo.

        Raises:
            Exception: Cualquier falla al leer o dibujar; quien llama la
                registra y sigue sin adjunto.
        """
        ...
