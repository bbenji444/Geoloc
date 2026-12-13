"""Una búsqueda automática de punta a punta, contra el PostgreSQL de pruebas.

La persona la crea (``ManageAutomaticLookups``), el reloj la corre a su hora
(``RunAutomaticLookups`` con el PostgreSQL real) y la consulta va a la fuente
de **respuestas grabadas** (``SOURCE_MODE=fixture``): no sale nada a la red
ni a las compañías. Solo el número de prueba 5550000001.
"""

import asyncio
from collections.abc import AsyncIterator, Iterator
from dataclasses import replace
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.automatic_lookups_repository import (
    PostgresAutomaticLookups,
    PostgresAutomaticRuns,
    ScopeSwitch,
)
from app.adapters.persistence.cases_repository import PostgresCases
from app.adapters.persistence.device_repository import PostgresDeviceCache, PostgresTacDirectory
from app.adapters.persistence.lookup_history_repository import PostgresLookupHistory
from app.adapters.persistence.lookups_repository import PostgresLookupLog
from app.adapters.persistence.reports_repository import PostgresReports
from app.adapters.reports.automatic_report import GeneratedAutomaticReport
from app.adapters.reports.render import ReportRenderer
from app.adapters.sources import build_lookup_source
from app.application.clock import MEXICO_CITY
from app.application.use_cases.automatic_clock import RunAutomaticLookups
from app.application.use_cases.automatic_lookups import (
    AutomaticLookupForm,
    ManageAutomaticLookups,
)
from app.application.use_cases.automatic_reports import SendAutomaticReports
from app.application.use_cases.lookup import RunLookup
from app.application.use_cases.reports import GenerateReports
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.domain.automatic_lookups import RunStatus
from app.domain.automatic_plan import IntervalRequest, ScheduleMode
from app.domain.lookup import LookupSource
from app.domain.lookup_history import HistoryQuery
from tests.unit.fake_lookup import FakeClock, FakeLimiter
from tests.unit.fake_mail import FakeMailSender

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
USERNAME = "prueba-automatica-e2e"
TEST_NUMBER = "5550000001"
CREATED_AT = datetime(2026, 12, 1, 14, 50, tzinfo=MEXICO_CITY)
FORM = AutomaticLookupForm(
    query=TEST_NUMBER,
    source=LookupSource.A,
    note="Prueba",
    times=(900,),  # 15:00
    days=(),
    ends_on=date(2026, 12, 7),
    notify_email=True,
    is_active=True,
)
_CLEANUP = (
    "DELETE FROM automatic_notices WHERE user_id = (SELECT id FROM users WHERE username = :u)",
    "DELETE FROM automatic_lookup_runs WHERE user_id = (SELECT id FROM users WHERE username = :u)",
    "DELETE FROM automatic_lookups WHERE user_id = (SELECT id FROM users WHERE username = :u)",
    "DELETE FROM lookups WHERE user_id = (SELECT id FROM users WHERE username = :u)",
)
_TABLES = ("automatic_notices", "automatic_lookup_runs", "automatic_lookups", "lookups")


