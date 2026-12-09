"""Búsquedas automáticas en PostgreSQL (migraciones 0005, 0008 y 0009).

- ``PostgresAutomaticLookups`` (``AutomaticLookupStorePort``): las de la
  persona de la petición. La persona sale de ``app_user_id()`` (migración
  0004), no de un parámetro, y las políticas lo vuelven a exigir: nadie lee
  ni cambia las de otro. Cada cambio escribe su ``audit_log`` en la misma
  transacción.
- ``PostgresAutomaticRuns`` (``AutomaticRunsPort``): lo que usa el reloj,
  siempre dentro de ``as_system``. ``claim`` es el candado: ``INSERT … ON
  CONFLICT (run_key) DO NOTHING``.
- ``ScopeSwitch`` (``DbScopePort``): ``as_system`` y ``as_user`` de
  ``access_scope``.

Las horas se guardan con zona y se regresan en hora de la Ciudad de México,
que es como las piensa el dominio.

No hace: no aplica las reglas (``domain/automatic_lookups.py``) ni corre
consultas.
"""

import json
from contextlib import AbstractContextManager
from datetime import date, datetime, time

from sqlalchemy import RowMapping, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.adapters.persistence.access_scope import as_system, as_user
from app.application.audit import AuditEntry
from app.application.clock import MEXICO_CITY
from app.application.ports.automatic_lookups import (
    QueuedNotice,
    RunRecord,
    StoredAutomaticLookup,
)
from app.domain.access import AuthUser, Role
from app.domain.automatic_lookups import (
    AutomaticLookupDraft,
    RunStatus,
    ScheduledLookup,
    run_key,
)
from app.domain.automatic_notices import NoticeContent
from app.domain.automatic_plan import EveryRule, IntervalRule, ScheduleMode
from app.domain.lookup import LookupSource
from app.domain.schedule import MINUTES_PER_HOUR, RunSchedule

ENTITY = "automatic_lookup"

# Las columnas de la regla (migración 0009): las leen la lista y el reloj.
_RULE_COLUMNS = (
    "a.schedule_mode, a.interval_start, a.interval_minutes, a.interval_count, "
    "a.interval_end, a.starts_on"
)
_MINE = text(
    f"""
    SELECT a.id, a.source, a.query, a.note, a.times, a.days, a.ends_on, a.notify_email,
           a.is_active, a.active_since, a.report_emails, {_RULE_COLUMNS},
           r.id AS run_id, r.slot, r.status, r.lookup_id
    FROM automatic_lookups a
    LEFT JOIN LATERAL (
        SELECT id, slot, status, lookup_id FROM automatic_lookup_runs
        WHERE automatic_lookup_id = a.id ORDER BY slot DESC, id DESC LIMIT 1
    ) r ON true
    WHERE a.user_id = app_user_id() AND a.deleted_at IS NULL
    ORDER BY a.id DESC
    """  # noqa: S608 — solo se interpola un fragmento fijo de este módulo, no datos.
)
_CREATE = text(
    """
    INSERT INTO automatic_lookups (user_id, source, query, note, times, days, ends_on,
                                   notify_email, is_active, report_emails, schedule_mode,
                                   interval_start, interval_minutes, interval_count,
                                   interval_end, starts_on)
    VALUES (app_user_id(), :source, :query, :note, :times, :days, :ends_on,
            :notify_email, :is_active, :report_emails, :schedule_mode,
            :interval_start, :interval_minutes, :interval_count, :interval_end, :starts_on)
    RETURNING id
    """
)
_UPDATE = text(
    """
    UPDATE automatic_lookups
    SET source = :source, query = :query, note = :note, times = :times, days = :days,
        ends_on = :ends_on, notify_email = :notify_email, is_active = :is_active,
        report_emails = :report_emails, schedule_mode = :schedule_mode,
        interval_start = :interval_start, interval_minutes = :interval_minutes,
        interval_count = :interval_count, interval_end = :interval_end,
        starts_on = :starts_on,
        active_since = CASE WHEN :restart THEN now() ELSE active_since END,
        updated_at = now()
    WHERE id = :id AND user_id = app_user_id() AND deleted_at IS NULL
    """
)
_DELETE = text(
    """
    UPDATE automatic_lookups SET deleted_at = now(), is_active = false, updated_at = now()
    WHERE id = :id AND user_id = app_user_id() AND deleted_at IS NULL
    """
)
_EXISTS = text(
    "SELECT 1 FROM automatic_lookups "
    "WHERE id = :id AND user_id = app_user_id() AND deleted_at IS NULL"
)
_RUNS = text(
    """
    SELECT id AS run_id, slot, status, lookup_id FROM automatic_lookup_runs
    WHERE automatic_lookup_id = :id ORDER BY slot DESC, id DESC LIMIT :n
    """
)
_AUDIT = text(
    "INSERT INTO audit_log (user_id, action, entity_type, entity_id, payload, ip) "
    "VALUES (:user_id, :action, :entity_type, :entity_id, CAST(:payload AS jsonb), "
    "CAST(:ip AS inet))"
)

