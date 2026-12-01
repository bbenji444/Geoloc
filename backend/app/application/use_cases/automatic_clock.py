"""El reloj de las búsquedas automáticas: qué toca correr y correrlo (F6).

Cada minuto (``tick``), como el sistema:

1. lee las búsquedas prendidas;
2. la hora que ya pasó hace más de 10 minutos sin correr queda «omitida»
   (``missed``) y no se repite (Benji, 01/12/2026);
3. la que toca ahora se **reserva** (``run_key`` única: si la API se
   reinicia o hay dos procesos, no corre dos veces) y se consulta en su
   propia tarea, **a nombre de quien la creó** (``RunLookup``: su freno, su
   bitácora, con ``automatic_lookup_id``);
4. al terminar se anota cómo salió y, si la búsqueda avisa por correo y la
   persona tiene correo, se deja el aviso en la bandeja (sin ubicación).

Al arrancar (``recover``), las corridas que quedaron a la mitad pasan a
``cancelled``.

El log lleva ids y estados; **nunca el número** (CLAUDE.md §6.1 y §8).

No hace: no manda correos (``automatic_notices.py`` de casos de uso) ni
decide cada cuándo se llama (``app/main.py``).
"""

import asyncio
import logging
from collections.abc import Callable
from datetime import datetime

from app.application.ports.automatic_lookups import AutomaticRunsPort, DbScopePort
from app.application.use_cases.lookup import LookupRequest, RunLookup
from app.domain.automatic_lookups import RunStatus, ScheduledLookup
from app.domain.automatic_notices import notice_content
from app.domain.errors import DomainError
from app.domain.lookup import SourceError

logger = logging.getLogger(__name__)

_GONE = "La persona ya no está activa."
_UNEXPECTED = "Falla inesperada al consultar."


class RunAutomaticLookups:
    """Corre las búsquedas automáticas que tocan.

    Args:
        runs: Lo guardado (como el sistema).
        lookup: La consulta de siempre.
        scope: A nombre de quién va cada consulta a la base.
        now: Este momento en la Ciudad de México.
        link: Dirección del localizador para el correo, si se conoce.
    """

    def __init__(
        self,
        runs: AutomaticRunsPort,
        lookup: RunLookup,
        scope: DbScopePort,
        now: Callable[[], datetime],
        link: str | None = None,
    ) -> None:
        self._runs = runs
        self._lookup = lookup
        self._scope = scope
        self._now = now
        self._link = link

    async def recover(self) -> int:
        """Pasa a ``cancelled`` las corridas que quedaron a la mitad.

        Returns:
            Cuántas.
        """
        with self._scope.system():
            return await self._runs.abandon_running()

    async def tick(self) -> list[asyncio.Task[None]]:
        """Revisa qué toca y lanza cada corrida en su propia tarea.

        Returns:
            Las tareas lanzadas (quien llama las espera o las cancela).
        """
        now = self._now()
        tasks: list[asyncio.Task[None]] = []
        with self._scope.system():
            for scheduled in await self._runs.active(now.date()):
                missed = scheduled.missed_slot(now)
                if missed is not None:
                    run_id = await self._runs.claim(scheduled, missed, RunStatus.MISSED)
                    if run_id is not None:
                        logger.warning(
                            "Corrida automática omitida",
                            extra={"automatic_lookup_id": scheduled.lookup_id, "run_id": run_id},
                        )
                due = scheduled.due_slot(now)
                if due is None:
                    continue
                run_id = await self._runs.claim(scheduled, due, RunStatus.RUNNING)
                if run_id is not None:
                    tasks.append(asyncio.create_task(self._run(scheduled, due, run_id)))
        return tasks

    async def _run(self, scheduled: ScheduledLookup, slot: datetime, run_id: int) -> None:
        with self._scope.system():
            owner = await self._runs.owner(scheduled.user_id)
        if owner is None:
            with self._scope.system():
                await self._runs.finish(run_id, RunStatus.FAILED, None, _GONE)
            return
        user, email = owner
        lookup_id: int | None = None
        error: str | None = None
        request = LookupRequest(
            source=scheduled.source,
            query=scheduled.query,
            automatic_lookup_id=scheduled.lookup_id,
        )
        try:
            with self._scope.user(user):
                outcome = await self._lookup.run(user, request)
            status = RunStatus.of(outcome.status)
            lookup_id = outcome.lookup_id
        except SourceError as failure:
            status, error = RunStatus.SOURCE_ERROR, failure.message
        except DomainError as failure:
            # Por ejemplo, el freno por minuto de la persona.
            status, error = RunStatus.FAILED, failure.message
        except asyncio.CancelledError:
            with self._scope.system():
                await self._runs.finish(run_id, RunStatus.CANCELLED, None, None)
            raise
        except Exception:
            logger.exception(
                "La corrida automática falló",
                extra={"automatic_lookup_id": scheduled.lookup_id, "run_id": run_id},
            )
            status, error = RunStatus.FAILED, _UNEXPECTED
        with self._scope.system():
            await self._runs.finish(run_id, status, lookup_id, error)
            if scheduled.notify_email and email:
                content = notice_content(
                    query=scheduled.query,
                    status=status,
                    slot=slot,
                    note=scheduled.note,
                    link=self._link,
                )
                await self._runs.enqueue_notice(run_id, scheduled.user_id, email, content)
        logger.info(
            "Corrida automática terminada",
            extra={
                "automatic_lookup_id": scheduled.lookup_id,
                "run_id": run_id,
                "status": status.value,
            },
        )
