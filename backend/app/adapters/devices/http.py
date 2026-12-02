"""Cliente HTTP de las fuentes públicas de la ficha del equipo (ADR-0004).

Lo comparten la lista TAC y Wikimedia. Reglas de buena educación con
servidores ajenos y gratuitos:

- un User-Agent honesto que dice quién pregunta (``DEVICE_CATALOG_USER_AGENT``),
  como pide la política de Wikimedia;
- pocas peticiones a la vez (``DEVICE_CATALOG_MAX_CONCURRENCY``);
- tiempo máximo de espera explícito y reintentos con espera creciente solo
  ante fallas pasajeras: sin conexión, tiempo agotado, 429 («más despacio»)
  o 5xx. Ante un 429 se respeta ``Retry-After`` (con tope);
- un tope de bytes por descarga, para que una respuesta rara no llene la
  memoria.

Solo viajan marca y modelo (nunca un IMEI). Aun así los logs dicen solo el
servidor y el código HTTP, no la dirección completa.

No hace: no entiende ninguna respuesta (eso es de cada fuente) ni salta
protecciones contra robots: si una fuente pide un CAPTCHA, simplemente falla.
"""

import asyncio
import json
import logging
from collections.abc import Mapping
from typing import Any
from urllib.parse import urlsplit

import httpx2
from tenacity import (
    AsyncRetrying,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)

from app.domain.devices import DeviceCatalogUnavailableError

logger = logging.getLogger(__name__)

# Espera entre reintentos: 1 s, 2 s, 4 s… con tope de 8 s, igual que el
# adaptador de las fuentes internas.
_RETRY_WAIT_MIN_SECONDS = 1.0
_RETRY_WAIT_MAX_SECONDS = 8.0
# Un Retry-After más largo que esto no se espera: la pantalla está esperando.
_MAX_RETRY_AFTER_SECONDS = 10.0
_TOO_MANY_REQUESTS = 429
_SERVER_ERROR = 500
_OK = 200

_UNAVAILABLE = "No se pudo consultar el catálogo de equipos en internet. Intenta más tarde."
_TOO_BIG = "La respuesta del catálogo de equipos es demasiado grande."
_BAD_FORMAT = "El catálogo de equipos respondió en un formato que no se reconoce."


class _TransientError(Exception):
    """Falla pasajera: vale la pena repetir la petición."""

    def __init__(self, wait_seconds: float = 0.0) -> None:
        super().__init__()
        self.wait_seconds = wait_seconds


def _retry_after(response: httpx2.Response) -> float:
    value = response.headers.get("Retry-After", "")
    try:
        return min(max(float(value), 0.0), _MAX_RETRY_AFTER_SECONDS)
    except ValueError:
        return 0.0


class CatalogHttp:
    """Peticiones GET educadas a las fuentes públicas.

    Args:
        client: Cliente de httpx2 compartido (lo cierra la API al apagarse).
        user_agent: Quién pregunta, con un contacto.
        timeout_seconds: Espera máxima por respuesta.
        max_retries: Reintentos ante fallas pasajeras.
        max_concurrency: Peticiones simultáneas.
    """

    def __init__(
        self,
        client: httpx2.AsyncClient,
        *,
        user_agent: str,
        timeout_seconds: float,
        max_retries: int,
        max_concurrency: int,
    ) -> None:
        self._client = client
        self._headers = {"User-Agent": user_agent}
        self._timeout = httpx2.Timeout(timeout_seconds)
        self._max_attempts = max_retries + 1
        self._slots = asyncio.Semaphore(max_concurrency)

    async def get_json(self, url: str, params: Mapping[str, str]) -> Any:
        """GET que devuelve JSON.

        Args:
            url: La dirección de la API pública.
            params: Los parámetros de la consulta.

        Returns:
            El cuerpo ya leído.

        Raises:
            DeviceCatalogUnavailableError: Si no respondió bien o no es JSON.
        """
        content, _ = await self.get_bytes(url, params=params, max_bytes=None)
        try:
            return json.loads(content)
        except ValueError:
            raise DeviceCatalogUnavailableError(_BAD_FORMAT) from None

    async def get_bytes(
        self,
        url: str,
        *,
        params: Mapping[str, str] | None = None,
        max_bytes: int | None,
    ) -> tuple[bytes, str]:
        """GET que devuelve el cuerpo crudo y su tipo.

        Args:
            url: La dirección.
            params: Los parámetros de la consulta, si hay.
            max_bytes: Tope de tamaño; ``None`` sin tope.

        Returns:
            El cuerpo y su ``Content-Type`` (sin parámetros, en minúsculas).

        Raises:
            DeviceCatalogUnavailableError: Si no respondió 200 tras los
                reintentos o pasó del tope.
        """
        host = urlsplit(url).hostname or ""
        try:
            async for attempt in AsyncRetrying(
                retry=retry_if_exception_type(_TransientError),
                stop=stop_after_attempt(self._max_attempts),
                wait=wait_exponential(min=_RETRY_WAIT_MIN_SECONDS, max=_RETRY_WAIT_MAX_SECONDS),
                reraise=True,
            ):
                with attempt:
                    async with self._slots:
                        return await self._once(url, params, max_bytes, host)
        except _TransientError:
            raise DeviceCatalogUnavailableError(_UNAVAILABLE, {"servidor": host}) from None
        # AsyncRetrying siempre devuelve o lanza; esto solo calma a mypy.
        raise DeviceCatalogUnavailableError(_UNAVAILABLE, {"servidor": host})

    async def _once(
        self, url: str, params: Mapping[str, str] | None, max_bytes: int | None, host: str
    ) -> tuple[bytes, str]:
        try:
            async with self._client.stream(
                "GET", url, params=params, headers=self._headers, timeout=self._timeout
            ) as response:
                status = response.status_code
                if status == _TOO_MANY_REQUESTS or status >= _SERVER_ERROR:
                    logger.warning(
                        "El catálogo de equipos pidió esperar o falló",
                        extra={"device_host": host, "status": status},
                    )
                    wait = _retry_after(response)
                    if wait:
                        await asyncio.sleep(wait)
                    raise _TransientError
                if status != _OK:
                    logger.warning(
                        "El catálogo de equipos respondió con error",
                        extra={"device_host": host, "status": status},
                    )
                    raise DeviceCatalogUnavailableError(_UNAVAILABLE, {"servidor": host})
                content = await _read_limited(response, max_bytes)
                kind = response.headers.get("Content-Type", "").split(";")[0].strip().lower()
                return content, kind
        except (httpx2.TimeoutException, httpx2.TransportError):
            # «from None»: la excepción de httpx2 lleva la dirección completa.
            raise _TransientError from None


async def _read_limited(response: httpx2.Response, max_bytes: int | None) -> bytes:
    chunks: list[bytes] = []
    size = 0
    async for chunk in response.aiter_bytes():
        size += len(chunk)
        if max_bytes is not None and size > max_bytes:
            raise DeviceCatalogUnavailableError(_TOO_BIG)
        chunks.append(chunk)
    return b"".join(chunks)