# La fecha de inicio no se filtra aquí: el plan del dominio no corre nada
# antes de ella, y así basta el índice automatic_lookups_active (0005).
_ACTIVE = text(
    f"""
    SELECT a.id, a.source, a.query, a.note, a.times, a.days, a.ends_on, a.notify_email,
           a.is_active, a.active_since, a.report_emails, {_RULE_COLUMNS},
           a.user_id
    FROM automatic_lookups a
    WHERE a.is_active AND a.deleted_at IS NULL AND a.ends_on >= :today
    ORDER BY a.id
    """  # noqa: S608 — solo se interpola un fragmento fijo de este módulo, no datos.
)
# El índice case_numbers_automatic_lookup_id (migración 0008) la cubre.
_CASE_OF = text(
    """
    SELECT n.case_id FROM case_numbers n JOIN cases c ON c.id = n.case_id
    WHERE n.automatic_lookup_id = :id AND c.deleted_at IS NULL
    ORDER BY n.case_id DESC LIMIT 1
    """
)
_CLAIM = text(
    """
    INSERT INTO automatic_lookup_runs (automatic_lookup_id, user_id, run_key, slot, status,
                                       finished_at)
    VALUES (:lookup_id, :user_id, :run_key, :slot, :status,
            CASE WHEN :status = 'running' THEN NULL ELSE now() END)
    ON CONFLICT (run_key) DO NOTHING
    RETURNING id
    """
)
_FINISH = text(
    """
    UPDATE automatic_lookup_runs
    SET status = :status, lookup_id = :lookup_id, error = :error, finished_at = now()
    WHERE id = :id
    """
)
_ABANDON_RUNS = text(
    "UPDATE automatic_lookup_runs SET status = 'cancelled', finished_at = now() "
    "WHERE status = 'running'"
)
# Un aviso que quedó «mandándose» al apagarse vuelve a la fila: el proveedor
# puede repetirlo, pero es mejor un correo doble que uno perdido.
_ABANDON_NOTICES = text("UPDATE automatic_notices SET status = 'pending' WHERE status = 'sending'")
_OWNER = text(
    "SELECT id, username, display_name, role, email FROM users "
    "WHERE id = :id AND is_active AND deleted_at IS NULL"
)
_ENQUEUE = text(
    """
    INSERT INTO automatic_notices (run_id, user_id, destination, subject, html_body,
                                   idempotency_key)
    VALUES (:run_id, :user_id, :destination, :subject, :html_body, :key)
    ON CONFLICT (idempotency_key) DO NOTHING
    """
)
# SKIP LOCKED: si algún día hay dos procesos, cada aviso lo toma uno solo.
_DUE_NOTICES = text(
    """
    UPDATE automatic_notices SET status = 'sending'
    WHERE id IN (
        SELECT id FROM automatic_notices
        WHERE status = 'pending' AND next_attempt_at <= :now
        ORDER BY next_attempt_at, id LIMIT :n
        FOR UPDATE SKIP LOCKED
    )
    RETURNING id, destination, subject, html_body, attempts
    """
)
_SENT = text(
    """
    UPDATE automatic_notices
    SET status = 'sent', sent_at = now(), provider_ref = :ref, attempts = attempts + 1,
        next_attempt_at = NULL, last_error = NULL
    WHERE id = :id
    """
)
_FAILED = text(
    """
    UPDATE automatic_notices
    SET status = CASE WHEN CAST(:next AS timestamptz) IS NULL THEN 'failed' ELSE 'pending' END,
        attempts = attempts + 1, last_error = :error, next_attempt_at = :next
    WHERE id = :id
    """
)


