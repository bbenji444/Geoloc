"""Hacer una consulta: freno, fuente(s), normalización y bitácora.

Es el flujo de «Localizar» (especificación, historias H1 a H4):

1. limpia el número (vacío o demasiado largo no se consulta);
2. revisa que le alcancen los créditos (ADR-0010; los superusuarios no
   gastan) y el freno de la persona (tope de consultas por minuto);
3. pregunta a la compañía elegida o, en **modo automático**, a Telcel y
   Altán a la vez: la primera que traiga datos gana y la otra se deja de
   esperar (Benji, 27/11/2026: muchas veces no se sabe la compañía);
4. normaliza lo que traiga (sin coordenadas válidas, ``lat`` y ``lng``
   quedan en ``None``; nunca 0, 0);
5. guarda en la bitácora **cada pregunta a cada compañía**, también si falló
   o se canceló (``cancelled``), y deja un aviso de cambio con su id para que
   las pantallas abiertas se actualicen solas (ADR-0007);
6. si la compañía respondió (con o sin ubicación, o «no está»), cobra a la
   persona **lo que cueste esa compañía** (ADR-0011; los superusuarios ponen
   los precios). Un error de la compañía o una cancelación no cobran.

Los pasos 1 y 2 (``prepare``) van aparte del resto (``execute``) para que
una consulta en segundo plano (``lookup_jobs.py``) avise de inmediato si el
número no sirve o la persona pasó el tope.

El log solo lleva el id de la bitácora, la fuente, el estado y el tiempo;
**nunca el número** (CLAUDE.md §6.1 y §8).

No hace: no conoce HTTP, ni la base, ni el formato crudo de la fuente.
"""

import asyncio
import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace

from app.application.ports.changes import ChangePublisherPort
from app.application.ports.credits import CreditGatePort
from app.application.ports.lookup_source import (
    LookupLimiterPort,
    LookupLogPort,
    LookupSourcePort,
)
from app.application.use_cases.changes import NO_CHANGES
from app.application.use_cases.credits import NO_CREDITS
from app.domain.access import AuthUser
from app.domain.changes import Change, ChangeKind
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
        source: Compañía a consultar, o ``None`` para el modo automático.
        query: El número tal como lo escribió el analista.
        via_gateway: Si se entró por Oráculo (va a la bitácora).
        client_ip: IP de quien pide, si se conoce.
        automatic_lookup_id: La búsqueda automática que la pide (F6), o
            ``None`` si la pide una persona desde la pantalla.
    """

    source: LookupSource | None
    query: str
    via_gateway: bool = False
    client_ip: str | None = None
    automatic_lookup_id: int | None = None


@dataclass(frozen=True, slots=True)
class LookupOutcome:
    """Lo que ve la pantalla.

    Attributes:
        lookup_id: Id de la fila en la bitácora.
        status: Cómo terminó.
        query: El número limpio.
        source: La compañía que respondió; ``None`` si en modo automático
            ninguna tenía el número.
        location: El resultado, o ``None`` si nadie lo conoce.
    """

    lookup_id: int
    status: LookupStatus
    query: str
    source: LookupSource | None
    location: Location | None


class RunLookup:
    """Hace una consulta y la deja en la bitácora.

    Args:
        source: Las fuentes del servicio interno.
        log: La bitácora de consultas.
        limiter: El freno por persona.
        clock: Reloj en segundos para medir la duración (``time.monotonic``).
        changes: Dónde se deja el aviso de cada consulta guardada (ADR-0007).
        credit_gate: Los créditos de cada persona (ADR-0010); sin ellos, todo
            alcanza y nada se cobra.
    """

    def __init__(  # noqa: PLR0913 — cada colaborador por nombre, como los demás casos de uso
        self,
        source: LookupSourcePort,
        log: LookupLogPort,
        limiter: LookupLimiterPort,
        clock: Callable[[], float],
        changes: ChangePublisherPort = NO_CHANGES,
        *,
        credit_gate: CreditGatePort = NO_CREDITS,
    ) -> None:
        self._source = source
        self._log = log
        self._limiter = limiter
        self._clock = clock
        self._changes = changes
        self._credits = credit_gate

    async def prepare(
        self,
        user: AuthUser,
        request: LookupRequest,
        running: Sequence[LookupSource | None] = (),
    ) -> str:
        """Limpia el número y revisa créditos y freno, sin consultar a nadie.

        Args:
            user: Quién consulta.
            request: Lo que pide.
            running: Las compañías de sus consultas que siguen en curso (aún
                sin cobrar): los créditos tienen que alcanzar para ellas y
                para esta.

        Returns:
            El número limpio.

        Raises:
            InvalidRequestError: Si el número queda vacío o es demasiado
                largo (no se consulta ni se guarda).
            InsufficientCreditsError: Si no le alcanzan los créditos.
            TooManyLookupsError: Si la persona pasó el tope por minuto.
        """
        query = normalized_query(request.query)
        # Antes del freno: sin créditos no gasta un lugar del minuto.
        await self._credits.check(user, request.source, running)
        if not await self._limiter.allow(user.username):
            raise TooManyLookupsError(_TOO_MANY)
        return query

    async def execute(self, user: AuthUser, request: LookupRequest, query: str) -> LookupOutcome:
        """Consulta un número ya preparado (``prepare``).

        Si la tarea se cancela, las preguntas en curso quedan en la bitácora
        como ``cancelled`` y la cancelación sigue su camino.

        Si la compañía respondió, cobra lo que cueste (una sola vez, también
        en el modo de las dos a la vez).

        Raises:
            SourceError: Si la compañía elegida falló o, en modo automático,
                si ninguna trajo datos y alguna falló (no se cobra).
        """
        if request.source is not None:
            outcome = await self._ask(user, request, query, request.source)
        else:
            outcome = await self._ask_both(user, request, query)
        await self._charge(user, request.source, outcome)
        return outcome

    async def _charge(
        self, user: AuthUser, source: LookupSource | None, outcome: LookupOutcome
    ) -> None:
        try:
            await self._credits.charge(user, source)
        except Exception as error:
            # La consulta ya se hizo y quedó en la bitácora: no se pierde su
            # resultado porque falló el cobro. Solo ids, nunca el número.
            logger.error(
                "No se pudo cobrar el crédito de una consulta",
                extra={"lookup_id": outcome.lookup_id, "error": type(error).__name__},
            )

    async def run(self, user: AuthUser, request: LookupRequest) -> LookupOutcome:
        """``prepare`` y ``execute`` de una vez (ver los dos)."""
        return await self.execute(user, request, await self.prepare(user, request))

    async def _ask_both(self, user: AuthUser, request: LookupRequest, query: str) -> LookupOutcome:
        tasks = [
            asyncio.create_task(self._ask(user, request, query, source)) for source in LookupSource
        ]
        pending = set(tasks)
        not_found: LookupOutcome | None = None
        errors: list[SourceError] = []
        try:
            while pending:
                done, pending = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    try:
                        outcome = task.result()
                    except SourceError as error:
                        errors.append(error)
                        continue
                    if outcome.location is not None:
                        # Gana la que trajo datos; la otra se cancela abajo.
                        return outcome
                    not_found = not_found or outcome
        finally:
            for task in pending:
                task.cancel()
            if pending:
                await asyncio.gather(*pending, return_exceptions=True)
            # La que falló y no se revisó porque la otra ganó primero: se
            # recoge su error para que asyncio no avise «never retrieved».
            for task in tasks:
                if task.done() and not task.cancelled():
                    task.exception()
        if errors:
            # Una no lo tiene y la otra falló: no se puede decir que esté
            # fuera de alcance.
            raise errors[0]
        if not_found is None:  # pragma: no cover — siempre hay dos respuestas
            msg = "El modo automático terminó sin respuestas."
            raise RuntimeError(msg)
        return replace(not_found, source=None)

    async def _ask(
        self, user: AuthUser, request: LookupRequest, query: str, source: LookupSource
    ) -> LookupOutcome:
        # La fila base de la bitácora; cada salida pone su estado y duración.
        entry = LookupEntry(
            user=user,
            source=source,
            query=query,
            status=LookupStatus.SOURCE_ERROR,
            result=None,
            duration_ms=0,
            via_gateway=request.via_gateway,
            client_ip=request.client_ip,
            automatic_lookup_id=request.automatic_lookup_id,
        )
        started = self._clock()
        try:
            record = await self._source.fetch(source, query)
        except SourceError as error:
            lookup_id = await self._save(entry, started)
            logger.warning(
                "La fuente no respondió la consulta",
                extra={"lookup_id": lookup_id, "source": source.value, "error": error.code},
            )
            raise
        except asyncio.CancelledError:
            lookup_id = await self._save(replace(entry, status=LookupStatus.CANCELLED), started)
            logger.info(
                "Consulta cancelada", extra={"lookup_id": lookup_id, "source": source.value}
            )
            raise
        location = normalize(query, source, record) if record is not None else None
        status = status_of(location)
        lookup_id = await self._save(replace(entry, status=status, result=location), started)
        logger.info(
            "Consulta terminada",
            extra={"lookup_id": lookup_id, "source": source.value, "status": status.value},
        )
        return LookupOutcome(lookup_id, status, query, source, location)

    async def _save(self, entry: LookupEntry, started: float) -> int:
        duration_ms = max(0, round((self._clock() - started) * _MS_PER_SECOND))
        lookup_id = await self._log.record(replace(entry, duration_ms=duration_ms))
        # Ya guardada: las pantallas abiertas (historial, carpetas,
        # automáticas) la vuelven a pedir. Solo ids, nunca el número.
        await self._changes.publish(
            Change(
                ChangeKind.LOOKUP,
                lookup_id,
                entry.user.user_id,
                automatic=entry.automatic_lookup_id is not None,
                located=entry.status is LookupStatus.FOUND,
            )
        )
        return lookup_id
