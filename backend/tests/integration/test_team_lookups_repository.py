"""Las búsquedas de todos contra el PostgreSQL de pruebas (``localizador_test``).

Revisa con la seguridad por filas de verdad (migraciones 0001 y 0004):

- el superusuario ve las consultas de las demás personas, con su nombre, y
  los filtros (persona, estado, compañía, días, número y origen) y el
  resumen funcionan en SQL;
- la revisión queda en ``audit_log`` con quién, desde dónde y los filtros;
- un usuario normal, aunque llegue al repositorio sin pasar por el caso de
  uso, solo ve sus propias consultas: la base no le da las de otro.
"""

from collections.abc import AsyncIterator, Iterator
from datetime import date
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.lookups_repository import PostgresLookupLog
from app.adapters.persistence.team_lookups_repository import PostgresTeamLookups
from app.application.clock import MEXICO_CITY
from app.application.use_cases.team_lookups import ACTION_VIEWED, ReadTeamLookups
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.domain.lookup import LookupEntry, LookupSource, LookupStatus, SourceRecord, normalize
from app.domain.team_lookups import LookupOrigin, TeamLookupFilters

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
ANA = "prueba-equipo-ana"
PEPE = "prueba-equipo-pepe"
JEFA = "prueba-equipo-jefa"
# Números simulados (los únicos que se usan fuera de producción).
FOUND_PHONE = "5550000001"
FAILED_PHONE = "5560000001"
IP = "198.51.100.7"


def _empty(engine: Engine) -> None:
    with engine.begin() as conn:
        # La tabla no deja borrar (RLS forzada sin política de DELETE); se
        # quita un momento solo para limpiar la base de pruebas.
        conn.execute(text("ALTER TABLE lookups NO FORCE ROW LEVEL SECURITY"))
        conn.execute(
            text(
                "DELETE FROM lookups WHERE user_id IN "
                "(SELECT id FROM users WHERE username IN (:a, :p, :j))"
            ),
            {"a": ANA, "p": PEPE, "j": JEFA},
        )
        conn.execute(text("ALTER TABLE lookups FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM audit_log WHERE user_id = :j"), {"j": JEFA})
        conn.execute(
            text("DELETE FROM users WHERE username IN (:a, :p, :j)"),
            {"a": ANA, "p": PEPE, "j": JEFA},
        )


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


def _person(engine: Engine, username: str, name: str, role: Role) -> AuthUser:
    with engine.begin() as conn:
        user_id = conn.execute(
            text(
                "INSERT INTO users (username, display_name, role, created_by) "
                "VALUES (:u, :n, :r, 'prueba') RETURNING id"
            ),
            {"u": username, "n": name, "r": role.value},
        ).scalar_one()
    return AuthUser(int(user_id), username, name, role)


@pytest.fixture
def people(sync_engine: Engine) -> tuple[AuthUser, AuthUser, AuthUser]:
    return (
        _person(sync_engine, ANA, "Ana Equipo", Role.USER),
        _person(sync_engine, PEPE, "Pepe Equipo", Role.USER),
        _person(sync_engine, JEFA, "Jefa Equipo", Role.SUPERUSER),
    )


@pytest.fixture
async def api_engine(settings: Settings, sync_engine: Engine) -> AsyncIterator[AsyncEngine]:
    engine = create_api_engine(settings.database_url(test=True))
    yield engine
    await engine.dispose()


def _entry(
    user: AuthUser, status: LookupStatus, query: str, source: LookupSource = LookupSource.A
) -> LookupEntry:
    record = SourceRecord(lat="19.4326", lng="-99.1332") if status is LookupStatus.FOUND else None
    return LookupEntry(
        user=user,
        source=source,
        query=query,
        status=status,
        result=normalize(query, source, record) if record else None,
        duration_ms=1500,
        via_gateway=False,
        client_ip=IP,
    )


async def _seed(api_engine: AsyncEngine, ana: AuthUser, pepe: AuthUser) -> dict[str, int]:
    log = PostgresLookupLog(api_engine)
    ids: dict[str, int] = {}
    with as_user(ana):
        ids["ana_found"] = await log.record(_entry(ana, LookupStatus.FOUND, FOUND_PHONE))
    with as_user(pepe):
        ids["pepe_error"] = await log.record(
            _entry(pepe, LookupStatus.SOURCE_ERROR, FAILED_PHONE, LookupSource.B)
        )
        ids["pepe_found"] = await log.record(_entry(pepe, LookupStatus.FOUND, FOUND_PHONE))
    return ids


def _mine(people: tuple[AuthUser, ...]) -> set[int]:
    return {p.user_id for p in people}


