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
   persona tiene correo, se deja el aviso en la bandeja (sin ubicación);
5. si la corrida consultó y la búsqueda tiene correos para el reporte, se
   les manda el reporte en PDF y HTML (``SendAutomaticReports``). Una falla ahí no
   toca la corrida, que ya quedó anotada.

Al reservar, omitir y terminar cada corrida deja un aviso de cambio con el id
de la búsqueda (ADR-0007): «Automáticas» y «Casos» cambian su última y su
próxima corrida sin recargar. La consulta deja además el suyo (``RunLookup``).

Al arrancar (``recover``), las corridas que quedaron a la mitad pasan a
``cancelled``.

El log lleva ids y estados; **nunca el número** (CLAUDE.md §6.1 y §8).

``ClockLoop`` es el ciclo que vive en la API (lo arranca ``app/main.py``):
espera al siguiente minuto, corre ``tick`` y vacía la bandeja de avisos.

No hace: no manda correos (``SendAutomaticNotices``).
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import datetime

from app.application.ports.automatic_lookups import AutomaticRunsPort, DbScopePort
from app.application.ports.changes import ChangePublisherPort
from app.application.use_cases.automatic_notices import SendAutomaticNotices
from app.application.use_cases.automatic_reports import FinishedRun, SendAutomaticReports
from app.application.use_cases.changes import NO_CHANGES
from app.application.use_cases.lookup import LookupRequest, RunLookup
from app.domain.automatic_lookups import RunStatus, ScheduledLookup
from app.domain.automatic_notices import notice_content
from app.domain.changes import Change, ChangeKind
from app.domain.errors import DomainError
from app.domain.lookup import SourceError

logger = logging.getLogger(__name__)

# El reloj revisa al empezar cada minuto, un poco después para no caer
# justo en el borde (el monitor hace lo mismo).
SECONDS_PER_MINUTE = 60
TICK_OFFSET_SECONDS = 1.0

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
        send_notices: Si se dejan avisos en la bandeja (``MAIL_ENABLED``): con
            el correo apagado no se juntan avisos viejos que saldrían de golpe
            al prenderlo.
        reports: Quien manda el reporte (PDF y HTML) a los correos de cada búsqueda,
            o ``None`` con el correo apagado.
        changes: Dónde se deja el aviso de cada corrida (ADR-0007).
    """

    def __init__(  # noqa: PLR0913 — cada dependencia es un puerto o un ajuste distinto.
        self,
        runs: AutomaticRunsPort,
        lookup: RunLookup,
        scope: DbScopePort,
        now: Callable[[], datetime],
        link: str | None = None,
        *,
        send_notices: bool = True,
        reports: SendAutomaticReports | None = None,
        changes: ChangePublisherPort = NO_CHANGES,
    ) -> None:
        self._runs = runs
        self._lookup = lookup
        self._scope = scope
        self._now = now
        self._link = link
        self._send_notices = send_notices
        self._reports = reports
        self._changes = changes

    async def _changed(self, scheduled: ScheduledLookup) -> None:
        await self._changes.publish(
            Change(ChangeKind.AUTOMATIC, scheduled.lookup_id, scheduled.user_id)
        )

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
                        await self._changed(scheduled)
                due = scheduled.due_slot(now)
                if due is None:
                    continue
                run_id = await self._runs.claim(scheduled, due, RunStatus.RUNNING)
                if run_id is not None:
                    # «En curso» en la tarjeta mientras consulta.
                    await self._changed(scheduled)
                    tasks.append(asyncio.create_task(self._run(scheduled, due, run_id)))
        return tasks

    async def _run(self, scheduled: ScheduledLookup, slot: datetime, run_id: int) -> None:
        with self._scope.system():
            owner = await self._runs.owner(scheduled.user_id)
        if owner is None:
            with self._scope.system():
                await self._runs.finish(run_id, RunStatus.FAILED, None, _GONE)
            await self._changed(scheduled)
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
            await self._changed(scheduled)
            raise
        except Exception:
            logger.exception(
                "La corrida automática falló",
                extra={"automatic_lookup_id": scheduled.lookup_id, "run_id": run_id},
            )
            status, error = RunStatus.FAILED, _UNEXPECTED
        with self._scope.system():
            await self._runs.finish(run_id, status, lookup_id, error)
            if self._send_notices and scheduled.notify_email and email:
                content = notice_content(
                    query=scheduled.query,
                    status=status,
                    slot=slot,
                    note=scheduled.note,
                    link=self._link,
                )
                await self._runs.enqueue_notice(run_id, scheduled.user_id, email, content)
        await self._changed(scheduled)
        logger.info(
            "Corrida automática terminada",
            extra={
                "automatic_lookup_id": scheduled.lookup_id,
                "run_id": run_id,
                "status": status.value,
            },
        )
        if self._reports is not None and lookup_id is not None and scheduled.report_emails:
            run = FinishedRun(scheduled, user, run_id, slot, status, lookup_id)
            await _send_report(self._reports, run)


async def _send_report(reports: SendAutomaticReports, run: FinishedRun) -> None:
    # La corrida ya quedó anotada: pase lo que pase con el reporte o el correo,
    # no se toca ni se vuelve a correr. Solo el tipo del error: su texto
    # podría traer una dirección.
    try:
        await reports.send(run)
    except Exception as error:
        logger.warning(
            "Falló el reporte por correo de una corrida automática",
            extra={
                "automatic_lookup_id": run.scheduled.lookup_id,
                "run_id": run.run_id,
                "error": type(error).__name__,
            },
        )


class ClockLoop:
    """El ciclo de cada minuto dentro de la API.

    Args:
        clock: Las corridas.
        notices: La bandeja de avisos, o ``None`` con el correo apagado.
        wall: Segundos de reloj de pared (``time.time``).
        sleep: Cómo esperar (``asyncio.sleep``; las pruebas lo cambian).
    """

    def __init__(
        self,
        clock: RunAutomaticLookups,
        notices: SendAutomaticNotices | None,
        wall: Callable[[], float],
        sleep: Callable[[float], Awaitable[None]],
    ) -> None:
        self._clock = clock
        self._notices = notices
        self._wall = wall
        self._sleep = sleep
        self._running: set[asyncio.Task[None]] = set()

    async def run(self) -> None:
        """Corre hasta que lo cancelen; al cancelarlo, cancela las corridas en curso."""
        recovered = await self._clock.recover()
        if recovered:
            logger.warning("Corridas automáticas canceladas al arrancar", extra={"runs": recovered})
        try:
            while True:
                to_next_minute = SECONDS_PER_MINUTE - self._wall() % SECONDS_PER_MINUTE
                await self._sleep(to_next_minute + TICK_OFFSET_SECONDS)
                await self.step()
        finally:
            # Copia: cada tarea se quita sola del conjunto al terminar.
            running = list(self._running)
            for task in running:
                task.cancel()
            await asyncio.gather(*running, return_exceptions=True)

    async def step(self) -> None:
        """Una vuelta: lanza lo que toca y manda los avisos; un error no detiene el ciclo."""
        try:
            for task in await self._clock.tick():
                self._running.add(task)
                task.add_done_callback(self._running.discard)
            if self._notices is not None:
                await self._notices.send_due()
        except Exception:
            logger.exception("Falló una vuelta del reloj de búsquedas automáticas")
