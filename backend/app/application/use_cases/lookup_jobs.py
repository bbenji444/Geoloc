"""Consultas en segundo plano: pedir, preguntar cómo va y cancelar.

Una consulta real tarda hasta unos 4 minutos (Benji, 26/11/2026). Si la
pantalla esperara con la conexión abierta, el navegador se quedaría sin
conexiones con una lista de números (solo abre unas 6 por servidor), el
gateway de Oráculo cortaría a los 300 s y cancelar no detendría nada. Por
eso es como un turno:

1. ``start`` limpia el número y revisa el freno (si algo falla, se avisa al
   momento), lanza la consulta en una tarea de asyncio y devuelve su turno;
2. ``status`` dice cómo va cada turno (la pantalla pregunta cada 2 s);
3. ``cancel`` cancela la tarea: las preguntas en curso quedan en la
   bitácora como ``cancelled``.

Cada turno es solo de quien lo pidió: otra persona no lo ve ni lo cancela.
Los turnos terminados se olvidan a los ``keep_seconds``; viven **solo en
memoria** del proceso de la API (llevan datos sensibles y la bitácora ya
guarda todo). Si la API se reinicia, los turnos en curso se pierden.
VERIFICAR antes de producción: la API corre con un solo proceso de uvicorn;
con varios, cada uno tendría sus propios turnos.

El log nunca lleva el número (CLAUDE.md §6.1).

No hace: no consulta a las compañías (``RunLookup``) ni conoce HTTP.
"""

import asyncio
import logging
import secrets
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from enum import StrEnum

from app.application.use_cases.lookup import LookupOutcome, LookupRequest, RunLookup
from app.domain.access import AuthUser
from app.domain.errors import NotFoundError
from app.domain.lookup import (
    LookupSource,
    SourceError,
    SourceUnavailableError,
    TooManyLookupsError,
)

logger = logging.getLogger(__name__)

# Los turnos terminados se recuerdan media hora: de sobra para que la
# pantalla lea el resultado, y poco tiempo con datos sensibles en memoria.
DEFAULT_KEEP_SECONDS = 1800.0
# Consultas en curso por persona a la vez. Una lista normal no llega a 50;
# más que eso es un error (una lista pegada dos veces) o un abuso.
DEFAULT_MAX_RUNNING_PER_USER = 50
_MS_PER_SECOND = 1000
_TOO_MANY_RUNNING = "Tienes demasiadas consultas en curso; espera a que terminen algunas."
_NOT_FOUND = "Esa consulta ya no existe o no es tuya."
_UNEXPECTED = "La consulta falló por un error inesperado. Intenta de nuevo."


class JobState(StrEnum):
    """En qué va un turno."""

    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"
    CANCELLED = "cancelled"


@dataclass(slots=True)
class LookupJob:
    """Un turno de consulta.

    Attributes:
        job_id: El turno (al azar, no se puede adivinar).
        user: Quién lo pidió.
        source: La compañía pedida, o ``None`` en modo automático.
        query: El número limpio.
        started_at: Cuándo empezó (reloj del proceso).
        state: En qué va.
        outcome: El resultado, cuando ``state`` es ``done``.
        error: El error de la compañía, cuando ``state`` es ``failed``.
        finished_at: Cuándo terminó, si ya terminó.
    """

    job_id: str
    user: AuthUser
    source: LookupSource | None
    query: str
    started_at: float
    state: JobState = JobState.RUNNING
    outcome: LookupOutcome | None = None
    error: SourceError | None = None
    finished_at: float | None = None
    task: asyncio.Task[None] | None = field(default=None, repr=False)

    def elapsed_ms(self, now: float) -> int:
        """Cuánto lleva (o cuánto tardó, si ya terminó), en milisegundos."""
        end = self.finished_at if self.finished_at is not None else now
        return max(0, round((end - self.started_at) * _MS_PER_SECOND))


