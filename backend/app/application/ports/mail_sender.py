"""Puerto del correo: avisos y reportes de las búsquedas automáticas (F6, ADR-0002).

- ``MailSenderPort``: manda un correo HTML a una dirección, con los adjuntos
  que lleve (ninguno, uno o varios), y regresa la referencia que dio el proveedor. Su adaptador es
  ``adapters/mail/composio_mail.py`` (Composio, igual que el monitor).
- ``MailAttachment``: un archivo adjunto (el reporte en PDF o en HTML).
- ``MailSendError``: el envío falló; dice si vale la pena reintentar.

Quién lo usa: el caso de uso que vacía la cola ``automatic_notices``, que
decide cuándo reintentar con las esperas de ``domain/automatic_notices.py``,
y el que manda el reporte (PDF y HTML) de cada corrida (``automatic_reports.py``).

``MailSendError`` vive aquí y no en ``domain/errors.py`` porque ese archivo
es copia idéntica del monitor (docs/piezas-del-monitor.md).

No hace: no arma el asunto ni el cuerpo (``domain/automatic_notices.py``),
no reintenta ni guarda nada.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol


class MailSendError(Exception):
    """El correo no salió.

    Attributes:
        message: Qué pasó, sin el destinatario completo ni el cuerpo.
        retryable: ``True`` si es una falla pasajera (caída del proveedor,
            tiempo agotado) y conviene reintentar; ``False`` si reintentar no
            la arregla (llave, permiso o destinatario inválidos).
    """

    def __init__(self, message: str, retryable: bool) -> None:
        super().__init__(message)
        self.message = message
        self.retryable = retryable


@dataclass(frozen=True, slots=True)
class MailAttachment:
    """Un archivo adjunto (el reporte de una corrida, en PDF o en HTML).

    Attributes:
        filename: Nombre con el que llega (sin el número consultado).
        content: Sus bytes.
    """

    filename: str
    content: bytes


class MailSenderPort(Protocol):
    """Un buzón que manda correos en nombre del módulo."""

    async def send(
        self,
        *,
        to: str,
        subject: str,
        html_body: str,
        attachments: Sequence[MailAttachment] = (),
    ) -> str:
        """Manda un correo HTML.

        Args:
            to: Dirección de destino.
            subject: Asunto.
            html_body: Cuerpo en HTML, ya armado y escapado.
            attachments: Los archivos adjuntos, en orden (el reporte en PDF
                y en HTML); vacío si no lleva.

        Returns:
            La referencia del mensaje que dio el proveedor; cadena vacía si
            el proveedor no dio ninguna.

        Raises:
            MailSendError: Si el correo no salió (con ``retryable``).
        """
        ...
