"""Búsquedas automáticas contra el PostgreSQL de pruebas (migraciones 0005, 0008 y 0009).

Revisa que cada persona maneje solo las suyas, que borrar no quite las
corridas, que el candado no deje reservar dos veces la misma hora y la
bandeja de avisos con sus reintentos. Solo números de prueba.
"""

from collections.abc import AsyncIterator, Iterator
from dataclasses import replace
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.access_scope import as_system, as_user, create_api_engine
from app.adapters.persistence.automatic_lookups_repository import (
    PostgresAutomaticLookups,
    PostgresAutomaticRuns,
)
from app.adapters.persistence.cases_repository import PostgresCases
from app.application.audit import Actor, AuditEntry
from app.application.clock import MEXICO_CITY
from app.application.ports.cases import LookupLinks
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.domain.automatic_lookups import AutomaticLookupDraft, RunStatus
from app.domain.automatic_notices import NoticeContent
from app.domain.automatic_plan import IntervalRule, ScheduleMode
from app.domain.cases import CaseDraft
from app.domain.lookup import LookupSource
from app.domain.report_emails import MAX_REPORT_EMAILS
from app.domain.schedule import RunSchedule

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
ANA = "prueba-automaticas-ana"
PEPE = "prueba-automaticas-pepe"
SLOT = datetime(2026, 12, 1, 15, 0, tzinfo=MEXICO_CITY)
DRAFT = AutomaticLookupDraft(
    query="5550000001",
    source=LookupSource.A,
    note="Caso 123",
    schedule=RunSchedule((420, 900, 1380)),
    ends_on=date(2099, 1, 1),
    notify_email=True,
    is_active=True,
)


# Lo que se limpia de cada tabla: las filas de las dos personas de prueba.
# Primero las carpetas: sus números apuntan a las búsquedas automáticas.
_CLEANUP = {
    "case_lookups": "DELETE FROM case_lookups WHERE "
    "user_id IN (SELECT id FROM users WHERE username IN (:a, :p))",
    "case_numbers": "DELETE FROM case_numbers WHERE "
    "user_id IN (SELECT id FROM users WHERE username IN (:a, :p))",
    "cases": "DELETE FROM cases WHERE user_id IN (SELECT id FROM users WHERE username IN (:a, :p))",
    "automatic_notices": "DELETE FROM automatic_notices WHERE "
    "user_id IN (SELECT id FROM users WHERE username IN (:a, :p))",
    "automatic_lookup_runs": "DELETE FROM automatic_lookup_runs WHERE "
    "user_id IN (SELECT id FROM users WHERE username IN (:a, :p))",
    "automatic_lookups": "DELETE FROM automatic_lookups WHERE "
    "user_id IN (SELECT id FROM users WHERE username IN (:a, :p))",
}


