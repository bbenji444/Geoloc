"""La carpeta «Demo final» contra el PostgreSQL de pruebas (``scripts/demo_final.py``).

Revisa que el comando deje 3 números con sus 8 consultas con coordenadas
(sus 8 geos, todas del 01/12/2026), que al correrlo otra vez reuse la carpeta
y las consultas (idempotente), que no toque otra carpeta de la misma persona
y que, al rehacerla, deje el número que la persona agregó a mano a la carpeta.
"""

from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.automatic_lookups_repository import PostgresAutomaticLookups
from app.adapters.persistence.cases_repository import PostgresCases
from app.application.use_cases.automatic_lookups import ManageAutomaticLookups
from app.application.use_cases.cases import CaseForm, ManageCases
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.domain.cases import TrackPeriod
from scripts.demo_final import DEMO_CASE_NAME, DEMO_DAY, DEMO_NUMBERS, build_demo_case

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
FIXTURES = BACKEND_DIR / "tests" / "fixtures" / "sources"
OWNER = "prueba-demo-final"
STOPS = 8
DURATION_MS = 30_000
_TABLES = ("case_lookups", "case_numbers", "cases", "lookups")
# El número que la persona agrega a mano (uno simulado que no es de la demo).
OWN_NUMBER, OWN_LABEL = "5550000004", "YO"


def _empty(engine: Engine) -> None:
    with engine.begin() as conn:
        for table in _TABLES:
            # Sin política de DELETE: se quita un momento para limpiar.
            conn.execute(text(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY"))
            conn.execute(
                text(
                    f"DELETE FROM {table} WHERE user_id IN "  # noqa: S608 — nombres fijos.
                    "(SELECT id FROM users WHERE username = :u)"
                ),
                {"u": OWNER},
            )
            conn.execute(text(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM audit_log WHERE user_id = :u"), {"u": OWNER})
        conn.execute(text("DELETE FROM users WHERE username = :u"), {"u": OWNER})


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
                "INSERT INTO users (username, display_name, role, created_by) "
                "VALUES (:u, :u, 'user', 'prueba') RETURNING id"
            ),
            {"u": OWNER},
        ).scalar_one()
    return AuthUser(int(user_id), OWNER, OWNER, Role.USER)


@pytest.fixture
async def api_engine(settings: Settings, sync_engine: Engine) -> AsyncIterator[AsyncEngine]:
    engine = create_api_engine(settings.database_url(test=True))
    yield engine
    await engine.dispose()


def _cases(engine: AsyncEngine) -> ManageCases:
    automatic = ManageAutomaticLookups(PostgresAutomaticLookups(engine), lambda: datetime.now(UTC))
    return ManageCases(PostgresCases(engine), automatic)


def _lookups(engine: Engine, owner: AuthUser) -> int:
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE lookups NO FORCE ROW LEVEL SECURITY"))
        total = conn.execute(
            text("SELECT count(*) FROM lookups WHERE user_id = :u"), {"u": owner.user_id}
        ).scalar_one()
        conn.execute(text("ALTER TABLE lookups FORCE ROW LEVEL SECURITY"))
    return int(total)


async def test_arma_la_carpeta_y_al_repetirla_no_duplica_ni_toca_otras(
    api_engine: AsyncEngine, sync_engine: Engine, owner: AuthUser
) -> None:
    cases = _cases(api_engine)
    with as_user(owner):
        other = await cases.create(owner, None, CaseForm("Otra carpeta", "No se toca"))
        before = await cases.add_number(
            owner, None, other.summary.case_id, "5550000001", label="Otro"
        )

    first = await build_demo_case(api_engine, owner, FIXTURES, duration_ms=DURATION_MS)
    again = await build_demo_case(api_engine, owner, FIXTURES, duration_ms=DURATION_MS)

    assert again == first
    assert _lookups(sync_engine, owner) == STOPS * len(DEMO_NUMBERS)
    with as_user(owner):
        listed = [case for case in await cases.visible() if case.draft.name == DEMO_CASE_NAME]
        detail = await cases.get(first)
        tracks = [await cases.track(first, number.query) for number in DEMO_NUMBERS]
        # El día de la demo en la Ciudad de México trae las mismas 8.
        days = [
            await cases.track(first, number.query, TrackPeriod(DEMO_DAY, DEMO_DAY))
            for number in DEMO_NUMBERS
        ]
        untouched = await cases.get(before.summary.case_id)
    assert len(listed) == 1
    assert [(n.query, n.label, n.geos) for n in detail.numbers] == [
        (number.query, number.label, STOPS) for number in DEMO_NUMBERS
    ]
    for number, entry in zip(DEMO_NUMBERS, detail.numbers, strict=True):
        times = number.stop_times()
        assert (entry.first_at, entry.last_at) == (times[0], times[-1])
    for number, track, day in zip(DEMO_NUMBERS, tracks, days, strict=True):
        assert [point.at for point in track.points] == list(number.stop_times())
        assert all(point.lat is not None and point.lng is not None for point in track.points)
        assert track.truncated is False
        assert day.points == track.points
    assert untouched == before


async def test_al_rehacerla_deja_el_numero_que_la_persona_agrego_a_mano(
    api_engine: AsyncEngine, owner: AuthUser
) -> None:
    cases = _cases(api_engine)
    first = await build_demo_case(api_engine, owner, FIXTURES, duration_ms=DURATION_MS)
    with as_user(owner):
        await cases.add_number(owner, None, first, OWN_NUMBER, label=OWN_LABEL)

    again = await build_demo_case(api_engine, owner, FIXTURES, duration_ms=DURATION_MS)

    with as_user(owner):
        detail = await cases.get(again)
    assert again == first
    assert [(n.query, n.label) for n in detail.numbers] == [
        *((number.query, number.label) for number in DEMO_NUMBERS),
        (OWN_NUMBER, OWN_LABEL),
    ]
