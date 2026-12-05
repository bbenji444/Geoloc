"""Lo que el reporte lee y escribe, contra el PostgreSQL de pruebas (ADR-0005).

Revisa que la consulta suelta solo se lea si es propia (ni el superusuario
lee la de otra persona) y que la generación del reporte quede en
``audit_log`` con quién, qué y en qué formato. Solo números de prueba y
coordenadas ficticias alrededor del Zócalo.
"""

import json
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.reports_repository import PostgresReports
from app.application.audit import Actor, AuditEntry
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.domain.lookup import LookupSource, LookupStatus

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
ANA = "prueba-reportes-ana"
JEFE = "prueba-reportes-jefe"
NUMBER = "5550006666"
IMEI = "35000011123456"
AT = datetime(2026, 12, 1, 15, 0, tzinfo=UTC)


def _empty(engine: Engine) -> None:
    names = {"a": ANA, "j": JEFE}
    with engine.begin() as conn:
        # Sin política de DELETE: se quita un momento para limpiar.
        conn.execute(text("ALTER TABLE lookups NO FORCE ROW LEVEL SECURITY"))
        conn.execute(
            text(
                "DELETE FROM lookups WHERE user_id IN "
                "(SELECT id FROM users WHERE username IN (:a, :j))"
            ),
            names,
        )
        conn.execute(text("ALTER TABLE lookups FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM audit_log WHERE user_id IN (:a, :j)"), names)
        conn.execute(text("DELETE FROM users WHERE username IN (:a, :j)"), names)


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


def _lookup(engine: Engine, user: AuthUser) -> int:
    result = {
        "lat": 19.4326,
        "lng": -99.1332,
        "radius_m": 900,
        "cell_id": "2001",
        "lac": "1201",
        "mcc": "334",
        "mnc": "020",
        "imei": IMEI,
        "device_model": "Ejemplo X1",
    }
    with engine.begin() as conn:
        return int(
            conn.execute(
                text(
                    "INSERT INTO lookups (user_id, source, query, status, result, duration_ms, "
                    "via_gateway, created_at) VALUES (:u, 'fuente_a', :q, 'found', "
                    "CAST(:r AS jsonb), 5, false, :at) RETURNING id"
                ),
                {"u": user.user_id, "q": NUMBER, "r": json.dumps(result), "at": AT},
            ).scalar_one()
        )


@pytest.fixture
async def api_engine(settings: Settings, sync_engine: Engine) -> AsyncIterator[AsyncEngine]:
    engine = create_api_engine(settings.database_url(test=True))
    yield engine
    await engine.dispose()


async def test_la_consulta_solo_se_lee_si_es_propia(
    api_engine: AsyncEngine, sync_engine: Engine
) -> None:
    ana = _user(sync_engine, ANA, Role.USER)
    jefe = _user(sync_engine, JEFE, Role.SUPERUSER)
    lookup_id = _lookup(sync_engine, ana)
    store = PostgresReports(api_engine)

    with as_user(ana):
        own = await store.lookup(lookup_id)
        missing = await store.lookup(lookup_id + 100_000)
    with as_user(jefe):
        foreign = await store.lookup(lookup_id)

    assert own is not None
    assert own.query == NUMBER
    assert own.source is LookupSource.A
    assert own.status is LookupStatus.FOUND
    assert own.result is not None
    assert own.result.imei == IMEI
    assert own.result.lac == "1201"
    assert own.automatic is False
    assert missing is None
    # Ni el superusuario lee aquí la consulta de otra persona.
    assert foreign is None


async def test_el_reporte_queda_en_la_bitacora(
    api_engine: AsyncEngine, sync_engine: Engine
) -> None:
    ana = _user(sync_engine, ANA, Role.USER)
    store = PostgresReports(api_engine)
    audit = AuditEntry(
        Actor(ana.username, "198.51.100.7"),
        "report.case_generated",
        {"formato": "pdf", "nombre": "Robo en Coyoacán", "numeros": 2},
    )

    with as_user(ana):
        await store.record(audit, "case", 7)

    with sync_engine.connect() as conn:
        row = (
            conn.execute(
                text(
                    "SELECT action, entity_type, entity_id, payload, host(ip) AS ip "
                    "FROM audit_log WHERE user_id = :u"
                ),
                {"u": ANA},
            )
            .mappings()
            .one()
        )
    assert row["action"] == "report.case_generated"
    assert (row["entity_type"], row["entity_id"]) == ("case", "7")
    assert row["payload"] == {"formato": "pdf", "nombre": "Robo en Coyoacán", "numeros": 2}
    assert row["ip"] == "198.51.100.7"
