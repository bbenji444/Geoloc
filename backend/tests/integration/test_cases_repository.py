"""Carpetas de casos contra el PostgreSQL de pruebas (migración 0006).

Revisa la seguridad por filas (cada quien las suyas; el superusuario ve las de
todos pero no las cambia), los números, las consultas que cuentan para el
caso, el trayecto y el seguimiento. Solo números de prueba y coordenadas
ficticias alrededor del Zócalo.
"""

import json
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.cases_repository import PostgresCases
from app.application.audit import Actor, AuditEntry
from app.application.ports.cases import LookupLinks
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.domain.cases import CaseDraft, CaseStatus

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
ANA = "prueba-casos-ana"
PEPE = "prueba-casos-pepe"
JEFE = "prueba-casos-jefe"
NAMES = (ANA, PEPE, JEFE)
NUMBER = "5550000001"
OTHER = "5550000004"
DRAFT = CaseDraft("Robo en Centro", "Notas del caso")

# Las tablas que llenan las pruebas, en el orden en que se pueden vaciar.
_CLEANUP_TABLES = ("case_lookups", "case_numbers", "cases", "automatic_lookups", "lookups")
_CLEANUP = {
    table: text(
        f"DELETE FROM {table} WHERE user_id IN "  # noqa: S608 — nombres fijos de esta prueba.
        "(SELECT id FROM users WHERE username IN (:a, :p, :j))"
    )
    for table in _CLEANUP_TABLES
}


