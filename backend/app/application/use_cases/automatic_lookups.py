"""Crear, ver, cambiar, pausar y borrar mis búsquedas automáticas (F6).

Benji, 30/11/2026: «Yo como usuario puedo automatizar mis búsquedas que yo
quiero». Cada persona maneja solo las suyas (también el superusuario: las de
los demás las ve en la base). Las reglas (horario, fecha de fin, tope diario)
son de ``domain/automatic_lookups.py``; aquí se aplican con lo guardado y se
deja cada cambio en la bitácora de auditoría **sin el número completo**
(«55 •••• 5088»).

No hace: no corre las búsquedas (``automatic_clock.py``) ni sabe de HTTP.
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime

from app.application.audit import Actor, AuditEntry
from app.application.ports.automatic_lookups import (
    AutomaticLookupStorePort,
    RunRecord,
    StoredAutomaticLookup,
)
from app.domain.access import AuthUser
from app.domain.automatic_lookups import (
    DAILY_LIMITS,
    AutomaticLookupDraft,
    check_daily_limit,
    daily_runs,
    masked_phone,
    remaining_runs,
)
from app.domain.errors import NotFoundError
from app.domain.lookup import LookupSource
from app.domain.schedule import format_time

ACTION_CREATED = "automatic_lookup.created"
ACTION_UPDATED = "automatic_lookup.updated"
ACTION_PAUSED = "automatic_lookup.paused"
ACTION_RESUMED = "automatic_lookup.resumed"
ACTION_DELETED = "automatic_lookup.deleted"
# Las siguientes corridas que ve la tarjeta («Próxima: hoy 15:00» y dos más).
UPCOMING_COUNT = 3
# Corridas que se ven de una búsqueda (especificación, sección 8).
RUNS_SHOWN = 50
_NOT_FOUND = "No existe esa búsqueda automática."


@dataclass(frozen=True, slots=True)
class AutomaticLookupForm:
    """Lo que manda la pantalla, sin revisar.

    Attributes:
        query: El número como lo escribió la persona.
        source: La compañía.
        note: La nota.
        times: Minutos del día.
        days: Días ISO (vacío = todos).
        ends_on: Último día.
        notify_email: Si avisa por correo.
        is_active: Si queda prendida.
        report_emails: A qué correos va el reporte PDF de cada corrida.
    """

    query: str
    source: LookupSource
    note: str
    times: tuple[int, ...]
    days: tuple[int, ...]
    ends_on: date
    notify_email: bool
    is_active: bool
    report_emails: tuple[str, ...] = ()

    def validated(self, today: date) -> AutomaticLookupDraft:
        """Las reglas de ``AutomaticLookupDraft.validated``."""
        return AutomaticLookupDraft.validated(
            query=self.query,
            source=self.source,
            note=self.note,
            times=self.times,
            days=self.days,
            ends_on=self.ends_on,
            notify_email=self.notify_email,
            is_active=self.is_active,
            today=today,
            report_emails=self.report_emails,
        )


@dataclass(frozen=True, slots=True)
class AutomaticLookupView:
    """Una búsqueda como la ve su tarjeta.

    Attributes:
        stored: Lo guardado.
        expired: Si su fecha de fin ya pasó.
        runs_per_day: Corridas en un día en que corre.
        total_runs: Corridas que faltan hasta su fecha de fin.
        upcoming: Sus siguientes corridas (vacío si está pausada o terminó).
    """

    stored: StoredAutomaticLookup
    expired: bool
    runs_per_day: int
    total_runs: int
    upcoming: tuple[datetime, ...]


@dataclass(frozen=True, slots=True)
class AutomaticLookupList:
    """Las búsquedas de la persona y su tope.

    Attributes:
        items: Sus búsquedas.
        daily_runs: Corridas al día que suman las prendidas.
        daily_limit: Su tope.
    """

    items: tuple[AutomaticLookupView, ...]
    daily_runs: int
    daily_limit: int


def _audit_payload(draft: AutomaticLookupDraft) -> dict[str, object]:
    # Sin el número completo: la bitácora la leen otros (CLAUDE.md §8).
    return {
        "numero": masked_phone(draft.query),
        "fuente": draft.source.value,
        "horas": [format_time(minutes) for minutes in draft.schedule.times],
        "dias": list(draft.schedule.days),
        "fin": draft.ends_on.isoformat(),
        "correo": draft.notify_email,
        # Cuántos, no cuáles: los correos de terceros tampoco van a la bitácora.
        "reportes_a": len(draft.report_emails),
        "activa": draft.is_active,
    }


def _update_action(before: AutomaticLookupDraft, after: AutomaticLookupDraft) -> str:
    if before.is_active and not after.is_active:
        return ACTION_PAUSED
    if not before.is_active and after.is_active:
        return ACTION_RESUMED
    return ACTION_UPDATED


class ManageAutomaticLookups:
    """Las búsquedas automáticas de quien pide.

    Args:
        store: Dónde se guardan.
        now: Este momento en la Ciudad de México (las pruebas lo fijan).
    """

    def __init__(self, store: AutomaticLookupStorePort, now: Callable[[], datetime]) -> None:
        self._store = store
        self._now = now

    def view(self, stored: StoredAutomaticLookup) -> AutomaticLookupView:
        """Cómo se ve una búsqueda en este momento."""
        now = self._now()
        draft = stored.draft
        schedule = draft.schedule
        expired = draft.ends_on < now.date()
        running = draft.is_active and not expired
        start = max(now, stored.active_since)
        upcoming = (
            tuple(
                slot
                for slot in schedule.upcoming(start, UPCOMING_COUNT)
                if slot.date() <= draft.ends_on
            )
            if running
            else ()
        )
        return AutomaticLookupView(
            stored=stored,
            expired=expired,
            runs_per_day=draft.runs_per_day(),
            total_runs=remaining_runs(schedule, draft.ends_on, start) if running else 0,
            upcoming=upcoming,
        )

    async def mine(self, user: AuthUser) -> AutomaticLookupList:
        """Las búsquedas de la persona, con cuánto lleva de su tope."""
        mine = await self._store.mine()
        return AutomaticLookupList(
            items=tuple(self.view(item) for item in mine),
            daily_runs=daily_runs((item.draft for item in mine), self._now().date()),
            daily_limit=DAILY_LIMITS[user.role],
        )

    async def create(
        self, user: AuthUser, ip: str | None, form: AutomaticLookupForm
    ) -> AutomaticLookupView:
        """Guarda una nueva.

        Raises:
            ScheduleValidationError: Si no cumple las reglas o pasa del tope.
        """
        today = self._now().date()
        draft = form.validated(today)
        mine = await self._store.mine()
        check_daily_limit(draft, [item.draft for item in mine], user.role, today)
        audit = AuditEntry(Actor(user.username, ip), ACTION_CREATED, _audit_payload(draft))
        lookup_id = await self._store.create(draft, audit)
        return await self._fresh(lookup_id)

    async def update(
        self, user: AuthUser, ip: str | None, lookup_id: int, form: AutomaticLookupForm
    ) -> AutomaticLookupView:
        """Cambia una propia (también pausarla o volver a prenderla).

        Su horario vuelve a contar desde ahora si cambian las horas o los
        días, o si se vuelve a prender: así no corre de golpe una hora que
        ya pasó.

        Raises:
            NotFoundError: Si no existe o no es suya.
            ScheduleValidationError: Si no cumple las reglas o pasa del tope.
        """
        today = self._now().date()
        draft = form.validated(today)
        mine = await self._store.mine()
        current = next((item for item in mine if item.lookup_id == lookup_id), None)
        if current is None:
            raise NotFoundError(_NOT_FOUND)
        others = [item.draft for item in mine if item.lookup_id != lookup_id]
        check_daily_limit(draft, others, user.role, today)
        before = current.draft
        restart = before.schedule != draft.schedule or (draft.is_active and not before.is_active)
        audit = AuditEntry(
            Actor(user.username, ip),
            _update_action(before, draft),
            {"before": _audit_payload(before), "after": _audit_payload(draft)},
        )
        if not await self._store.update(lookup_id, draft, audit, restart=restart):
            raise NotFoundError(_NOT_FOUND)
        return await self._fresh(lookup_id)

    async def delete(self, user: AuthUser, ip: str | None, lookup_id: int) -> None:
        """Borra una propia; sus corridas y consultas se quedan.

        Raises:
            NotFoundError: Si no existe o no es suya.
        """
        audit = AuditEntry(Actor(user.username, ip), ACTION_DELETED, {})
        if not await self._store.delete(lookup_id, audit):
            raise NotFoundError(_NOT_FOUND)

    async def runs(self, lookup_id: int) -> list[RunRecord]:
        """Sus últimas corridas, de la más nueva a la más vieja.

        Raises:
            NotFoundError: Si no existe o no es suya.
        """
        runs = await self._store.runs(lookup_id, RUNS_SHOWN)
        if runs is None:
            raise NotFoundError(_NOT_FOUND)
        return runs

    async def _fresh(self, lookup_id: int) -> AutomaticLookupView:
        mine = await self._store.mine()
        stored = next(item for item in mine if item.lookup_id == lookup_id)
        return self.view(stored)