def _empty(engine: Engine) -> None:
    with engine.begin() as conn:
        for table, cleanup in zip(_TABLES, _CLEANUP, strict=True):
            # Sin política de DELETE: se quita un momento solo para limpiar.
            conn.execute(text(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY"))
            conn.execute(text(cleanup), {"u": USERNAME})
            conn.execute(text(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM audit_log WHERE user_id = :u"), {"u": USERNAME})
        conn.execute(text("DELETE FROM users WHERE username = :u"), {"u": USERNAME})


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


@pytest.fixture
def owner(sync_engine: Engine) -> AuthUser:
    with sync_engine.begin() as conn:
        user_id = conn.execute(
            text(
                "INSERT INTO users (username, display_name, email, created_by) "
                "VALUES (:u, 'Prueba', 'prueba@ejemplo.test', 'prueba') RETURNING id"
            ),
            {"u": USERNAME},
        ).scalar_one()
    return AuthUser(int(user_id), USERNAME, "Prueba", Role.USER)


@pytest.fixture
async def api_engine(settings: Settings, sync_engine: Engine) -> AsyncIterator[AsyncEngine]:
    engine = create_api_engine(settings.database_url(test=True))
    yield engine
    await engine.dispose()


async def test_se_crea_corre_a_su_hora_y_deja_historial_y_aviso(
    settings: Settings, api_engine: AsyncEngine, owner: AuthUser, sync_engine: Engine
) -> None:
    # Respuestas grabadas: nada sale a la red ni a las compañías.
    offline = settings.model_copy(update={"source_mode": "fixture"})
    lookup = RunLookup(
        build_lookup_source(offline), PostgresLookupLog(api_engine), FakeLimiter(), FakeClock()
    )
    manage = ManageAutomaticLookups(PostgresAutomaticLookups(api_engine), lambda: CREATED_AT)
    with as_user(owner):
        created = await manage.create(owner, None, FORM)
    # La base pone active_since = now() (la hora real); para la hora fija de
    # la prueba se adelanta a esa mañana.
    with sync_engine.begin() as conn:
        conn.execute(
            text("UPDATE automatic_lookups SET active_since = :since WHERE id = :id"),
            {"since": CREATED_AT, "id": created.stored.lookup_id},
        )
    at_three = datetime(2026, 12, 1, 15, 1, tzinfo=MEXICO_CITY)
    clock = RunAutomaticLookups(
        PostgresAutomaticRuns(api_engine), lookup, ScopeSwitch(), lambda: at_three, None
    )

    await asyncio.gather(*await clock.tick())
    again = await clock.tick()

    with as_user(owner):
        [item] = (await manage.mine(owner)).items
        history = await PostgresLookupHistory(api_engine).mine(HistoryQuery(), 10)
        [run] = await manage.runs(created.stored.lookup_id)
    with sync_engine.connect() as conn:
        [notice] = conn.execute(
            text(
                "SELECT destination, subject, html_body, status FROM automatic_notices "
                "WHERE run_id = :run"
            ),
            {"run": run.run_id},
        ).all()
    assert again == []
    assert item.stored.last_run is not None
    assert item.stored.last_run.status is RunStatus.FOUND
    assert run.lookup_id == history[0].lookup_id
    assert history[0].automatic is True
    assert history[0].query == TEST_NUMBER
    assert history[0].result is not None
    assert history[0].result.lat is not None
    destination, subject, html_body, status = notice
    assert destination == "prueba@ejemplo.test"
    assert subject == "Búsqueda automática: 55 •••• 0001 · Exitoso"
    assert status == "pending"
    assert TEST_NUMBER not in subject + html_body
    assert str(history[0].result.lat) not in html_body


async def test_cada_30_minutos_corre_sus_horas_y_ninguna_mas(
    settings: Settings, api_engine: AsyncEngine, owner: AuthUser, sync_engine: Engine
) -> None:
    # Cada 30 minutos desde las 15:00, dos veces, del 1 al 7 (ADR-0006).
    offline = settings.model_copy(update={"source_mode": "fixture"})
    lookup = RunLookup(
        build_lookup_source(offline), PostgresLookupLog(api_engine), FakeLimiter(), FakeClock()
    )
    manage = ManageAutomaticLookups(PostgresAutomaticLookups(api_engine), lambda: CREATED_AT)
    form = replace(
        FORM,
        times=(),
        notify_email=False,
        mode=ScheduleMode.INTERVAL,
        interval=IntervalRequest(900, 30, count=2),
        starts_on=date(2026, 12, 1),
    )
    with as_user(owner):
        created = await manage.create(owner, None, form)
    with sync_engine.begin() as conn:
        conn.execute(
            text("UPDATE automatic_lookups SET active_since = :since WHERE id = :id"),
            {"since": CREATED_AT, "id": created.stored.lookup_id},
        )
    runs = PostgresAutomaticRuns(api_engine)
    launched: list[int] = []
    for hour, minute in ((15, 1), (15, 31), (16, 1)):
        moment = datetime(2026, 12, 1, hour, minute, tzinfo=MEXICO_CITY)

        # Una función con el momento fijo (mypy no infiere el tipo de una
        # lambda con valor por omisión).
        def now(at: datetime = moment) -> datetime:
            return at

        clock = RunAutomaticLookups(runs, lookup, ScopeSwitch(), now, None)
        tasks = await clock.tick()
        launched.append(len(tasks))
        await asyncio.gather(*tasks)

    with as_user(owner):
        done = await manage.runs(created.stored.lookup_id)
    assert created.stored.draft.interval is not None
    assert created.stored.draft.interval.offsets() == (900, 930)
    assert launched == [1, 1, 0]
    assert [(f"{run.slot:%H:%M}", run.status) for run in done] == [
        ("15:30", RunStatus.FOUND),
        ("15:00", RunStatus.FOUND),
    ]


async def test_la_corrida_manda_el_reporte_pdf_a_sus_correos(
    settings: Settings, api_engine: AsyncEngine, owner: AuthUser, sync_engine: Engine
) -> None:
    # El PDF es el de «Generar reporte» (WeasyPrint de verdad); el buzón es
    # falso: ningún correo sale.
    offline = settings.model_copy(update={"source_mode": "fixture"})
    lookup = RunLookup(
        build_lookup_source(offline), PostgresLookupLog(api_engine), FakeLimiter(), FakeClock()
    )
    manage = ManageAutomaticLookups(PostgresAutomaticLookups(api_engine), lambda: CREATED_AT)
    form = replace(FORM, notify_email=False, report_emails=("equipo@ejemplo.test",))
    with as_user(owner):
        created = await manage.create(owner, None, form)
    with sync_engine.begin() as conn:
        conn.execute(
            text("UPDATE automatic_lookups SET active_since = :since WHERE id = :id"),
            {"since": CREATED_AT, "id": created.stored.lookup_id},
        )
    reports = GenerateReports(
        cases=PostgresCases(api_engine),
        store=PostgresReports(api_engine),
        device_cache=PostgresDeviceCache(api_engine),
        tac_directory=PostgresTacDirectory(api_engine),
        documents=ReportRenderer(),
        clock=lambda: datetime.now(UTC),
    )
    runs = PostgresAutomaticRuns(api_engine)
    sender = FakeMailSender()
    scope = ScopeSwitch()
    at_three = datetime(2026, 12, 1, 15, 1, tzinfo=MEXICO_CITY)
    clock = RunAutomaticLookups(
        runs,
        lookup,
        scope,
        lambda: at_three,
        None,
        reports=SendAutomaticReports(runs, GeneratedAutomaticReport(reports), sender, scope),
    )

    await asyncio.gather(*await clock.tick())

    [mail] = sender.sent
    assert mail.to == "equipo@ejemplo.test"
    assert mail.subject == "Reporte 55 •••• 0001 · corrida 01/12/2026, 15:00 (CDMX)"
    # Benji, 13/12/2026: el reporte en PDF y en HTML.
    pdf, html = mail.attachments
    assert pdf.content.startswith(b"%PDF")
    assert pdf.filename.endswith(".pdf")
    assert html.content.lstrip().lower().startswith(b"<!doctype html")
    assert html.filename.endswith(".html")
    assert TEST_NUMBER not in pdf.filename + html.filename + mail.subject + mail.html_body
    with sync_engine.connect() as conn:
        actions = list(
            conn.execute(
                text("SELECT action FROM audit_log WHERE user_id = :u ORDER BY id"),
                {"u": USERNAME},
            ).scalars()
        )
    assert "report.lookup_generated" in actions
