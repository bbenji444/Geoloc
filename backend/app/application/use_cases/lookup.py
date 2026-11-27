"""Hacer una consulta: freno, fuente, normalización y bitácora.

Es el flujo de «Localizar» (especificación, historias H1 a H4):

1. limpia el identificador (vacío o demasiado largo no se consulta);
2. revisa el freno de la persona (tope de consultas por minuto);
3. pregunta a la fuente y normaliza lo que traiga (sin coordenadas válidas,
   ``lat`` y ``lng`` quedan en ``None``; nunca 0, 0);
4. guarda la consulta en la bitácora, **también si la fuente falló**.

El log solo lleva el id de la bitácora, la fuente, el estado y el tiempo;
**nunca el identificador** (CLAUDE.md §6.1 y §8).

No hace: no conoce HTTP, ni la base, ni el formato crudo de la fuente.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass, replace

from app.application.ports.lookup_source import (
    LookupLimiterPort,
    LookupLogPort,
    LookupSourcePort,
)
from app.domain.access import AuthUser
from app.domain.lookup import (
    Location,
    LookupEntry,
    LookupSource,
    LookupStatus,
    SourceError,
    TooManyLookupsError,
    normalize,
    normalized_query,
    status_of,
)

logger = logging.getLogger(__name__)

_MS_PER_SECOND = 1000
_TOO_MANY = "Hiciste muchas consultas seguidas; espera un minuto."


@dataclass(frozen=True, slots=True)
class LookupRequest:
    """Lo que pide la pantalla.

    Attributes:
        source: Fuente a consultar.
        query: El identificador tal como lo escribió el analista.
        via_gateway: Si se entró por Oráculo (va a la bitácora).
        client_ip: IP de quien pide, si se conoce.
    """

    source: LookupSource
    query: str
    via_gateway: bool = False
    client_ip: str | None = None


@dataclass(frozen=True, slots=True)
class LookupOutcome:
    """Lo que ve la pantalla.

    Attributes:
        lookup_id: Id de la fila en la bitácora.
        status: Cómo terminó.
        query: El identificador limpio.
        source: La fuente consultada.
        location: El resultado, o ``None`` si la fuente no lo conoce.
    """

    lookup_id: int
    status: LookupStatus
    query: str
    source: LookupSource
    location: Location | None


class RunLookup:
    """Hace una consulta y la deja en la bitácora.

    Args:
        source: Las fuentes del servicio interno.
        log: La bitácora de consultas.
        limiter: El freno por persona.
        clock: Reloj en segundos para medir la duración (``time.monotonic``).
    """

    def __init__(
        self,
        source: LookupSourcePort,
        log: LookupLogPort,
        limiter: LookupLimiterPort,
        clock: Callable[[], float],
    ) -> None:
        self._source = source
        self._log = log
        self._limiter = limiter
        self._clock = clock

    async def run(self, user: AuthUser, request: LookupRequest) -> LookupOutcome:
        """Consulta un identificador.

        Args:
            user: Quién consulta.
            request: Fuente, identificador y datos para la bitácora.

        Returns:
            El resultado con su id de bitácora.

        Raises:
            InvalidRequestError: Si el identificador queda vacío o es
                demasiado largo (no se consulta ni se guarda).
            TooManyLookupsError: Si la persona pasó el tope por minuto.
            SourceError: Si la fuente falló (la consulta sí se guarda, como
                ``source_error``).
        """
        query = normalized_query(request.query)
        if not await self._limiter.allow(user.username):
            raise TooManyLookupsError(_TOO_MANY)
        # La fila base de la bitácora; cada salida pone su estado y duración.
        entry = LookupEntry(
            user=user,
            source=request.source,
            query=query,
            status=LookupStatus.SOURCE_ERROR,
            result=None,
            duration_ms=0,
            via_gateway=request.via_gateway,
            client_ip=request.client_ip,
        )
        started = self._clock()
        try:
            record = await self._source.fetch(request.source, query)
        except SourceError as error:
            lookup_id = await self._save(entry, started)
            logger.warning(
                "La fuente no respondió la consulta",
                extra={"lookup_id": lookup_id, "source": request.source.value, "error": error.code},
            )
            raise
        location = normalize(query, request.source, record) if record is not None else None
        status = status_of(location)
        lookup_id = await self._save(replace(entry, status=status, result=location), started)
        logger.info(
            "Consulta terminada",
            extra={"lookup_id": lookup_id, "source": request.source.value, "status": status.value},
        )
        return LookupOutcome(lookup_id, status, query, request.source, location)

    async def _save(self, entry: LookupEntry, started: float) -> int:
        duration_ms = max(0, round((self._clock() - started) * _MS_PER_SECOND))
        return await self._log.record(replace(entry, duration_ms=duration_ms))
