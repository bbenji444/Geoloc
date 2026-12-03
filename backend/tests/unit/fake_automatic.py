"""Búsquedas automáticas, sus corridas y el contexto de la base, en memoria (para pruebas)."""

from collections.abc import Iterator
from contextlib import AbstractContextManager, contextmanager
from dataclasses import dataclass, field, replace
from datetime import date, datetime

from app.application.audit import AuditEntry
from app.application.ports.automatic_lookups import (
    QueuedNotice,
    RunRecord,
    StoredAutomaticLookup,
)
from app.domain.access import AuthUser
from app.domain.automatic_lookups import (
    AutomaticLookupDraft,
    RunStatus,
    ScheduledLookup,
    run_key,
)
from app.domain.automatic_notices import NoticeContent


class FakeAutomaticStore:
    """Las búsquedas de una sola persona (la de la petición)."""

    def __init__(self, now: datetime) -> None:
        self.now = now
        self.items: dict[int, StoredAutomaticLookup] = {}
        self.audits: list[AuditEntry] = []
        self.restarts: list[bool] = []
        self.run_records: dict[int, list[RunRecord]] = {}

    async def mine(self) -> list[StoredAutomaticLookup]:
        return sorted(self.items.values(), key=lambda item: -item.lookup_id)

    async def create(self, draft: AutomaticLookupDraft, audit: AuditEntry) -> int:
        lookup_id = len(self.items) + 1
        self.items[lookup_id] = StoredAutomaticLookup(lookup_id, draft, self.now, None)
        self.audits.append(audit)
        return lookup_id

    async def update(
        self, lookup_id: int, draft: AutomaticLookupDraft, audit: AuditEntry, *, restart: bool
    ) -> bool:
        current = self.items.get(lookup_id)
        if current is None:
            return False
        since = self.now if restart else current.active_since
        self.items[lookup_id] = replace(current, draft=draft, active_since=since)
        self.audits.append(audit)
        self.restarts.append(restart)
        return True

    async def delete(self, lookup_id: int, audit: AuditEntry) -> bool:
        if self.items.pop(lookup_id, None) is None:
            return False
        self.audits.append(audit)
        return True

    async def runs(self, lookup_id: int, limit: int) -> list[RunRecord] | None:
        if lookup_id not in self.items:
            return None
        return self.run_records.get(lookup_id, [])[:limit]


@dataclass
class FinishedRun:
    status: RunStatus
    lookup_id: int | None
    error: str | None


@dataclass
class FakeRuns:
    """El lado del reloj: búsquedas prendidas, corridas, dueños y bandeja."""

    scheduled: list[ScheduledLookup] = field(default_factory=list)
    owners: dict[int, tuple[AuthUser, str | None]] = field(default_factory=dict)
    claimed: dict[str, tuple[int, RunStatus]] = field(default_factory=dict)
    finished: dict[int, FinishedRun] = field(default_factory=dict)
    notices: list[tuple[int, int, str, NoticeContent]] = field(default_factory=list)
    abandoned: int = 0
    queued: list[QueuedNotice] = field(default_factory=list)
    sent: dict[int, str] = field(default_factory=dict)
    failed: dict[int, tuple[str, datetime | None]] = field(default_factory=dict)
    # De qué carpeta es seguimiento cada búsqueda automática.
    cases: dict[int, int] = field(default_factory=dict)

    async def active(self, today: date) -> list[ScheduledLookup]:
        return [item for item in self.scheduled if item.ends_on >= today]

    async def claim(
        self, scheduled: ScheduledLookup, slot: datetime, status: RunStatus
    ) -> int | None:
        key = run_key(scheduled.lookup_id, slot)
        if key in self.claimed:
            return None
        run_id = len(self.claimed) + 1
        self.claimed[key] = (run_id, status)
        return run_id

    async def finish(
        self, run_id: int, status: RunStatus, lookup_id: int | None, error: str | None
    ) -> None:
        self.finished[run_id] = FinishedRun(status, lookup_id, error)

    async def abandon_running(self) -> int:
        return self.abandoned

    async def owner(self, user_id: int) -> tuple[AuthUser, str | None] | None:
        return self.owners.get(user_id)

    async def case_of(self, automatic_lookup_id: int) -> int | None:
        return self.cases.get(automatic_lookup_id)

    async def enqueue_notice(
        self, run_id: int, user_id: int, destination: str, content: NoticeContent
    ) -> None:
        self.notices.append((run_id, user_id, destination, content))

    async def due_notices(self, now: datetime, limit: int) -> list[QueuedNotice]:
        taken, self.queued = self.queued[:limit], self.queued[limit:]
        return taken

    async def notice_sent(self, notice_id: int, provider_ref: str) -> None:
        self.sent[notice_id] = provider_ref

    async def notice_failed(
        self, notice_id: int, error: str, next_attempt_at: datetime | None
    ) -> None:
        self.failed[notice_id] = (error, next_attempt_at)


class FakeScope:
    """Anota a nombre de quién iba la base en cada momento."""

    def __init__(self) -> None:
        self.current = "anonymous"
        self.seen: list[str] = []

    @contextmanager
    def _as(self, who: str) -> Iterator[None]:
        before, self.current = self.current, who
        self.seen.append(who)
        try:
            yield
        finally:
            self.current = before

    def system(self) -> AbstractContextManager[None]:
        return self._as("system")

    def user(self, user: AuthUser) -> AbstractContextManager[None]:
        return self._as(user.username)
