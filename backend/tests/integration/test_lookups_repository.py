"""Bitácora de consultas y freno por persona contra PostgreSQL y Redis de pruebas.

Revisa que un usuario normal registre su consulta (aunque no la pueda leer),
que el superusuario sí la lea, que el modo dev (persona con id 0) quede a
nombre de su usuario, y que el freno corte pasado el tope.
"""

from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from redis.asyncio import Redis
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.cache.redis_lookup_limiter import WINDOW_SECONDS, RedisLookupLimiter
from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.lookups_repository import PostgresLookupLog
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.domain.lookup import (
    LookupEntry,
    LookupSource,
    LookupStatus,
    SourceRecord,
    normalize,
)

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
ANA = "prueba-consultas-ana"
QUERY = "REF-PRUEBA-REPO"


def _empty(engine: Engine) -> None:
    with engine.begin() as conn:
        # La tabla no deja borrar (RLS forzada sin política de DELETE); se
        # quita un momento solo para limpiar la base de pruebas.
        conn.execute(text("ALTER TABLE lookups NO FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM lookups WHERE query LIKE 'REF-PRUEBA-%'"))
        conn.execute(text("ALTER TABLE lookups FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM users WHERE username = :a"), {"a": ANA})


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
def ana(sync_engine: Engine) -> AuthUser:
    with sync_engine.begin() as conn:
        user_id = conn.execute(
            text(
                "INSERT INTO users (username, display_name, created_by) "
                "VALUES (:a, 'Ana Consultas', 'prueba') RETURNING id"
            ),
            {"a": ANA},
        ).scalar_one()
    return AuthUser(int(user_id), ANA, "Ana Consultas", Role.USER)


@pytest.fixture
async def api_engine(settings: Settings, sync_engine: Engine) -> AsyncIterator[AsyncEngine]:
    engine = create_api_engine(settings.database_url(test=True))
    yield engine
    await engine.dispose()


def _entry(user: AuthUser, status: LookupStatus, record: SourceRecord | None) -> LookupEntry:
    location = normalize(QUERY, LookupSource.B, record) if record else None
    return LookupEntry(
        user=user,
        source=LookupSource.B,
        query=QUERY,
        status=status,
        result=location,
        duration_ms=42,
        via_gateway=True,
        client_ip="198.51.100.20",
    )


def _rows(engine: Engine) -> list[dict[str, object]]:
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT l.id, u.username, l.source, l.query, l.status, l.result, "
                "l.duration_ms, l.via_gateway, host(l.client_ip) AS ip "
                "FROM lookups l JOIN users u ON u.id = l.user_id "
                "WHERE l.query = :q ORDER BY l.id"
            ),
            {"q": QUERY},
        )
        return [dict(row) for row in rows.mappings()]


async def test_un_usuario_normal_registra_su_consulta_y_no_la_puede_leer(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)
    record = SourceRecord(imei="350000000000009", lat="19.4", lng="-99.1")

    with as_user(ana):
        lookup_id = await log.record(_entry(ana, LookupStatus.FOUND, record))
        async with api_engine.connect() as conn:
            visibles = (await conn.execute(text("SELECT count(*) FROM lookups"))).scalar_one()

    assert visibles == 0
    [row] = _rows(sync_engine)
    assert row["id"] == lookup_id
    assert row["username"] == ANA
    assert row["source"] == "fuente_b"
    assert row["status"] == "found"
    assert row["duration_ms"] == 42
    assert row["via_gateway"] is True
    assert row["ip"] == "198.51.100.20"
    result = row["result"]
    assert isinstance(result, dict)
    assert (result["lat"], result["lng"]) == (19.4, -99.1)
    assert result["imei"] == "350000000000009"


async def test_sin_coordenadas_la_bitacora_guarda_null_y_no_cero(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)

    with as_user(ana):
        await log.record(
            _entry(ana, LookupStatus.FOUND_WITHOUT_COORDINATES, SourceRecord(lat=0, lng=0))
        )

    [row] = _rows(sync_engine)
    result = row["result"]
    assert isinstance(result, dict)
    assert (result["lat"], result["lng"]) == (None, None)
    assert row["status"] == "found_without_coordinates"


async def test_el_superusuario_lee_la_bitacora(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)
    benji = AuthUser(0, "benji", "Benjamin", Role.SUPERUSER)

    with as_user(ana):
        await log.record(_entry(ana, LookupStatus.NOT_FOUND, None))
    with as_user(benji):
        async with api_engine.connect() as conn:
            visibles = (
                await conn.execute(
                    text("SELECT count(*) FROM lookups WHERE query = :q"), {"q": QUERY}
                )
            ).scalar_one()

    assert visibles == 1
    assert _rows(sync_engine)[0]["result"] is None


async def test_en_modo_dev_queda_a_nombre_de_su_usuario(
    api_engine: AsyncEngine, sync_engine: Engine
) -> None:
    # dev_user() tiene id 0, que no existe en users.
    dev = AuthUser(0, "benji", "Benji", Role.SUPERUSER)

    with as_user(dev):
        await PostgresLookupLog(api_engine).record(_entry(dev, LookupStatus.NOT_FOUND, None))

    assert [row["username"] for row in _rows(sync_engine)] == ["benji"]


async def test_el_freno_corta_pasado_el_tope_y_es_por_persona(test_redis: Redis) -> None:
    await test_redis.delete("localizador:consultas:prueba-ana", "localizador:consultas:prueba-pepe")
    limiter = RedisLookupLimiter(test_redis, max_per_minute=2)

    answers = [await limiter.allow("prueba-ana") for _ in range(3)]
    other = await limiter.allow("prueba-pepe")
    ttl = await test_redis.ttl("localizador:consultas:prueba-ana")

    assert answers == [True, True, False]
    assert other is True
    assert 0 < ttl <= WINDOW_SECONDS
    await test_redis.delete("localizador:consultas:prueba-ana", "localizador:consultas:prueba-pepe")