async def test_el_superusuario_ve_las_de_todos_con_filtros_y_resumen(
    api_engine: AsyncEngine, people: tuple[AuthUser, AuthUser, AuthUser]
) -> None:
    ana, pepe, jefa = people
    ids = await _seed(api_engine, ana, pepe)
    store = PostgresTeamLookups(api_engine)
    window = TeamLookupFilters().window(MEXICO_CITY)

    with as_user(jefa):
        everyone = [
            r
            for r in await store.rows(TeamLookupFilters(), window, None, 200)
            if r.user_id in _mine(people)
        ]
        only_pepe = await store.rows(TeamLookupFilters(user_id=pepe.user_id), window, None, 10)
        errors = await store.rows(
            TeamLookupFilters(user_id=pepe.user_id, statuses=(LookupStatus.SOURCE_ERROR,)),
            window,
            None,
            10,
        )
        by_number = await store.rows(
            TeamLookupFilters(user_id=ana.user_id, digits="0000001", source=LookupSource.A),
            window,
            None,
            10,
        )
        automatic = await store.rows(
            TeamLookupFilters(user_id=ana.user_id, origin=LookupOrigin.AUTOMATIC),
            window,
            None,
            10,
        )
        page_two = await store.rows(
            TeamLookupFilters(user_id=pepe.user_id), window, ids["pepe_found"], 10
        )
        summary = [
            s
            for s in await store.summary(TeamLookupFilters(), window)
            if s.user_id in _mine(people)
        ]

    assert [r.record.lookup_id for r in everyone] == [
        ids["pepe_found"],
        ids["pepe_error"],
        ids["ana_found"],
    ]
    newest = everyone[0]
    assert (newest.username, newest.display_name, newest.via_gateway) == (
        PEPE,
        "Pepe Equipo",
        False,
    )
    assert newest.record.result is not None
    assert newest.record.result.lat == pytest.approx(19.4326)
    assert [r.record.lookup_id for r in only_pepe] == [ids["pepe_found"], ids["pepe_error"]]
    assert [r.record.query for r in errors] == [FAILED_PHONE]
    assert [r.record.lookup_id for r in by_number] == [ids["ana_found"]]
    assert automatic == []
    assert [r.record.lookup_id for r in page_two] == [ids["pepe_error"]]
    totals = {s.username: (s.total, s.found, s.errors, s.success_rate) for s in summary}
    assert totals == {ANA: (1, 1, 0, 1.0), PEPE: (2, 1, 1, 0.5)}


async def test_los_dias_se_cuentan_en_hora_de_la_ciudad_de_mexico(
    api_engine: AsyncEngine,
    sync_engine: Engine,
    people: tuple[AuthUser, AuthUser, AuthUser],
) -> None:
    ana, pepe, jefa = people
    ids = await _seed(api_engine, ana, pepe)
    with sync_engine.begin() as conn:
        # 1 de diciembre a las 05:00 UTC = 30 de noviembre, 23:00 en CDMX.
        conn.execute(text("ALTER TABLE lookups NO FORCE ROW LEVEL SECURITY"))
        conn.execute(
            text("UPDATE lookups SET created_at = '2026-12-01T05:00:00Z' WHERE id = :id"),
            {"id": ids["ana_found"]},
        )
        conn.execute(text("ALTER TABLE lookups FORCE ROW LEVEL SECURITY"))
    store = PostgresTeamLookups(api_engine)
    november = TeamLookupFilters(
        user_id=ana.user_id, date_from=date(2026, 11, 30), date_to=date(2026, 11, 30)
    )
    december = TeamLookupFilters(
        user_id=ana.user_id, date_from=date(2026, 12, 1), date_to=date(2026, 12, 1)
    )

    with as_user(jefa):
        in_november = await store.rows(november, november.window(MEXICO_CITY), None, 10)
        in_december = await store.rows(december, december.window(MEXICO_CITY), None, 10)

    assert [r.record.lookup_id for r in in_november] == [ids["ana_found"]]
    assert in_december == []


async def test_la_revision_queda_en_la_bitacora_de_auditoria(
    api_engine: AsyncEngine,
    sync_engine: Engine,
    people: tuple[AuthUser, AuthUser, AuthUser],
) -> None:
    ana, pepe, jefa = people
    await _seed(api_engine, ana, pepe)
    reader = ReadTeamLookups(PostgresTeamLookups(api_engine))

    with as_user(jefa):
        page = await reader.page(jefa, TeamLookupFilters(user_id=pepe.user_id, digits="556"), ip=IP)

    assert [r.username for r in page.items] == [PEPE]
    with sync_engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT action, entity_type, entity_id, payload, host(ip) AS ip "
                "FROM audit_log WHERE user_id = :j"
            ),
            {"j": JEFA},
        ).mappings()
        [row] = list(rows)
    assert (row["action"], row["entity_type"], row["entity_id"], row["ip"]) == (
        ACTION_VIEWED,
        "lookups",
        str(pepe.user_id),
        IP,
    )
    assert row["payload"] == {"persona": pepe.user_id, "numero": "556"}


async def test_un_usuario_normal_nunca_ve_las_de_otro_aunque_llegue_al_repositorio(
    api_engine: AsyncEngine, people: tuple[AuthUser, AuthUser, AuthUser]
) -> None:
    ana, pepe, _ = people
    ids = await _seed(api_engine, ana, pepe)
    store = PostgresTeamLookups(api_engine)
    window = TeamLookupFilters().window(MEXICO_CITY)

    with as_user(ana):
        visible = await store.rows(TeamLookupFilters(), window, None, 200)
        asked_for_pepe = await store.rows(TeamLookupFilters(user_id=pepe.user_id), window, None, 10)
        summary = await store.summary(TeamLookupFilters(), window)

    # La base sola lo impide: de ``lookups`` solo lee las suyas
    # (lookups_read_own) y ``users`` no la lee (solo el superusuario), así
    # que la unión con el nombre no le deja ni una fila de otra persona.
    assert ids["pepe_found"] not in {r.record.lookup_id for r in visible}
    assert all(r.user_id == ana.user_id for r in visible)
    assert asked_for_pepe == []
    assert all(s.user_id == ana.user_id for s in summary)
