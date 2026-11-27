"""Fuente real: consulta el servicio interno de Telcel y Altán por HTTP.

Implementa ``LookupSourcePort`` con un GET por consulta. Las rutas, el token
y el número a marcar salen del ``.env`` (``SOURCE_A_*``, ``SOURCE_B_*``); los
nombres de los parámetros se confirmaron con los enlaces que dio Benji el
26/11/2026:

- Telcel: ``token`` y ``number`` (el número consultado);
- Altán: ``token``, ``numero_a_marcar`` (fijo) y ``numero_objetivo``.

El servicio pide el token y el número **en la URL**. Por eso esa URL nunca
se escribe en un log ni en un mensaje de error: httpx2 queda en WARNING
(``core/logging.py``) y los errores se traducen sin encadenar la excepción
original, que lleva la petición completa.

Tiempos: una consulta tarda hasta unos 4 minutos (la de Altán hace una
llamada) y corre en segundo plano (``lookup_jobs.py``). Se espera
``SOURCE_TIMEOUT_SECONDS`` y un tiempo agotado **no** se repite; solo se
reintenta, con espera creciente, si no se pudo conectar (la
petición nunca llegó). Cada compañía atiende hasta ``SOURCE_MAX_CONCURRENCY``
consultas a la vez; las demás esperan su turno.

Respuestas:

- 200 con un objeto JSON que trae datos → ``SourceRecord`` (``raw_format.py``);
- 200 con un objeto sin datos, una lista vacía o 404 → ``None`` («Fuera de
  alcance» en la pantalla);
- cualquier error con ``"error_code": "NO_CELL"`` en el cuerpo → ``None``.
  Así contestó Altán el 27/11/2026 a un número de Telcel, con un **500**
  (consulta de diagnóstico autorizada por Benji): no es una falla, es «no
  tengo ese número». VERIFICAR: si Telcel usa el mismo código (el servidor
  es el mismo; se aplica a las dos);
- 401/403 → ``SourceNotConfiguredError`` (token equivocado);
- tiempo agotado, sin conexión, otro 5xx o algo que no es JSON →
  ``SourceUnavailableError``. El log dice el código HTTP y, si lo trae, el
  ``error_code`` del servicio (solo si es una palabra corta en mayúsculas:
  así nunca se copia el número ni otro dato).

No hace: no limpia los valores (``domain/lookup.py``) ni guarda nada.
"""

import asyncio
import logging
import re
from collections.abc import Mapping
from dataclasses import dataclass

import httpx2
from tenacity import AsyncRetrying, retry_if_exception_type, stop_after_attempt, wait_exponential

from app.adapters.sources.raw_format import has_data, to_record
from app.domain.lookup import (
    LookupSource,
    SourceNotConfiguredError,
    SourceRecord,
    SourceUnavailableError,
)

logger = logging.getLogger(__name__)

# Espera entre reintentos de conexión: 1 s, 2 s, 4 s… con tope de 8 s, igual
# que el cliente HTTP del monitor.
_RETRY_WAIT_MIN_SECONDS = 1.0
_RETRY_WAIT_MAX_SECONDS = 8.0
# Conectar es rápido en la red interna: si en 10 s no hay conexión, el
# servidor no está (la espera larga es solo para la respuesta).
_CONNECT_TIMEOUT_SECONDS = 10.0
_NOT_FOUND = 404
_AUTH_STATUSES = frozenset({401, 403})
_OK = 200
# Códigos del servicio que quieren decir «no tengo ese número» aunque lleguen
# como error (medido el 27/11/2026 con Altán).
_NOT_FOUND_CODES = frozenset({"NO_CELL"})
# Un código del servicio se escribe en el log solo si tiene esta forma.
_SAFE_CODE = re.compile(r"[A-Z][A-Z0-9_]{0,39}")

_TIMEOUT = (
    "La compañía no respondió dentro del tiempo máximo de espera. Intenta de nuevo más tarde."
)
_NO_CONNECTION = (
    "No fue posible comunicarse con el servicio de la compañía. "
    "Revisa la conexión con la red interna."
)
_SERVER_ERROR = "El servicio de la compañía respondió con un error. Intenta de nuevo más tarde."
_BAD_FORMAT = "El servicio de la compañía respondió en un formato que no se reconoce."
_REJECTED = "El servicio de la compañía rechazó el acceso. Revisa el token en la configuración."


@dataclass(frozen=True, slots=True)
class SourceEndpoint:
    """Cómo se consulta una compañía.

    Attributes:
        url: La ruta, sin parámetros.
        params: Los parámetros fijos (token y, en Altán, el número a marcar).
        query_param: El parámetro que lleva el número consultado.
    """

    url: str
    params: Mapping[str, str]
    query_param: str

    def __repr__(self) -> str:
        # Los parámetros llevan el token: no se muestran ni por accidente.
        return f"SourceEndpoint(query_param={self.query_param!r})"


def telcel_endpoint(url: str, token: str) -> SourceEndpoint:
    """La consulta de Telcel: ``?token=…&number=<número>``."""
    return SourceEndpoint(url=url, params={"token": token}, query_param="number")