def _local(moment: datetime) -> datetime:
    return moment.astimezone(MEXICO_CITY)


def _interval(row: RowMapping) -> IntervalRule | None:
    # Horas fijas: las columnas del intervalo van vacías (lo exige la base).
    if ScheduleMode(row["schedule_mode"]) is not ScheduleMode.INTERVAL:
        return None
    return IntervalRule(
        start=row["interval_start"],
        every=row["interval_minutes"],
        count=row["interval_count"],
        until=row["interval_end"],
    )


def _clock(day: date, minute: int) -> datetime:
    # Fecha y minuto del día guardados por separado, como hora de pared.
    hour, rest = divmod(minute, MINUTES_PER_HOUR)
    return datetime.combine(day, time(hour, rest))


def _every(row: RowMapping) -> EveryRule | None:
    # Desde, hasta y cada cuánto (migración 0012): el inicio es starts_on +
    # interval_start y el fin, ends_on + interval_end.
    if ScheduleMode(row["schedule_mode"]) is not ScheduleMode.EVERY:
        return None
    return EveryRule(
        start=_clock(row["starts_on"], row["interval_start"]),
        end=_clock(row["ends_on"], row["interval_end"]),
        every=row["interval_minutes"],
    )


def _draft(row: RowMapping) -> AutomaticLookupDraft:
    return AutomaticLookupDraft(
        query=row["query"],
        source=LookupSource(row["source"]),
        note=row["note"],
        schedule=RunSchedule(tuple(row["times"]), tuple(row["days"])),
        ends_on=row["ends_on"],
        notify_email=row["notify_email"],
        is_active=row["is_active"],
        report_emails=tuple(row["report_emails"]),
        interval=_interval(row),
        starts_on=row["starts_on"],
        every=_every(row),
    )


def _run(row: RowMapping) -> RunRecord:
    return RunRecord(
        run_id=row["run_id"],
        slot=_local(row["slot"]),
        status=RunStatus(row["status"]),
        lookup_id=row["lookup_id"],
    )


def _values(draft: AutomaticLookupDraft) -> dict[str, object]:
    rule = draft.interval
    values: dict[str, object] = {
        "source": draft.source.value,
        "query": draft.query,
        "note": draft.note,
        "times": list(draft.schedule.times),
        "days": list(draft.schedule.days),
        "ends_on": draft.ends_on,
        "notify_email": draft.notify_email,
        "is_active": draft.is_active,
        "report_emails": list(draft.report_emails),
        "schedule_mode": draft.mode.value,
        "interval_start": rule.start if rule else None,
        "interval_minutes": rule.every if rule else None,
        "interval_count": rule.count if rule else None,
        "interval_end": rule.until if rule else None,
        "starts_on": draft.starts_on,
    }
    if draft.every is not None:
        every = draft.every
        values.update(
            interval_start=every.start.hour * MINUTES_PER_HOUR + every.start.minute,
            interval_minutes=every.every,
            interval_end=every.end.hour * MINUTES_PER_HOUR + every.end.minute,
        )
    return values