def _empty(engine: Engine) -> None:
    names = {"a": ANA, "p": PEPE, "j": JEFE}
    with engine.begin() as conn:
        for table, cleanup in _CLEANUP.items():
            # Sin política de DELETE (o solo las propias): se quita un momento
            # para limpiar lo que dejaron las pruebas.
            conn.execute(text(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY"))
            conn.execute(cleanup, names)
            conn.execute(text(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM audit_log WHERE user_id IN (:a, :p, :j)"), names)
        conn.execute(text("DELETE FROM users WHERE username IN (:a, :p, :j)"), names)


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


def _user(engine: Engine, username: str, role: Role) -> AuthUser:
    with engine.begin() as conn:
        user_id = conn.execute(
            text(
                "INSERT INTO users (username, display_name, role, created_by) "
                "VALUES (:u, :u, :r, 'prueba') RETURNING id"
            ),
            {"u": username, "r": role.value},
        ).scalar_one()
    return AuthUser(int(user_id), username, username, role)


@pytest.fixture
def ana(sync_engine: Engine) -> AuthUser:
    return _user(sync_engine, ANA, Role.USER)


@pytest.fixture
def pepe(sync_engine: Engine) -> AuthUser:
    return _user(sync_engine, PEPE, Role.USER)


@pytest.fixture
def jefe(sync_engine: Engine) -> AuthUser:
    return _user(sync_engine, JEFE, Role.SUPERUSER)


@pytest.fixture
async def api_engine(settings: Settings, sync_engine: Engine) -> AsyncIterator[AsyncEngine]:
    engine = create_api_engine(settings.database_url(test=True))
    yield engine
    await engine.dispose()


def _audit(user: AuthUser, action: str = "case.created") -> AuditEntry:
    return AuditEntry(Actor(user.username, "198.51.100.7"), action, {"nombre": "Robo"})


def _lookup(
    engine: Engine,
    user: AuthUser,
    query: str,
    at: datetime,
    *,
    lat: float | None,
    status: str = "found",
) -> int:
    result = (
        {"lat": lat, "lng": -99.1332, "radius_m": 900, "cell_id": "2001"}
        if status in {"found", "found_without_coordinates"}
        else None
    )
    if result is not None and lat is None:
        result = {"cell_id": "2001"}
    with engine.begin() as conn:
        return int(
            conn.execute(
                text(
                    "INSERT INTO lookups (user_id, source, query, status, result, duration_ms, "
                    "via_gateway, created_at) VALUES (:u, 'fuente_a', :q, :s, "
                    "CAST(:r AS jsonb), 5, false, :at) RETURNING id"
                ),
                {
                    "u": user.user_id,
                    "q": query,
                    "s": status,
                    "r": json.dumps(result) if result else None,
                    "at": at,
                },
            ).scalar_one()
        )


async def test_cada_quien_ve_y_cambia_solo_las_suyas_y_el_jefe_solo_lee(
    api_engine: AsyncEngine, ana: AuthUser, pepe: AuthUser, jefe: AuthUser
) -> None:
    store = PostgresCases(api_engine)
    with as_user(ana):
        anas = await store.create_case(DRAFT, _audit(ana))
    with as_user(pepe):
        pepes = await store.create_case(CaseDraft("Fraude", ""), _audit(pepe))
        pepe_sees = [item.case_id for item in await store.list_cases()]
        pepe_gets_anas = await store.get_case(anas)
        pepe_changes = await store.update_case(anas, CaseDraft("Mía", ""), _audit(pepe))
        pepe_adds = await store.add_number(anas, NUMBER, "", LookupLinks(), _audit(pepe))
        pepe_deletes = await store.delete_case(anas, _audit(pepe))
    with as_user(jefe):
        jefe_sees = {item.case_id: item for item in await store.list_cases()}
        jefe_changes = await store.update_case(anas, CaseDraft("Del jefe", ""), _audit(jefe))
        jefe_adds = await store.add_number(anas, NUMBER, "", LookupLinks(), _audit(jefe))

    assert pepe_sees == [pepes]
    assert pepe_gets_anas is None
    assert (pepe_changes, pepe_adds, pepe_deletes) == (False, False, False)
    assert {anas, pepes} <= jefe_sees.keys()
    assert jefe_sees[anas].own is False
    # El superusuario ve quién la creó; los demás no leen ``users``.
    assert jefe_sees[anas].owner_username == ANA
    assert (jefe_changes, jefe_adds) == (False, False)


async def test_cerrar_reabrir_y_borrar(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    store = PostgresCases(api_engine)
    with as_user(ana):
        case_id = await store.create_case(DRAFT, _audit(ana))
        closed_ok = await store.update_case(
            case_id, CaseDraft("Robo", "", CaseStatus.CLOSED), _audit(ana, "case.closed")
        )
        closed = await store.get_case(case_id)
        await store.update_case(case_id, CaseDraft("Robo", ""), _audit(ana, "case.reopened"))
        reopened = await store.get_case(case_id)
        own = (await store.list_cases())[0]
        deleted = await store.delete_case(case_id, _audit(ana, "case.deleted"))
        after = await store.list_cases()

    assert closed_ok is True
    assert closed is not None
    assert closed.summary.status is CaseStatus.CLOSED
    assert closed.summary.closed_at is not None
    assert reopened is not None
    assert reopened.summary.closed_at is None
    assert own.own is True
    # Sin acceso a ``users``: el dueño queda en blanco, pero ``own`` lo dice.
    assert own.owner_username is None
    assert deleted is True
    assert after == []
    with sync_engine.connect() as conn:
        actions = conn.execute(
            text("SELECT action FROM audit_log WHERE user_id = :u ORDER BY id"), {"u": ANA}
        ).scalars()
        assert list(actions) == ["case.created", "case.closed", "case.reopened", "case.deleted"]


async def test_numeros_consultas_ligadas_y_trayecto(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser, pepe: AuthUser, jefe: AuthUser
) -> None:
    store = PostgresCases(api_engine)
    now = datetime.now(UTC)
    old = _lookup(sync_engine, ana, "55 5000 0001", now - timedelta(days=3), lat=19.430)
    _lookup(sync_engine, ana, "5550000001", now - timedelta(days=2), lat=19.431)
    _lookup(sync_engine, ana, OTHER, now - timedelta(days=1), lat=19.432)
    peps = _lookup(sync_engine, pepe, NUMBER, now - timedelta(days=1), lat=19.433)
    with as_user(ana):
        case_id = await store.create_case(DRAFT, _audit(ana))
        # La consulta de hace 3 días se liga a mano; la de Pepe no se puede.
        await store.add_number(case_id, NUMBER, "Sospechoso", LookupLinks((old,)), _audit(ana))
        await store.add_number(case_id, NUMBER, "", LookupLinks((peps,)), _audit(ana))
    # Después de agregarlo: cuentan solas (también sin coordenadas y con error).
    later = datetime.now(UTC) + timedelta(seconds=1)
    _lookup(sync_engine, ana, NUMBER, later, lat=None, status="found_without_coordinates")
    _lookup(sync_engine, ana, NUMBER, later + timedelta(minutes=10), lat=19.435)
    _lookup(sync_engine, ana, NUMBER, later + timedelta(minutes=20), lat=None, status="cancelled")
    _lookup(sync_engine, ana, NUMBER, later + timedelta(minutes=30), lat=None, status="not_found")

    with as_user(ana):
        detail = await store.get_case(case_id)
        case_track = await store.track(case_id, NUMBER, include_all=False)
        full_track = await store.track(case_id, NUMBER, include_all=True)
        missing = await store.track(case_id, OTHER, include_all=True)
    with as_user(jefe):
        jefe_track = await store.track(case_id, NUMBER, include_all=False)
    with as_user(pepe):
        pepe_track = await store.track(case_id, NUMBER, include_all=True)

    assert detail is not None
    entry = detail.numbers[0]
    assert (entry.query, entry.label) == (NUMBER, "Sospechoso")
    # La ligada a mano y las 3 de después (sin la cancelada).
    assert entry.linked == 4
    assert case_track is not None
    assert [point.status.value for point in case_track] == [
        "found",
        "found_without_coordinates",
        "found",
        "not_found",
    ]
    assert case_track[0].lookup_id == old
    assert case_track[0].radius_m == 900
    assert case_track[1].lat is None
    assert all(point.in_case for point in case_track)
    assert full_track is not None
    assert len(full_track) == 5
    assert full_track[1].in_case is False
    assert missing is None
    assert jefe_track == case_track
    assert pepe_track is None


async def test_el_historial_propio_para_agregar_numero_y_ligar_varias(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser, pepe: AuthUser, jefe: AuthUser
) -> None:
    store = PostgresCases(api_engine)
    now = datetime.now(UTC)
    first = _lookup(sync_engine, ana, "+52 55 5000 0001", now - timedelta(days=3), lat=19.430)
    second = _lookup(
        sync_engine, ana, NUMBER, now - timedelta(days=2), lat=None, status="not_found"
    )
    third = _lookup(sync_engine, ana, NUMBER, now - timedelta(days=1), lat=19.432)
    _lookup(sync_engine, ana, NUMBER, now - timedelta(hours=1), lat=None, status="cancelled")
    _lookup(sync_engine, ana, OTHER, now - timedelta(hours=2), lat=19.433)
    # De Pepe: nunca sale en el historial de Ana ni se liga a su carpeta.
    _lookup(sync_engine, pepe, "5550000009", now - timedelta(hours=3), lat=19.434)
    peps_same = _lookup(sync_engine, pepe, NUMBER, now - timedelta(hours=4), lat=19.435)

    with as_user(ana):
        case_id = await store.create_case(DRAFT, _audit(ana))
        suggested = await store.history_numbers(case_id, "5550", 8)
        narrowed = await store.history_numbers(case_id, "555000000", 8)
        page = await store.history_lookups(case_id, NUMBER, None, 2)
        rest = await store.history_lookups(case_id, NUMBER, page[-1].lookup_id, 2)
        # Liga dos de antes (y una de Pepe que se ignora) sin «todas».
        chosen = LookupLinks((first, third, peps_same))
        await store.add_number(case_id, NUMBER, "Víctima", chosen, _audit(ana))
        after = await store.history_lookups(case_id, NUMBER, None, 10)
        in_case = await store.history_numbers(case_id, "55500000", 8)
        detail = await store.get_case(case_id)
        await store.add_number(case_id, NUMBER, "", LookupLinks(every=True), _audit(ana))
        everything = await store.get_case(case_id)
    with as_user(jefe):
        jefe_sees = await store.history_numbers(case_id, "55", 8)

    # Por el último uso, con cuántas tiene y cuántas con coordenadas (sin la cancelada).
    assert [(item.query, item.lookups, item.located) for item in suggested] == [
        (OTHER, 1, 1),
        (NUMBER, 3, 2),
    ]
    assert [item.query for item in narrowed] == [OTHER, NUMBER]
    assert all(item.in_case is False for item in suggested)
    assert [point.lookup_id for point in page] == [third, second]
    assert [point.lookup_id for point in rest] == [first]
    assert page[1].lat is None
    assert {point.lookup_id: point.in_case for point in after} == {
        third: True,
        second: False,
        first: True,
    }
    assert [item.in_case for item in in_case if item.query == NUMBER] == [True]
    assert detail is not None
    assert detail.numbers[0].linked == 2
    assert everything is not None
    assert everything.numbers[0].linked == 3
    # El superusuario no ve aquí los números de otras personas.
    assert jefe_sees == []


async def test_el_historial_se_filtra_por_ubicacion_y_todas_respeta_el_filtro(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    store = PostgresCases(api_engine)
    now = datetime.now(UTC)
    first = _lookup(sync_engine, ana, NUMBER, now - timedelta(days=3), lat=19.430)
    blind = _lookup(
        sync_engine,
        ana,
        NUMBER,
        now - timedelta(days=2),
        lat=None,
        status="found_without_coordinates",
    )
    missing = _lookup(
        sync_engine, ana, NUMBER, now - timedelta(days=1), lat=None, status="not_found"
    )
    third = _lookup(sync_engine, ana, NUMBER, now - timedelta(hours=5), lat=19.432)
    # Otro número sin ninguna ubicación: no sale con «Con ubicación».
    _lookup(sync_engine, ana, OTHER, now - timedelta(hours=2), lat=None, status="not_found")

    with as_user(ana):
        case_id = await store.create_case(DRAFT, _audit(ana))
        located = await store.history_lookups(case_id, NUMBER, None, 1, located=True)
        located_rest = await store.history_lookups(
            case_id, NUMBER, located[-1].lookup_id, 10, located=True
        )
        without = await store.history_lookups(case_id, NUMBER, None, 10, located=False)
        every = await store.history_lookups(case_id, NUMBER, None, 10)
        numbers_located = await store.history_numbers(case_id, "5550", 8, located=True)
        numbers_without = await store.history_numbers(case_id, "5550", 8, located=False)
        # «Todas» con el filtro «Con ubicación»: solo las dos que traen coordenadas.
        await store.add_number(
            case_id, NUMBER, "", LookupLinks(every=True, located=True), _audit(ana)
        )
        after = await store.history_lookups(case_id, NUMBER, None, 10)

    # La página con filtro no sale vacía: el filtro va en la base.
    assert [point.lookup_id for point in located] == [third]
    assert [point.lookup_id for point in located_rest] == [first]
    assert [point.lookup_id for point in without] == [missing, blind]
    assert [point.lookup_id for point in every] == [third, missing, blind, first]
    assert [item.query for item in numbers_located] == [NUMBER]
    # Las cuentas son de todas sus consultas, aunque se filtre.
    assert [(item.lookups, item.located) for item in numbers_located] == [(4, 2)]
    assert [item.query for item in numbers_without] == [OTHER, NUMBER]
    assert {point.lookup_id: point.in_case for point in after} == {
        third: True,
        missing: False,
        blind: False,
        first: True,
    }


async def test_el_trayecto_va_en_orden_de_hora_aunque_los_ids_no(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    store = PostgresCases(api_engine)
    with as_user(ana):
        case_id = await store.create_case(DRAFT, _audit(ana))
        await store.add_number(case_id, NUMBER, "", LookupLinks(), _audit(ana))
    later = datetime.now(UTC) + timedelta(seconds=1)
    # Se guarda primero la más nueva (por ejemplo, una carga de consultas viejas).
    newest = _lookup(sync_engine, ana, NUMBER, later + timedelta(hours=2), lat=19.436)
    oldest = _lookup(sync_engine, ana, NUMBER, later, lat=19.434)

    with as_user(ana):
        track = await store.track(case_id, NUMBER, include_all=False)

    assert track is not None
    assert [point.lookup_id for point in track] == [oldest, newest]


async def test_quitar_un_numero_y_su_seguimiento(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    store = PostgresCases(api_engine)
    with sync_engine.begin() as conn:
        automatic_id = conn.execute(
            text(
                "INSERT INTO automatic_lookups (user_id, source, query, times, ends_on) "
                "VALUES (:u, 'fuente_a', :q, '{540,600}', current_date + 7) RETURNING id"
            ),
            {"u": ana.user_id, "q": NUMBER},
        ).scalar_one()
    with as_user(ana):
        case_id = await store.create_case(DRAFT, _audit(ana))
        await store.add_number(case_id, NUMBER, "", LookupLinks(), _audit(ana))
        followed = await store.set_follow(case_id, NUMBER, automatic_id, _audit(ana))
        not_there = await store.set_follow(case_id, OTHER, automatic_id, _audit(ana))
        detail = await store.get_case(case_id)
        removed = await store.remove_number(case_id, NUMBER, _audit(ana))
        again = await store.remove_number(case_id, NUMBER, _audit(ana))
        after = await store.get_case(case_id)

    assert (followed, not_there) == (True, False)
    assert detail is not None
    follow = detail.numbers[0].follow
    assert follow is not None
    assert (follow.automatic_lookup_id, follow.times, follow.is_active) == (
        automatic_id,
        (540, 600),
        True,
    )
    assert (removed, again) == (True, False)
    assert after is not None
    assert after.numbers == ()
    assert after.summary.numbers == ()


async def test_una_automatica_pausada_se_ve_y_una_borrada_no_deja_rastro(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    # Benji, 04/12/2026: borró la automática y el número seguía diciendo
    # «Seguimiento en pausa».
    store = PostgresCases(api_engine)
    with sync_engine.begin() as conn:
        automatic_id = conn.execute(
            text(
                "INSERT INTO automatic_lookups (user_id, source, query, times, ends_on) "
                "VALUES (:u, 'fuente_a', :q, '{540}', current_date + 7) RETURNING id"
            ),
            {"u": ana.user_id, "q": NUMBER},
        ).scalar_one()
    with as_user(ana):
        case_id = await store.create_case(DRAFT, _audit(ana))
        await store.add_number(case_id, NUMBER, "", LookupLinks(), _audit(ana))
        await store.set_follow(case_id, NUMBER, automatic_id, _audit(ana))
    with sync_engine.begin() as conn:
        conn.execute(
            text("UPDATE automatic_lookups SET is_active = false WHERE id = :id"),
            {"id": automatic_id},
        )
    with as_user(ana):
        paused = await store.get_case(case_id)
    # Como la borra «Automáticas» (``PostgresAutomaticLookups.delete``).
    with sync_engine.begin() as conn:
        conn.execute(
            text("UPDATE automatic_lookups SET deleted_at = now() WHERE id = :id"),
            {"id": automatic_id},
        )
    with as_user(ana):
        deleted = await store.get_case(case_id)

    assert paused is not None
    assert paused.numbers[0].follow is not None
    assert paused.numbers[0].follow.is_active is False
    assert deleted is not None
    assert deleted.numbers[0].follow is None


async def test_cambiar_la_etiqueta_de_un_numero_solo_la_duena(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser, pepe: AuthUser, jefe: AuthUser
) -> None:
    store = PostgresCases(api_engine)
    with as_user(ana):
        case_id = await store.create_case(DRAFT, _audit(ana))
        await store.add_number(case_id, NUMBER, "Sospechoso 1", LookupLinks(), _audit(ana))
        renamed = await store.set_label(
            case_id, NUMBER, "Demo — Galaxy S23", _audit(ana, "case.number_renamed")
        )
        not_there = await store.set_label(case_id, OTHER, "Otro", _audit(ana))
    with as_user(pepe):
        pepe_renames = await store.set_label(case_id, NUMBER, "De Pepe", _audit(pepe))
    with as_user(jefe):
        jefe_renames = await store.set_label(case_id, NUMBER, "Del jefe", _audit(jefe))
    with as_user(ana):
        detail = await store.get_case(case_id)

    assert (renamed, not_there, pepe_renames, jefe_renames) == (True, False, False, False)
    assert detail is not None
    assert detail.numbers[0].label == "Demo — Galaxy S23"
    with sync_engine.begin() as conn:
        actions = conn.execute(
            text(
                "SELECT count(*) FROM audit_log WHERE action = 'case.number_renamed' "
                "AND entity_id = :id"
            ),
            {"id": str(case_id)},
        ).scalar_one()
    assert actions == 1


def test_la_base_vuelve_a_revisar_numero_estado_y_nombre(
    sync_engine: Engine, ana: AuthUser
) -> None:
    with sync_engine.connect() as conn:
        # Como la API a nombre de Ana: solo así la deja escribir la política.
        conn.execute(text("SELECT set_config('app.role', 'user', true)"))
        conn.execute(text("SELECT set_config('app.username', :u, true)"), {"u": ANA})
        case_id = conn.execute(
            text("INSERT INTO cases (user_id, name) VALUES (:u, 'Caso') RETURNING id"),
            {"u": ana.user_id},
        ).scalar_one()
        bad = [
            ("INSERT INTO cases (user_id, name, status) VALUES (:u, 'x', 'archived')", "status"),
            ("INSERT INTO cases (user_id, name) VALUES (:u, '  ')", "name_length"),
            (
                "INSERT INTO case_numbers (case_id, user_id, query) "
                "VALUES (:c, :u, '55 5000 0001')",
                "query_digits",
            ),
        ]
        for statement, constraint in bad:
            with pytest.raises(IntegrityError, match=constraint), conn.begin_nested():
                conn.execute(text(statement), {"u": ana.user_id, "c": case_id})
        conn.rollback()
