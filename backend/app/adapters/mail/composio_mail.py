"""Correo por Composio: avisos y reportes de las búsquedas automáticas (ADR-0002).

Composio es el «llavero» que guarda la autorización de la cuenta de correo
(Outlook o Gmail) y manda en su nombre. ``ComposioMailSender`` cumple
``MailSenderPort``: una sola cuenta conectada, fijada al construirlo.

Origen: ``ComposioEmailSender`` de ``monitor-noticias@a745797``
``backend/app/adapters/delivery/composio_channels.py`` (ADR-0001), adaptado:
solo el envío de correo, sin conectar cuentas ni WhatsApp, y los errores como
``MailSendError`` en vez de ``SendResult``. La herramienta y los argumentos
por proveedor, la clasificación de errores reintentables y el adjunto son
los del monitor: cada adjunto se escribe en un archivo y se le pasa su ruta en
``attachment``; Composio lo sube. Con varios (el reporte en PDF y en HTML,
13/12/2026) va la lista de rutas: ``OUTLOOK_SEND_EMAIL`` y
``GMAIL_SEND_EMAIL`` aceptan «a single file or a list of files» (su esquema
en Composio, consultado el 13/12/2026) y la librería sube cada ruta de la
lista. Igual que en el monitor
(``build_composio_client``), el cliente solo puede subir archivos de **una**
carpeta propia (``file_upload_dirs``): si por un error se le pidiera
adjuntar el ``.env``, se niega. Cada adjunto vive ahí solo mientras se manda.

La librería ``composio`` es síncrona: se llama en otro hilo.

Quién lo usa: el caso de uso que vacía la cola ``automatic_notices`` y el que
manda el reporte de cada corrida; lo arma ``main.py`` con la llave del
``.env``.

No hace: no reintenta ni guarda nada (eso es del caso de uso), no arma el
correo, y nunca escribe en el log el destinatario completo ni el cuerpo.
"""

import asyncio
import logging
import re
import shutil
import tempfile
from collections.abc import Mapping, Sequence
from enum import StrEnum
from pathlib import Path
from typing import Any, Protocol

from composio import Composio

from app.application.ports.mail_sender import MailAttachment, MailSendError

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
# Carpeta (dentro de la carpeta temporal del sistema) de la que el cliente
# puede subir adjuntos, si no se da otra.
_UPLOAD_DIR_NAME = "localizador-adjuntos"
# Un nombre de adjunto sin carpetas ni caracteres raros (lo arma el reporte,
# pero aquí se vuelve a limpiar antes de tocar el disco).
_UNSAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")
_DEFAULT_ATTACHMENT_NAME = "reporte.pdf"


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

    def __init__(  # noqa: PLR0913 — la cuenta, la llave y la carpeta, cada una por nombre.
        self,
        *,
        user_id: str,
        account_id: str,
        provider: MailProvider | str,
        api_key: str | None = None,
        client: ComposioClient | None = None,
        upload_dir: Path | None = None,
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
            upload_dir: Única carpeta de la que se suben adjuntos; por
                omisión, ``localizador-adjuntos`` en la carpeta temporal.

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
        self._upload_dir = upload_dir or Path(tempfile.gettempdir()) / _UPLOAD_DIR_NAME

    def _get_client(self) -> ComposioClient:
        if self._client is None:
            # Como build_composio_client del monitor: sube adjuntos, pero solo
            # de su carpeta y con la protección de archivos sensibles.
            self._upload_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
            self._client = Composio(
                api_key=self._api_key,
                dangerously_allow_auto_upload_download_files=True,
                file_upload_dirs=[str(self._upload_dir)],
                sensitive_file_upload_protection=True,
            )
        return self._client

    def _write_attachments(self, attachments: Sequence[MailAttachment]) -> list[Path]:
        """Escribe los adjuntos en una subcarpeta del envío (dos envíos no chocan)."""
        self._upload_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        folder = Path(tempfile.mkdtemp(dir=self._upload_dir))
        paths: list[Path] = []
        for attachment in attachments:
            name = _UNSAFE_NAME.sub("_", Path(attachment.filename).name) or _DEFAULT_ATTACHMENT_NAME
            path = folder / name
            path.write_bytes(attachment.content)
            paths.append(path)
        return paths

    async def send(
        self,
        *,
        to: str,
        subject: str,
        html_body: str,
        attachments: Sequence[MailAttachment] = (),
    ) -> str:
        """Ver ``MailSenderPort.send``."""
        if not attachments:
            return await self._send(to=to, subject=subject, html_body=html_body, paths=[])
        paths = await asyncio.to_thread(self._write_attachments, attachments)
        try:
            return await self._send(to=to, subject=subject, html_body=html_body, paths=paths)
        finally:
            # El reporte lleva la ubicación: no se queda en el disco.
            await asyncio.to_thread(shutil.rmtree, paths[0].parent, True)

    async def _send(self, *, to: str, subject: str, html_body: str, paths: list[Path]) -> str:
        slug, to_field = _SEND_TOOL[self._provider]
        arguments: dict[str, Any] = {
            to_field: to,
            "subject": subject,
            "body": html_body,
            "is_html": True,
        }
        # Uno solo va como antes (la ruta); varios, como lista de rutas.
        if len(paths) == 1:
            arguments["attachment"] = str(paths[0])
        elif paths:
            arguments["attachment"] = [str(path) for path in paths]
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