async def _audit(conn: AsyncConnection, audit: AuditEntry, entity_id: int) -> None:
    await conn.execute(
        _AUDIT,
        {
            "user_id": audit.actor.user_id,
            "action": audit.action,
            "entity_type": ENTITY,
            "entity_id": str(entity_id),
            "payload": json.dumps(dict(audit.payload), ensure_ascii=False, default=str),
            "ip": audit.actor.ip,
        },
    )


class PostgresAutomaticLookups:
    """``AutomaticLookupStorePort`` sobre ``automatic_lookups``.

    Args:
        engine: Engine de la API (``create_api_engine``).
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def mine(self) -> list[StoredAutomaticLookup]:
        """Ver ``AutomaticLookupStorePort.mine``."""
        async with self._engine.connect() as conn:
            rows = (await conn.execute(_MINE)).mappings().all()
        return [
            StoredAutomaticLookup(
                lookup_id=row["id"],
                draft=_draft(row),
                active_since=_local(row["active_since"]),
                last_run=_run(row) if row["run_id"] is not None else None,
            )
            for row in rows
        ]

    async def create(self, draft: AutomaticLookupDraft, audit: AuditEntry) -> int:
        """Ver ``AutomaticLookupStorePort.create``."""
        async with self._engine.begin() as conn:
            lookup_id = int((await conn.execute(_CREATE, _values(draft))).scalar_one())
            await _audit(conn, audit, lookup_id)
        return lookup_id

    async def update(
        self,
        lookup_id: int,
        draft: AutomaticLookupDraft,
        audit: AuditEntry,
        *,
        restart: bool,
    ) -> bool:
        """Ver ``AutomaticLookupStorePort.update``."""
        async with self._engine.begin() as conn:
            result = await conn.execute(
                _UPDATE, {**_values(draft), "id": lookup_id, "restart": restart}
            )
            if result.rowcount == 0:
                return False
            await _audit(conn, audit, lookup_id)
        return True

    async def delete(self, lookup_id: int, audit: AuditEntry) -> bool:
        """Ver ``AutomaticLookupStorePort.delete``."""
        async with self._engine.begin() as conn:
            if (await conn.execute(_DELETE, {"id": lookup_id})).rowcount == 0:
                return False
            await _audit(conn, audit, lookup_id)
        return True

    async def runs(self, lookup_id: int, limit: int) -> list[RunRecord] | None:
        """Ver ``AutomaticLookupStorePort.runs``."""
        async with self._engine.connect() as conn:
            if (await conn.execute(_EXISTS, {"id": lookup_id})).first() is None:
                return None
            rows = (await conn.execute(_RUNS, {"id": lookup_id, "n": limit})).mappings()
            return [_run(row) for row in rows]


class PostgresAutomaticRuns:
    """``AutomaticRunsPort`` sobre las tablas de la migración 0005.

    Args:
        engine: Engine de la API; se usa dentro de ``as_system``.
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def active(self, today: date) -> list[ScheduledLookup]:
        """Ver ``AutomaticRunsPort.active``."""
        async with self._engine.connect() as conn:
            rows = (await conn.execute(_ACTIVE, {"today": today})).mappings().all()
        return [
            ScheduledLookup(
                lookup_id=row["id"],
                user_id=row["user_id"],
                query=row["query"],
                source=LookupSource(row["source"]),
                note=row["note"],
                schedule=RunSchedule(tuple(row["times"]), tuple(row["days"])),
                ends_on=row["ends_on"],
                notify_email=row["notify_email"],
                active_since=_local(row["active_since"]),
                report_emails=tuple(row["report_emails"]),
                interval=_interval(row),
                starts_on=row["starts_on"],
                every=_every(row),
            )
            for row in rows
        ]

    async def case_of(self, automatic_lookup_id: int) -> int | None:
        """Ver ``AutomaticRunsPort.case_of``."""
        async with self._engine.connect() as conn:
            case_id = (
                await conn.execute(_CASE_OF, {"id": automatic_lookup_id})
            ).scalar_one_or_none()
        return None if case_id is None else int(case_id)

    async def claim(
        self, scheduled: ScheduledLookup, slot: datetime, status: RunStatus
    ) -> int | None:
        """Ver ``AutomaticRunsPort.claim``."""
        async with self._engine.begin() as conn:
            run_id = (
                await conn.execute(
                    _CLAIM,
                    {
                        "lookup_id": scheduled.lookup_id,
                        "user_id": scheduled.user_id,
                        "run_key": run_key(scheduled.lookup_id, slot),
                        "slot": slot,
                        "status": status.value,
                    },
                )
            ).scalar_one_or_none()
        return None if run_id is None else int(run_id)

    async def finish(
        self, run_id: int, status: RunStatus, lookup_id: int | None, error: str | None
    ) -> None:
        """Ver ``AutomaticRunsPort.finish``."""
        async with self._engine.begin() as conn:
            await conn.execute(
                _FINISH,
                {"id": run_id, "status": status.value, "lookup_id": lookup_id, "error": error},
            )

    async def abandon_running(self) -> int:
        """Ver ``AutomaticRunsPort.abandon_running``; también suelta los avisos a medias."""
        async with self._engine.begin() as conn:
            abandoned = (await conn.execute(_ABANDON_RUNS)).rowcount
            await conn.execute(_ABANDON_NOTICES)
        return abandoned

    async def owner(self, user_id: int) -> tuple[AuthUser, str | None] | None:
        """Ver ``AutomaticRunsPort.owner``."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(_OWNER, {"id": user_id})).mappings().first()
        if row is None:
            return None
        user = AuthUser(row["id"], row["username"], row["display_name"], Role(row["role"]))
        return user, row["email"] or None

    async def enqueue_notice(
        self, run_id: int, user_id: int, destination: str, content: NoticeContent
    ) -> None:
        """Ver ``AutomaticRunsPort.enqueue_notice``."""
        async with self._engine.begin() as conn:
            await conn.execute(
                _ENQUEUE,
                {
                    "run_id": run_id,
                    "user_id": user_id,
                    "destination": destination,
                    "subject": content.subject,
                    "html_body": content.html_body,
                    "key": f"run:{run_id}",
                },
            )

    async def due_notices(self, now: datetime, limit: int) -> list[QueuedNotice]:
        """Ver ``AutomaticRunsPort.due_notices``."""
        async with self._engine.begin() as conn:
            rows = (await conn.execute(_DUE_NOTICES, {"now": now, "n": limit})).mappings().all()
        return [
            QueuedNotice(
                notice_id=row["id"],
                destination=row["destination"],
                content=NoticeContent(row["subject"], row["html_body"]),
                attempts=row["attempts"],
            )
            for row in rows
        ]

    async def notice_sent(self, notice_id: int, provider_ref: str) -> None:
        """Ver ``AutomaticRunsPort.notice_sent``."""
        async with self._engine.begin() as conn:
            await conn.execute(_SENT, {"id": notice_id, "ref": provider_ref})

    async def notice_failed(
        self, notice_id: int, error: str, next_attempt_at: datetime | None
    ) -> None:
        """Ver ``AutomaticRunsPort.notice_failed``."""
        async with self._engine.begin() as conn:
            await conn.execute(_FAILED, {"id": notice_id, "error": error, "next": next_attempt_at})


class ScopeSwitch:
    """``DbScopePort`` con ``as_system`` y ``as_user`` de ``access_scope``."""

    def system(self) -> AbstractContextManager[None]:
        """Ver ``DbScopePort.system``."""
        return as_system()

    def user(self, user: AuthUser) -> AbstractContextManager[None]:
        """Ver ``DbScopePort.user``."""
        return as_user(user)
