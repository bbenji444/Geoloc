"""Puertos de las búsquedas automáticas (F6, ADR-0002).

- ``AutomaticLookupStorePort``: las búsquedas de la persona de la petición
  (crear, cambiar, borrar, listar y ver sus corridas). La persona sale del
  contexto de la petición (``access_scope``), no de un parámetro.
- ``AutomaticRunsPort``: lo que usa el reloj, como el sistema: qué búsquedas
  están prendidas, reservar una corrida (el candado), terminarla, de quién
  es y la bandeja de avisos por correo.
- ``DbScopePort``: a nombre de quién va cada consulta a la base (el reloj no
  viene de una petición: pone el sistema o al dueño de la búsqueda).

No hace: no decide reglas (``domain/automatic_lookups.py``) ni consulta a las
compañías (``RunLookup``).
"""

from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import date, datetime
from typing import Protocol

from app.application.audit import AuditEntry
from app.domain.access import AuthUser
from app.domain.automatic_lookups import AutomaticLookupDraft, RunStatus, ScheduledLookup
from app.domain.automatic_notices import NoticeContent


@dataclass(frozen=True, slots=True)
class RunRecord:
    """Una corrida de una búsqueda automática.

    Attributes:
        run_id: Su id en ``automatic_lookup_runs``.
        slot: La hora programada (Ciudad de México).
        status: Cómo terminó (``running`` mientras consulta).
        lookup_id: La consulta que hizo, si hizo una.
    """

    run_id: int
    slot: datetime
    status: RunStatus
    lookup_id: int | None


@dataclass(frozen=True, slots=True)
class StoredAutomaticLookup:
    """Una búsqueda automática guardada.

    Attributes:
        lookup_id: Su id en ``automatic_lookups``.
        draft: Lo que pidió la persona.
        active_since: Desde cuándo vale su horario.
        last_run: Su corrida más reciente, si ya corrió.
    """

    lookup_id: int
    draft: AutomaticLookupDraft
    active_since: datetime
    last_run: RunRecord | None


@dataclass(frozen=True, slots=True)
class QueuedNotice:
    """Un aviso de la bandeja listo para mandarse.

    Attributes:
        notice_id: Su id en ``automatic_notices``.
        destination: El correo de la persona.
        content: Asunto y cuerpo.
        attempts: Intentos ya hechos.
    """

    notice_id: int
    destination: str
    content: NoticeContent
    attempts: int


class AutomaticLookupStorePort(Protocol):
    """Las búsquedas automáticas de quien pide."""

    async def mine(self) -> list[StoredAutomaticLookup]:
        """Todas las suyas sin borrar, de la más nueva a la más vieja."""
        ...

    async def create(self, draft: AutomaticLookupDraft, audit: AuditEntry) -> int:
        """Guarda una nueva y su registro de auditoría.

        Returns:
            Su id.
        """
        ...

    async def update(
        self,
        lookup_id: int,
        draft: AutomaticLookupDraft,
        audit: AuditEntry,
        *,
        restart: bool,
    ) -> bool:
        """Cambia una propia sin borrar.

        Args:
            lookup_id: Cuál.
            draft: Cómo queda.
            audit: Su registro de auditoría.
            restart: Si su horario vuelve a valer desde ahora
                (``active_since``): al cambiar horas o volver a prenderla.

        Returns:
            ``False`` si no existe o no es suya.
        """
        ...

    async def delete(self, lookup_id: int, audit: AuditEntry) -> bool:
        """La marca como borrada (``deleted_at``); sus corridas se quedan.

        Returns:
            ``False`` si no existe o no es suya.
        """
        ...

    async def runs(self, lookup_id: int, limit: int) -> list[RunRecord] | None:
        """Sus corridas, de la más nueva a la más vieja.

        Returns:
            Las corridas, o ``None`` si la búsqueda no existe o no es suya.
        """
        ...


class AutomaticRunsPort(Protocol):
    """Lo que usa el reloj (corre como el sistema)."""

    async def active(self, today: date) -> list[ScheduledLookup]:
        """Las prendidas, sin borrar y cuya fecha de fin no ha pasado."""
        ...

    async def claim(
        self, scheduled: ScheduledLookup, slot: datetime, status: RunStatus
    ) -> int | None:
        """Reserva la corrida de esa hora (llave única ``run_key``).

        Args:
            scheduled: La búsqueda.
            slot: La hora programada.
            status: ``running`` si se va a consultar; ``missed`` si llegó tarde.

        Returns:
            El id de la corrida, o ``None`` si ya estaba reservada.
        """
        ...

    async def finish(
        self, run_id: int, status: RunStatus, lookup_id: int | None, error: str | None
    ) -> None:
        """Anota cómo terminó una corrida."""
        ...

    async def abandon_running(self) -> int:
        """Pasa a ``cancelled`` las corridas que quedaron en ``running``.

        Pasa si la API se apagó a la mitad de una consulta.

        Returns:
            Cuántas.
        """
        ...

    async def owner(self, user_id: int) -> tuple[AuthUser, str | None] | None:
        """La persona dueña y su correo, si sigue activa y sin borrar."""
        ...

    async def case_of(self, automatic_lookup_id: int) -> int | None:
        """La carpeta de la que es seguimiento esta búsqueda, si es de una.

        Solo cuenta una carpeta sin borrar; si hubiera varias, la más nueva.
        """
        ...

    async def enqueue_notice(
        self, run_id: int, user_id: int, destination: str, content: NoticeContent
    ) -> None:
        """Deja un aviso en la bandeja (uno por corrida)."""
        ...

    async def due_notices(self, now: datetime, limit: int) -> list[QueuedNotice]:
        """Reserva los avisos pendientes cuyo intento ya llegó (``sending``)."""
        ...

    async def notice_sent(self, notice_id: int, provider_ref: str) -> None:
        """Marca un aviso como mandado."""
        ...

    async def notice_failed(
        self, notice_id: int, error: str, next_attempt_at: datetime | None
    ) -> None:
        """Anota un intento fallido.

        Vuelve a ``pending`` con su siguiente intento, o queda ``failed`` si
        ya no hay más (``next_attempt_at`` es ``None``).
        """
        ...


class DbScopePort(Protocol):
    """A nombre de quién van las consultas a la base dentro de un bloque."""

    def system(self) -> AbstractContextManager[None]:
        """Como el sistema (ve todo)."""
        ...

    def user(self, user: AuthUser) -> AbstractContextManager[None]:
        """A nombre de la persona (sus filas y su bitácora)."""
        ...
