"""Bitácora de consultas y freno por persona contra PostgreSQL y Redis de pruebas.

Revisa que un usuario normal registre su consulta y lea solo las suyas
(migración 0004), que el superusuario lea la bitácora completa pero en su
historial vea solo las propias, que el modo dev (persona con id 0) quede a
nombre de su usuario, y que el freno corte pasado el tope.
"""

from collections.abc import AsyncIterator, Iterator
from dataclasses import replace
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from redis.asyncio import Redis
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.cache.redis_lookup_limiter import WINDOW_SECONDS, RedisLookupLimiter
from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.lookup_history_repository import PostgresLookupHistory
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
from app.domain.lookup_history import HistoryOutcome, HistoryQuery

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
ANA = "prueba-consultas-ana"
PEPE = "prueba-consultas-pepe"
QUERY = "REF-PRUEBA-REPO"


def _empty(engine: Engine) -> None:
    with engine.begin() as conn:
        # La tabla no deja borrar (RLS forzada sin política de DELETE); se
        # quita un momento solo para limpiar la base de pruebas.
        conn.execute(text("ALTER TABLE lookups NO FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM lookups WHERE query LIKE 'REF-PRUEBA-%'"))
        conn.execute(text("ALTER TABLE lookups FORCE ROW LEVEL SECURITY"))
        conn.execute(text("DELETE FROM users WHERE username IN (:a, :p)"), {"a": ANA, "p": PEPE})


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
def pepe(sync_engine: Engine) -> AuthUser:
    with sync_engine.begin() as conn:
        user_id = conn.execute(
            text(
                "INSERT INTO users (username, display_name, created_by) "
                "VALUES (:p, 'Pepe Consultas', 'prueba') RETURNING id"
            ),
            {"p": PEPE},
        ).scalar_one()
    return AuthUser(int(user_id), PEPE, "Pepe Consultas", Role.USER)


@pytest.fixture
async def api_engine(settings: Settings, sync_engine: Engine) -> AsyncIterator[AsyncEngine]:
    engine = create_api_engine(settings.database_url(test=True))
    yield engine
    await engine.dispose()


