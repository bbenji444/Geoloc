"""Correo por Composio: manda el aviso de una búsqueda automática (F6, ADR-0002).

Composio es el «llavero» que guarda la autorización de la cuenta de correo
(Outlook o Gmail) y manda en su nombre. ``ComposioMailSender`` cumple
``MailSenderPort``: una sola cuenta conectada, fijada al construirlo.

Origen: ``ComposioEmailSender`` de ``monitor-noticias@a745797``
``backend/app/adapters/delivery/composio_channels.py`` (ADR-0001), adaptado:
solo el envío de correo, sin adjuntos (el cliente no puede subir archivos),
sin conectar cuentas ni WhatsApp, y los errores como ``MailSendError`` en vez
de ``SendResult``. La herramienta y los argumentos por proveedor y la
clasificación de errores reintentables son los del monitor.

La librería ``composio`` es síncrona: se llama en otro hilo.

Quién lo usa: el caso de uso que vacía la cola ``automatic_notices``; lo
arma ``main.py`` con la llave del ``.env``.

No hace: no reintenta ni guarda nada (eso es del caso de uso), no arma el
correo, y nunca escribe en el log el destinatario completo ni el cuerpo.
"""

import asyncio
import logging
import re
from collections.abc import Mapping
from enum import StrEnum
from typing import Any, Protocol

from composio import Composio

from app.application.ports.mail_sender import MailSendError

logger = logging.getLogger(__name__)


class MailProvider(StrEnum):
    """Proveedor de la cuenta conectada (el ``toolkit`` de Composio)."""

    OUTLOOK = "outlook"
    GMAIL = "gmail"


# Herramienta de Composio que manda el correo, y cómo se llama su campo de
# destino (del monitor, comprobado contra la librería 0.31 el 07/11/2026).
_SEND_TOOL: Mapping[MailProvider, tuple[str, str]] = {
    MailProvider.OUTLOOK: ("OUTLOOK_SEND_EMAIL", "to"),
    MailProvider.GMAIL: ("GMAIL_SEND_EMAIL", "recipient_email"),
}
# Palabras de un error que no se arregla reintentando (permiso, destino inválido).
_PERMANENT_HINTS = ("401", "403", "invalid", "not found", "permission", "unauthorized")
# Caídas del proveedor: siempre se reintentan, aunque su texto traiga una
# palabra de error permanente. En el monitor, un 502 de Cloudflare
# (12/11/2026) decía «returned an invalid or incomplete response» y se daba
# por perdido.
_TRANSIENT = re.compile(
    r"\b(?:500|502|503|504)\b|bad gateway|internal server error|service unavailable"
    r"|gateway timeout|timed? ?out",
    re.IGNORECASE,
)
# Letras del usuario que quedan a la vista en el log: basta para distinguir
# cuentas sin exponer la dirección.
_VISIBLE_ADDRESS_CHARS = 1
_MASK = "•••"
_BODY_PLACEHOLDER = "[cuerpo]"


class ComposioClient(Protocol):
    """Lo que se usa de ``composio.Composio`` (permite probar sin internet)."""

    @property
    def tools(self) -> Any:
        """Ejecución de herramientas."""
        ...


def _as_dict(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return value
    dump = getattr(value, "model_dump", None)
    return dump() if callable(dump) else dict(vars(value))


def _retryable(error: str) -> bool:
    if _TRANSIENT.search(error):
        return True
    lowered = error.lower()
    return not any(hint in lowered for hint in _PERMANENT_HINTS)


def mask_address(address: str) -> str:
    """Tapa una dirección de correo para el log.

    Args:
        address: La dirección completa.

    Returns:
        La primera letra del usuario y el dominio (``b•••@hotmail.com``); sin
        ``@``, solo la primera letra.

    Example:
        >>> mask_address("benji@example.com")
        'b•••@example.com'
    """
    user, at, domain = address.partition("@")
    return f"{user[:_VISIBLE_ADDRESS_CHARS]}{_MASK}{at}{domain}"


def _scrub(text: str, *, to: str, html_body: str) -> str:
    """Quita del texto de un error el destinatario completo y el cuerpo.

    El texto de Composio puede repetir lo que se le mandó, y ese texto termina
    en el log y en la cola de avisos.
    """
    if html_body:
        text = text.replace(html_body, _BODY_PLACEHOLDER)
    if to:
        text = re.sub(re.escape(to), mask_address(to), text, flags=re.IGNORECASE)
    return text


class ComposioMailSender:
    """Manda correos desde una cuenta conectada en Composio (``MailSenderPort``)."""

    def __init__(
        self,
        *,
        user_id: str,
        account_id: str,
        provider: MailProvider | str,
        api_key: str | None = None,
        client: ComposioClient | None = None,
    ) -> None:
        """Fija la cuenta que manda y cómo llegar a Composio.

        Args:
            user_id: Usuario de Composio dueño de la cuenta.
            account_id: Id de la cuenta conectada (``connected_account_id``).
            provider: ``outlook`` o ``gmail``.
            api_key: Llave del proyecto de Composio; el cliente real se crea
                hasta el primer envío.
            client: Cliente ya hecho (las pruebas pasan uno falso). Se pasa
                ``api_key`` o ``client``, no los dos.

        Raises:
            ValueError: Si el proveedor no existe o no se pasó exactamente uno
                de ``api_key`` y ``client``.
        """
        if bool(api_key) == (client is not None):
            msg = "Pasa api_key o client (uno de los dos)."
            raise ValueError(msg)
        self._provider = MailProvider(provider)
        self._user_id = user_id
        self._account_id = account_id
        # Sin cliente, la revisión de arriba ya garantiza una llave no vacía.
        self._api_key = api_key or ""
        self._client = client

    def _get_client(self) -> ComposioClient:
        if self._client is None:
            # Sin dangerously_allow_auto_upload_download_files (por omisión
            # False): el aviso no lleva adjuntos y así no puede subir archivos.
            self._client = Composio(api_key=self._api_key)
        return self._client

    async def send(self, *, to: str, subject: str, html_body: str) -> str:
        """Ver ``MailSenderPort.send``."""
        slug, to_field = _SEND_TOOL[self._provider]
        arguments: dict[str, Any] = {
            to_field: to,
            "subject": subject,
            "body": html_body,
            "is_html": True,
        }
        try:
            raw = await asyncio.to_thread(
                lambda: self._get_client().tools.execute(
                    slug,
                    arguments,
                    user_id=self._user_id,
                    connected_account_id=self._account_id,
                    dangerously_skip_version_check=True,
                )
            )
        except Exception as error:
            # La librería lanza por red, llave o cuenta: se traduce al error
            # del puerto y el caso de uso decide si reintenta. «from None»: la
            # excepción original puede llevar la dirección completa en su texto.
            text = f"Composio: {_scrub(str(error), to=to, html_body=html_body)}"
            self._log_failure(text, to)
            raise MailSendError(text, retryable=_retryable(text)) from None
        result = _as_dict(raw)
        data = _as_dict(result.get("data") or {})
        if result.get("successful"):
            ref = data.get("id") or data.get("message_id") or data.get("internetMessageId")
            return str(ref) if ref else ""
        raw_error = str(result.get("error") or "El proveedor rechazó el envío.")
        text = _scrub(raw_error, to=to, html_body=html_body)
        self._log_failure(text, to)
        raise MailSendError(text, retryable=_retryable(text))

    def _log_failure(self, text: str, to: str) -> None:
        logger.warning(
            "Composio no aceptó el correo",
            extra={"error": text, "provider": self._provider.value, "to": mask_address(to)},
        )