class LookupJobs:
    """Los turnos de consulta del proceso.

    Args:
        run_lookup: Quien hace cada consulta.
        clock: Reloj en segundos (``time.monotonic``).
        keep_seconds: Cuánto se recuerda un turno terminado.
        max_running_per_user: Consultas en curso por persona a la vez.
        new_id: De dónde sale cada turno (las pruebas pasan uno fijo).
    """

    def __init__(
        self,
        run_lookup: RunLookup,
        *,
        clock: Callable[[], float],
        keep_seconds: float = DEFAULT_KEEP_SECONDS,
        max_running_per_user: int = DEFAULT_MAX_RUNNING_PER_USER,
        new_id: Callable[[], str] = lambda: secrets.token_hex(16),
    ) -> None:
        self._run = run_lookup
        self._clock = clock
        self._keep_seconds = keep_seconds
        self._max_running = max_running_per_user
        self._new_id = new_id
        self._jobs: dict[str, LookupJob] = {}

    def now(self) -> float:
        """La hora del reloj del proceso (para ``LookupJob.elapsed_ms``)."""
        return self._clock()

    async def start(self, user: AuthUser, request: LookupRequest) -> LookupJob:
        """Lanza una consulta y devuelve su turno sin esperarla.

        Raises:
            InvalidRequestError: Si el número no sirve.
            InsufficientCreditsError: Si no le alcanzan los créditos.
            TooManyLookupsError: Si la persona pasó el tope por minuto o
                tiene demasiadas consultas en curso.
        """
        self._forget_old()
        running = [
            job.source
            for job in self._jobs.values()
            if job.user.username == user.username and job.state is JobState.RUNNING
        ]
        if len(running) >= self._max_running:
            raise TooManyLookupsError(_TOO_MANY_RUNNING)
        # Las que siguen en curso aún no se cobran: los créditos tienen que
        # alcanzar para ellas y para esta, cada una con el precio de su
        # compañía (una lista de 30 con 10 créditos no lanza las 30).
        query = await self._run.prepare(user, request, running)
        job = LookupJob(self._new_id(), user, request.source, query, self._clock())
        self._jobs[job.job_id] = job
        job.task = asyncio.create_task(self._work(job, request))
        return job

    def status(self, user: AuthUser, job_ids: Iterable[str]) -> list[LookupJob]:
        """Los turnos pedidos que son de la persona (los demás se omiten)."""
        self._forget_old()
        found = (self._jobs.get(job_id) for job_id in job_ids)
        return [job for job in found if job is not None and job.user.username == user.username]

    def cancel(self, user: AuthUser, job_id: str) -> LookupJob:
        """Cancela un turno en curso (si ya terminó, lo deja como está).

        Raises:
            NotFoundError: Si el turno no existe o es de otra persona.
        """
        job = self._jobs.get(job_id)
        if job is None or job.user.username != user.username:
            raise NotFoundError(_NOT_FOUND)
        if job.state is JobState.RUNNING:
            job.state = JobState.CANCELLED
            job.finished_at = self._clock()
            if job.task is not None:
                job.task.cancel()
        return job

    async def shutdown(self) -> None:
        """Cancela todo lo que siga en curso (al apagar la API)."""
        tasks = [job.task for job in self._jobs.values() if job.task and not job.task.done()]
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    async def _work(self, job: LookupJob, request: LookupRequest) -> None:
        try:
            outcome = await self._run.execute(job.user, request, job.query)
        except SourceError as error:
            self._finish(job, JobState.FAILED, error=error)
        except asyncio.CancelledError:
            self._finish(job, JobState.CANCELLED)
            raise
        except Exception as error:
            # Solo el tipo: el mensaje podría llevar datos de la consulta.
            logger.error("Error inesperado en una consulta", extra={"error": type(error).__name__})
            fallback = SourceUnavailableError(_UNEXPECTED, source=request.source or LookupSource.A)
            self._finish(job, JobState.FAILED, error=fallback)
        else:
            self._finish(job, JobState.DONE, outcome=outcome)

    def _finish(
        self,
        job: LookupJob,
        state: JobState,
        *,
        outcome: LookupOutcome | None = None,
        error: SourceError | None = None,
    ) -> None:
        if job.finished_at is None:
            job.finished_at = self._clock()
        if job.state is JobState.CANCELLED:
            # Ya la canceló la persona: se queda cancelada.
            return
        job.state, job.outcome, job.error = state, outcome, error

    def _forget_old(self) -> None:
        limit = self._clock() - self._keep_seconds
        old = [
            job_id
            for job_id, job in self._jobs.items()
            if job.finished_at is not None and job.finished_at < limit
        ]
        for job_id in old:
            del self._jobs[job_id]