def altan_endpoint(url: str, token: str, dial_number: str) -> SourceEndpoint:
    """La consulta de Altán: ``?token=…&numero_a_marcar=…&numero_objetivo=<número>``."""
    return SourceEndpoint(
        url=url,
        params={"token": token, "numero_a_marcar": dial_number},
        query_param="numero_objetivo",
    )


class _ConnectFailedError(Exception):
    """No se pudo conectar: la petición no llegó y se puede repetir."""


class HttpLookupSource:
    """``LookupSourcePort`` sobre el servicio interno.

    Args:
        client: Cliente de httpx2 compartido (se cierra al apagar la API).
        endpoints: Cómo se consulta cada compañía.
        timeout_seconds: Espera máxima por la respuesta.
        max_retries: Reintentos si no se pudo conectar.
        max_concurrency: Consultas simultáneas por compañía.
    """

    def __init__(
        self,
        client: httpx2.AsyncClient,
        endpoints: Mapping[LookupSource, SourceEndpoint],
        *,
        timeout_seconds: float,
        max_retries: int,
        max_concurrency: int,
    ) -> None:
        self._client = client
        self._endpoints = endpoints
        self._timeout = httpx2.Timeout(timeout_seconds, connect=_CONNECT_TIMEOUT_SECONDS)
        self._max_attempts = max_retries + 1
        self._slots = {source: asyncio.Semaphore(max_concurrency) for source in endpoints}

    async def _get(self, endpoint: SourceEndpoint, query: str) -> httpx2.Response:
        try:
            return await self._client.get(
                endpoint.url,
                params={**endpoint.params, endpoint.query_param: query},
                timeout=self._timeout,
            )
        except httpx2.ConnectError as error:
            raise _ConnectFailedError from error

    async def fetch(self, source: LookupSource, query: str) -> SourceRecord | None:
        """Ver ``LookupSourcePort.fetch``.

        Raises:
            SourceNotConfiguredError: Si la compañía no está configurada o
                rechaza el token.
            SourceUnavailableError: Si no responde a tiempo, no se puede
                conectar, responde 5xx o algo que no es JSON.
        """
        endpoint = self._endpoints.get(source)
        if endpoint is None:
            raise SourceNotConfiguredError(_REJECTED, source=source)
        async with self._slots[source]:
            response = await self._request(source, endpoint, query)
        return self._read(source, response)

    async def _request(
        self, source: LookupSource, endpoint: SourceEndpoint, query: str
    ) -> httpx2.Response:
        # Los errores se traducen «from None»: la excepción de httpx2 lleva la
        # URL con el token y el número, y no debe quedar en ningún traceback.
        try:
            async for attempt in AsyncRetrying(
                retry=retry_if_exception_type(_ConnectFailedError),
                stop=stop_after_attempt(self._max_attempts),
                wait=wait_exponential(min=_RETRY_WAIT_MIN_SECONDS, max=_RETRY_WAIT_MAX_SECONDS),
                reraise=True,
            ):
                with attempt:
                    return await self._get(endpoint, query)
        except _ConnectFailedError:
            raise SourceUnavailableError(_NO_CONNECTION, source=source) from None
        except httpx2.TimeoutException:
            raise SourceUnavailableError(_TIMEOUT, source=source) from None
        except httpx2.HTTPError:
            raise SourceUnavailableError(_NO_CONNECTION, source=source) from None
        # AsyncRetrying siempre devuelve o lanza; esto solo calma a mypy.
        raise SourceUnavailableError(_NO_CONNECTION, source=source)

    @staticmethod
    def _read(source: LookupSource, response: httpx2.Response) -> SourceRecord | None:
        status = response.status_code
        if status == _NOT_FOUND:
            return None
        if status in _AUTH_STATUSES:
            raise SourceNotConfiguredError(_REJECTED, source=source)
        if status != _OK:
            code = _error_code(response)
            if code in _NOT_FOUND_CODES:
                return None
            extra: dict[str, object] = {"source": source.value, "status": status}
            if code is not None:
                extra["error_code"] = code
            logger.warning("La fuente respondió con error", extra=extra)
            raise SourceUnavailableError(_SERVER_ERROR, source=source)
        try:
            body = response.json()
        except ValueError:
            raise SourceUnavailableError(_BAD_FORMAT, source=source) from None
        # VERIFICAR: si puede devolver varios resultados; por ahora se toma
        # el primero de una lista.
        if isinstance(body, list):
            body = body[0] if body else {}
        if not isinstance(body, dict):
            raise SourceUnavailableError(_BAD_FORMAT, source=source)
        return to_record(body) if has_data(body) else None


def _error_code(response: httpx2.Response) -> str | None:
    """El ``error_code`` que manda el servicio con un error, si es seguro leerlo.

    Args:
        response: La respuesta con un código HTTP de error.

    Returns:
        El código («NO_CELL», por ejemplo) si el cuerpo es un objeto JSON y el
        código es una palabra corta en mayúsculas; si no, ``None``.
    """
    try:
        body = response.json()
    except ValueError:
        return None
    code = body.get("error_code") if isinstance(body, dict) else None
    return code if isinstance(code, str) and _SAFE_CODE.fullmatch(code) else None