def _entry(
    user: AuthUser, status: LookupStatus, record: SourceRecord | None, query: str = QUERY
) -> LookupEntry:
    location = normalize(query, LookupSource.B, record) if record else None
    return LookupEntry(
        user=user,
        source=LookupSource.B,
        query=query,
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


async def test_un_usuario_normal_registra_su_consulta_y_solo_lee_las_suyas(
    api_engine: AsyncEngine, sync_engine: Engine, ana: AuthUser, pepe: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)
    record = SourceRecord(imei="350000000000009", lat="19.4", lng="-99.1")

    with as_user(pepe):
        await log.record(_entry(pepe, LookupStatus.NOT_FOUND, None))
    with as_user(ana):
        lookup_id = await log.record(_entry(ana, LookupStatus.FOUND, record))
        async with api_engine.connect() as conn:
            # Sin filtro: la seguridad por filas sola deja ver solo la propia.
            visibles = (await conn.execute(text("SELECT id FROM lookups"))).scalars().all()

    assert visibles == [lookup_id]
    row = next(row for row in _rows(sync_engine) if row["id"] == lookup_id)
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


async def test_el_historial_trae_solo_las_propias_de_la_mas_nueva_a_la_mas_vieja(
    api_engine: AsyncEngine, ana: AuthUser, pepe: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)
    history = PostgresLookupHistory(api_engine)
    with as_user(pepe):
        await log.record(_entry(pepe, LookupStatus.FOUND, SourceRecord(lat="20", lng="-103")))
    with as_user(ana):
        first = await log.record(_entry(ana, LookupStatus.NOT_FOUND, None))
        second = await log.record(
            _entry(ana, LookupStatus.FOUND, SourceRecord(lat="19.4", lng="-99.1", cell_id="7"))
        )
        items = await history.mine(HistoryQuery(), 10)
    with as_user(pepe):
        of_pepe = await history.mine(HistoryQuery(), 10)

    assert [item.lookup_id for item in items] == [second, first]
    newest = items[0]
    assert newest.status is LookupStatus.FOUND
    assert newest.result is not None
    assert (newest.result.lat, newest.result.lng, newest.result.cell_id) == (19.4, -99.1, "7")
    assert newest.duration_ms == 42
    assert items[1].result is None
    assert len(of_pepe) == 1
    assert of_pepe[0].lookup_id not in {first, second}


async def test_el_historial_marca_las_consultas_de_una_busqueda_automatica(
    api_engine: AsyncEngine, ana: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)
    automatic = replace(_entry(ana, LookupStatus.NOT_FOUND, None), automatic_lookup_id=7)
    with as_user(ana):
        by_hand = await log.record(_entry(ana, LookupStatus.NOT_FOUND, None))
        by_clock = await log.record(automatic)
        items = await PostgresLookupHistory(api_engine).mine(HistoryQuery(), 10)

    marks = {item.lookup_id: item.automatic for item in items}
    assert marks == {by_hand: False, by_clock: True}


async def test_el_historial_filtra_por_ubicacion_y_pagina_por_cursor(
    api_engine: AsyncEngine, ana: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)
    history = PostgresLookupHistory(api_engine)
    point = SourceRecord(lat="19.4", lng="-99.1")
    with as_user(ana):
        ids = [
            await log.record(_entry(ana, LookupStatus.FOUND, point)),
            await log.record(_entry(ana, LookupStatus.SOURCE_ERROR, None)),
            await log.record(_entry(ana, LookupStatus.FOUND, point)),
        ]
        located = await history.mine(HistoryQuery(located=True), 10)
        older = await history.mine(HistoryQuery(before=ids[2]), 10)

    assert [item.lookup_id for item in located] == [ids[2], ids[0]]
    assert [item.lookup_id for item in older] == [ids[1], ids[0]]


async def test_el_buscador_solo_mira_los_digitos_y_pagina_con_el_filtro(
    api_engine: AsyncEngine, ana: AuthUser, pepe: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)
    history = PostgresLookupHistory(api_engine)
    # Todas empiezan con «REF-PRUEBA-» para que la limpieza las borre.
    dashed, plain = "REF-PRUEBA-55-1234-5678", "REF-PRUEBA-5560000001"
    with as_user(pepe):
        await log.record(_entry(pepe, LookupStatus.NOT_FOUND, None, dashed))
    with as_user(ana):
        ids = [
            await log.record(_entry(ana, LookupStatus.NOT_FOUND, None, dashed)),
            await log.record(_entry(ana, LookupStatus.NOT_FOUND, None, plain)),
            await log.record(_entry(ana, LookupStatus.NOT_FOUND, None, dashed)),
        ]
        # «5512» cruza el guion: se compara contra los dígitos del número.
        found = await history.mine(HistoryQuery(digits="5512"), 10)
        older = await history.mine(HistoryQuery(digits="5512", before=ids[2]), 10)
        none = await history.mine(HistoryQuery(digits="999"), 10)

    assert [item.lookup_id for item in found] == [ids[2], ids[0]]
    assert [item.lookup_id for item in older] == [ids[0]]
    assert none == []


async def test_el_superusuario_en_su_historial_ve_solo_las_suyas(
    api_engine: AsyncEngine, ana: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)
    benji = AuthUser(0, "benji", "Benjamin", Role.SUPERUSER)
    with as_user(ana):
        of_ana = await log.record(_entry(ana, LookupStatus.NOT_FOUND, None))
    with as_user(benji):
        mine = await log.record(_entry(benji, LookupStatus.NOT_FOUND, None))
        items = await PostgresLookupHistory(api_engine).mine(HistoryQuery(), 200)

    ids = {item.lookup_id for item in items}
    assert mine in ids
    assert of_ana not in ids


async def test_sin_persona_el_historial_queda_vacio(api_engine: AsyncEngine, ana: AuthUser) -> None:
    with as_user(ana):
        await PostgresLookupLog(api_engine).record(_entry(ana, LookupStatus.NOT_FOUND, None))

    # Fuera de una petición la conexión es «anonymous»: no hay app_user_id().
    assert await PostgresLookupHistory(api_engine).mine(HistoryQuery(), 10) == []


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


async def test_el_historial_filtra_por_compania_y_resultado_y_pagina_con_el_filtro(
    api_engine: AsyncEngine, ana: AuthUser
) -> None:
    log = PostgresLookupLog(api_engine)
    history = PostgresLookupHistory(api_engine)
    point = SourceRecord(lat="19.4", lng="-99.1")
    with as_user(ana):
        ids = [
            await log.record(_entry(ana, LookupStatus.FOUND, point)),
            await log.record(replace(_entry(ana, LookupStatus.FOUND, None), source=LookupSource.A)),
            await log.record(_entry(ana, LookupStatus.NOT_FOUND, None)),
            await log.record(_entry(ana, LookupStatus.CANCELLED, None)),
            await log.record(_entry(ana, LookupStatus.FOUND, point)),
        ]
        altan = await history.mine(HistoryQuery(source=LookupSource.B), 10)
        telcel = await history.mine(HistoryQuery(source=LookupSource.A), 10)
        failed = await history.mine(HistoryQuery(outcome=HistoryOutcome.FAILURE), 10)
        ok_altan = await history.mine(
            HistoryQuery(source=LookupSource.B, outcome=HistoryOutcome.SUCCESS), 10
        )
        ok_older = await history.mine(
            HistoryQuery(source=LookupSource.B, outcome=HistoryOutcome.SUCCESS, before=ids[4]), 10
        )

    assert [item.lookup_id for item in altan] == [ids[4], ids[3], ids[2], ids[0]]
    assert [item.lookup_id for item in telcel] == [ids[1]]
    assert [item.lookup_id for item in failed] == [ids[3], ids[2]]
    assert [item.lookup_id for item in ok_altan] == [ids[4], ids[0]]
    assert [item.lookup_id for item in ok_older] == [ids[0]]