def _empty(engine: Engine) -> None:
    names = {"a": ANA, "p": PEPE}
    with engine.begin() as conn:
        for table, cleanup in _CLEANUP.items():
            # Sin política de DELETE: se quita un momento solo para limpiar.
            conn.execute(text(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY"))
            conn.execute(text(cleanup), names)
            conn.execute(text(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM audit_log WHERE user_id IN (:a, :p)"), names)
        conn.execute(text("DELETE FROM users WHERE username IN (:a, :p)"), names)


@pytest.fixture
def sync_engine(settings: Settings) -> Iterator[Engine]:
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("ALEMBIC_TARGET", "test")
        command.upgrade(Config(str(BACKEND_DIR / "alembic.ini")), "head")
    engine = create_engine(settings.database_url(test=True))
    _empty(engine)
    yield engine
    _empty(engine)
    engine.dispose()


def _user(engine: Engine, username: str, email: str | None) -> AuthUser:
    with engine.begin() as conn:
        user_id = conn.execute(
            text(
                "INSERT INTO users (username, display_name, email, created_by) "
                "VALUES (:u, :u, :e, 'prueba') RETURNING id"
            ),
            {"u": username, "e": email},
        ).scalar_one()
    return AuthUser(int(user_id), username, username, Role.USER)


@pytest.fixture
def ana(sync_engine: Engine) -> AuthUser:
    return _user(sync_engine, ANA, "ana@ejemplo.test")


@pytest.fixture
def pepe(sync_engine: Engine) -> AuthUser:
    return _user(sync_engine, PEPE, None)


@pytest.fixture
async def api_engine(settings: Settings, sync_engine: Engine) -> AsyncIterator[AsyncEngine]:
    engine = create_api_engine(settings.database_url(test=True))
    yield engine
    await engine.dispose()


def _audit(user: AuthUser, action: str = "automatic_lookup.created") -> AuditEntry:
    return AuditEntry(Actor(user.username, "198.51.100.7"), action, {"numero": "55 •••• 0001"})


async def test_cada_quien_guarda_y_lee_solo_las_suyas(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser, pepe: AuthUser
) -> None:
    store = PostgresAutomaticLookups(api_engine)
    with as_user(ana):
        lookup_id = await store.create(DRAFT, _audit(ana))
        [mine] = await store.mine()
    with as_user(pepe):
        of_pepe = await store.mine()
        changed = await store.update(lookup_id, DRAFT, _audit(pepe), restart=False)
        deleted = await store.delete(lookup_id, _audit(pepe))
        runs = await store.runs(lookup_id, 10)

    assert mine.lookup_id == lookup_id
    assert mine.draft == DRAFT
    assert mine.last_run is None
    assert mine.active_since.tzinfo is not None
    assert (of_pepe, changed, deleted, runs) == ([], False, False, None)
    with sync_engine.connect() as conn:
        actions = conn.execute(
            text("SELECT action, entity_id, payload->>'numero' FROM audit_log WHERE user_id = :u"),
            {"u": ANA},
        ).all()
    assert [tuple(row) for row in actions] == [
        ("automatic_lookup.created", str(lookup_id), "55 •••• 0001")
    ]


async def test_guarda_los_correos_del_reporte_y_el_reloj_los_ve(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    store = PostgresAutomaticLookups(api_engine)
    runs = PostgresAutomaticRuns(api_engine)
    emails = ("equipo@ejemplo.test", "jefa@ejemplo.test")
    with as_user(ana):
        lookup_id = await store.create(replace(DRAFT, report_emails=emails), _audit(ana))
        [created] = await store.mine()
        assert await store.update(lookup_id, DRAFT, _audit(ana), restart=False)
        [cleared] = await store.mine()
        assert await store.update(
            lookup_id, replace(DRAFT, report_emails=emails[:1]), _audit(ana), restart=False
        )
    with as_system():
        [scheduled] = [
            item for item in await runs.active(date(2026, 12, 1)) if item.lookup_id == lookup_id
        ]

    assert created.draft.report_emails == emails
    assert cleared.draft.report_emails == ()
    assert scheduled.report_emails == emails[:1]
    # La base tiene su propio tope (migración 0008).
    too_many = [f"p{i}@ejemplo.test" for i in range(MAX_REPORT_EMAILS + 1)]
    with pytest.raises(IntegrityError), sync_engine.begin() as conn:
        conn.execute(text("ALTER TABLE automatic_lookups NO FORCE ROW LEVEL SECURITY"))
        conn.execute(
            text("UPDATE automatic_lookups SET report_emails = :e WHERE id = :id"),
            {"e": too_many, "id": lookup_id},
        )


THURSDAYS = IntervalRule(840, 30, 6)  # 14:00 a 16:30, el ejemplo de Benji
INTERVAL_DRAFT = replace(
    DRAFT,
    schedule=RunSchedule(THURSDAYS.times_of_day(), (4,)),
    interval=THURSDAYS,
    starts_on=date(2026, 12, 3),
)


async def test_guarda_cada_x_minutos_y_el_rango_y_el_reloj_los_ve(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    store = PostgresAutomaticLookups(api_engine)
    runs = PostgresAutomaticRuns(api_engine)
    by_hour = replace(INTERVAL_DRAFT, interval=replace(THURSDAYS, until=990))
    with as_user(ana):
        lookup_id = await store.create(INTERVAL_DRAFT, _audit(ana))
        [created] = await store.mine()
        assert await store.update(lookup_id, by_hour, _audit(ana), restart=True)
        [until] = await store.mine()
    with as_system():
        [scheduled] = [
            item for item in await runs.active(date(2026, 12, 1)) if item.lookup_id == lookup_id
        ]
    with as_user(ana):
        # De vuelta a horas fijas: las columnas del intervalo quedan vacías.
        assert await store.update(lookup_id, DRAFT, _audit(ana), restart=True)
        [fixed] = await store.mine()
    with sync_engine.connect() as conn:
        row = (
            conn.execute(
                text(
                    "SELECT schedule_mode, interval_start, interval_minutes, interval_count, "
                    "interval_end, starts_on FROM automatic_lookups WHERE id = :id"
                ),
                {"id": lookup_id},
            )
            .mappings()
            .one()
        )

    assert created.draft == INTERVAL_DRAFT
    assert created.draft.mode is ScheduleMode.INTERVAL
    assert until.draft.interval == IntervalRule(840, 30, 6, until=990)
    assert scheduled.interval == IntervalRule(840, 30, 6, until=990)
    assert scheduled.starts_on == date(2026, 12, 3)
    # El plan del reloj sale de lo guardado: nada antes del jueves 3.
    after_wednesday = scheduled.plan().upcoming(datetime(2026, 12, 2, 23, tzinfo=MEXICO_CITY), 2)
    assert after_wednesday == [
        datetime(2026, 12, 3, 14, 0, tzinfo=MEXICO_CITY),
        datetime(2026, 12, 3, 14, 30, tzinfo=MEXICO_CITY),
    ]
    assert fixed.draft == DRAFT
    assert dict(row) == {
        "schedule_mode": "times",
        "interval_start": None,
        "interval_minutes": None,
        "interval_count": None,
        "interval_end": None,
        "starts_on": None,
    }


async def test_la_base_guarda_cada_4_minutos(api_engine: AsyncEngine, ana: AuthUser) -> None:
    # Benji, 04/12/2026: con «Otro» se puede cualquier intervalo; la regla de
    # la base (migración 0010) ya no exige 10 minutos o más.
    every_4 = IntervalRule(1143, 4, 3)
    draft = replace(
        INTERVAL_DRAFT, schedule=RunSchedule(every_4.times_of_day(), (4,)), interval=every_4
    )
    store = PostgresAutomaticLookups(api_engine)
    with as_user(ana):
        await store.create(draft, _audit(ana))
        [saved] = await store.mine()
    assert saved.draft.interval == every_4


async def test_la_base_revisa_la_regla_de_cada_x_minutos(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    store = PostgresAutomaticLookups(api_engine)
    with as_user(ana):
        lookup_id = await store.create(INTERVAL_DRAFT, _audit(ana))
    # PostgreSQL revisa las restricciones en orden alfabético: un modo que no
    # existe choca antes con la regla del intervalo, que también lo exige.
    broken = {
        "automatic_lookups_interval_rule": "interval_minutes = 0",
        "automatic_lookups_date_range": "starts_on = ends_on + 1",
        "automatic_lookups_(interval_rule|schedule_mode)": "schedule_mode = 'cada rato'",
    }
    for constraint, change in broken.items():
        # Cambios fijos de esta prueba, no datos de nadie.
        statement = text(f"UPDATE automatic_lookups SET {change} WHERE id = :id")  # noqa: S608
        with pytest.raises(IntegrityError, match=constraint), sync_engine.begin() as conn:
            conn.execute(text("ALTER TABLE automatic_lookups NO FORCE ROW LEVEL SECURITY"))
            conn.execute(statement, {"id": lookup_id})


async def test_el_reloj_sabe_de_que_carpeta_es_seguimiento(
    api_engine: AsyncEngine, ana: AuthUser
) -> None:
    store = PostgresAutomaticLookups(api_engine)
    runs = PostgresAutomaticRuns(api_engine)
    cases = PostgresCases(api_engine)
    with as_user(ana):
        followed = await store.create(DRAFT, _audit(ana))
        loose = await store.create(DRAFT, _audit(ana))
        case_id = await cases.create_case(CaseDraft("Robo", ""), _audit(ana, "case.created"))
        assert await cases.add_number(
            case_id, DRAFT.query, "", LookupLinks(), _audit(ana, "case.add")
        )
        assert await cases.set_follow(case_id, DRAFT.query, followed, _audit(ana, "case.follow"))
    with as_system():
        of_followed = await runs.case_of(followed)
        of_loose = await runs.case_of(loose)
    with as_user(ana):
        assert await cases.delete_case(case_id, _audit(ana, "case.deleted"))
    with as_system():
        after_delete = await runs.case_of(followed)

    assert (of_followed, of_loose, after_delete) == (case_id, None, None)


async def test_cambiar_reinicia_el_horario_solo_si_se_pide(
    api_engine: AsyncEngine, ana: AuthUser
) -> None:
    store = PostgresAutomaticLookups(api_engine)
    with as_user(ana):
        lookup_id = await store.create(DRAFT, _audit(ana))
        [before] = await store.mine()
        assert await store.update(lookup_id, DRAFT, _audit(ana), restart=False)
        [same] = await store.mine()
        assert await store.update(lookup_id, DRAFT, _audit(ana), restart=True)
        [after] = await store.mine()

    assert same.active_since == before.active_since
    assert after.active_since >= before.active_since


async def test_el_reloj_reserva_una_vez_y_borrar_no_quita_las_corridas(
    api_engine: AsyncEngine, ana: AuthUser
) -> None:
    store = PostgresAutomaticLookups(api_engine)
    runs = PostgresAutomaticRuns(api_engine)
    with as_user(ana):
        lookup_id = await store.create(DRAFT, _audit(ana))
    with as_system():
        [scheduled] = [
            item for item in await runs.active(date(2026, 12, 1)) if item.lookup_id == lookup_id
        ]
        first = await runs.claim(scheduled, SLOT, RunStatus.RUNNING)
        again = await runs.claim(scheduled, SLOT, RunStatus.RUNNING)
        assert first is not None
        await runs.finish(first, RunStatus.NOT_FOUND, None, None)
        owner = await runs.owner(ana.user_id)
    with as_user(ana):
        [mine] = await store.mine()
        assert await store.delete(lookup_id, _audit(ana, "automatic_lookup.deleted"))
        gone = await store.mine()
    with as_system():
        still_there = await runs.active(date(2026, 12, 1))

    assert again is None
    assert scheduled.user_id == ana.user_id
    assert scheduled.active_since.tzinfo is not None
    assert mine.last_run is not None
    assert (mine.last_run.slot, mine.last_run.status) == (SLOT, RunStatus.NOT_FOUND)
    assert owner == (ana, "ana@ejemplo.test")
    assert gone == []
    assert lookup_id not in [item.lookup_id for item in still_there]


async def test_la_bandeja_reintenta_y_se_rinde(api_engine: AsyncEngine, ana: AuthUser) -> None:
    store = PostgresAutomaticLookups(api_engine)
    runs = PostgresAutomaticRuns(api_engine)
    content = NoticeContent("Búsqueda automática: 55 •••• 0001 · Exitoso", "<p>Hola</p>")
    # Un poco adelante: el aviso toma su hora de now() de la base, al insertarse.
    now = datetime.now(MEXICO_CITY) + timedelta(seconds=5)
    with as_user(ana):
        lookup_id = await store.create(DRAFT, _audit(ana))
    with as_system():
        [scheduled] = [
            item for item in await runs.active(date(2026, 12, 1)) if item.lookup_id == lookup_id
        ]
        run_id = await runs.claim(scheduled, SLOT, RunStatus.RUNNING)
        assert run_id is not None
        await runs.enqueue_notice(run_id, ana.user_id, "ana@ejemplo.test", content)
        await runs.enqueue_notice(run_id, ana.user_id, "ana@ejemplo.test", content)
        [notice] = [
            n for n in await runs.due_notices(now, 50) if n.destination == "ana@ejemplo.test"
        ]
        taken_twice = [
            n for n in await runs.due_notices(now, 50) if n.notice_id == notice.notice_id
        ]
        await runs.notice_failed(notice.notice_id, "caído", now - timedelta(seconds=1))
        [retry] = [n for n in await runs.due_notices(now, 50) if n.notice_id == notice.notice_id]
        await runs.notice_failed(notice.notice_id, "caído", None)
        after_giving_up = [
            n for n in await runs.due_notices(now, 50) if n.notice_id == notice.notice_id
        ]
    with as_user(ana):
        async with api_engine.connect() as conn:
            hidden = (
                await conn.execute(text("SELECT count(*) FROM automatic_notices"))
            ).scalar_one()

    assert notice.content == content
    assert notice.attempts == 0
    assert taken_twice == []
    assert retry.attempts == 1
    assert after_giving_up == []
    assert hidden == 0


async def test_al_arrancar_suelta_lo_que_quedo_a_medias(
    api_engine: AsyncEngine, ana: AuthUser
) -> None:
    store = PostgresAutomaticLookups(api_engine)
    runs = PostgresAutomaticRuns(api_engine)
    with as_user(ana):
        lookup_id = await store.create(DRAFT, _audit(ana))
    with as_system():
        [scheduled] = [
            item for item in await runs.active(date(2026, 12, 1)) if item.lookup_id == lookup_id
        ]
        await runs.claim(scheduled, SLOT, RunStatus.RUNNING)
        abandoned = await runs.abandon_running()
    with as_user(ana):
        [mine] = await store.mine()

    assert abandoned >= 1
    assert mine.last_run is not None
    assert mine.last_run.status is RunStatus.CANCELLED
