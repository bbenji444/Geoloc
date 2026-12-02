"""La lista TAC y las fichas del equipo contra el PostgreSQL de pruebas (migración 0007).

Revisa que cambiar la lista la reemplace completa, que la ficha se guarde y
se reemplace por TAC (conservando su id, que es el de la foto) y que la foto
se lea por ese id, con el engine de la API y una persona normal (las tablas
no tienen seguridad por filas).
"""

from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.device_repository import PostgresDeviceCache, PostgresTacDirectory
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.domain.devices import (
    DeviceImage,
    DeviceProfile,
    ImageCredit,
    SourceRef,
    SpecItem,
    SpecSection,
    TacEntry,
)

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
NOW = datetime(2026, 12, 1, 18, 0, tzinfo=UTC)
# Una persona normal cualquiera: las tablas no dependen de quién pregunta.
ANYONE = AuthUser(0, "prueba-equipos", "Prueba Equipos", Role.USER)
S25 = TacEntry("35194922", "SAMSUNG", "SAMSUNG GALAXY S25 ULTRA", "SM-S938B", 2025)
IPHONE = TacEntry("35104463", "APPLE", "APPLE IPHONE 13", "A2633", 2021, "Global")
PHOTO = DeviceImage(b"\xff\xd8\xff foto", "image/jpeg")


def _empty(engine: Engine) -> None:
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM device_profiles"))
        conn.execute(text("DELETE FROM device_tacs"))
        conn.execute(text("DELETE FROM device_tac_lists"))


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
async def api_engine(settings: Settings, sync_engine: Engine) -> AsyncIterator[AsyncEngine]:
    engine = create_api_engine(settings.database_url(test=True))
    yield engine
    await engine.dispose()


async def test_la_lista_tac_se_reemplaza_completa(api_engine: AsyncEngine) -> None:
    directory = PostgresTacDirectory(api_engine)
    with as_user(ANYONE):
        assert await directory.loaded_at() is None
        assert await directory.replace([S25, IPHONE], NOW) == 2
        assert await directory.find(S25.tac) == S25
        assert await directory.find(IPHONE.tac) == IPHONE
        assert await directory.loaded_at() == NOW
        later = NOW + timedelta(days=30)
        await directory.replace([IPHONE], later)
        assert await directory.find(S25.tac) is None
        assert await directory.loaded_at() == later


async def test_carga_muchos_tac_de_una_vez(api_engine: AsyncEngine) -> None:
    many = [TacEntry(f"{35000000 + i:08d}", "MARCA", f"MODELO {i}") for i in range(12_345)]
    directory = PostgresTacDirectory(api_engine)
    with as_user(ANYONE):
        assert await directory.replace(many, NOW) == len(many)
        assert await directory.find("35012344") == many[-1]


async def test_la_ficha_se_guarda_y_se_reemplaza_por_tac(api_engine: AsyncEngine) -> None:
    cache = PostgresDeviceCache(api_engine)
    profile = DeviceProfile(
        tac=S25.tac,
        found=True,
        fetched_at=NOW,
        brand="Samsung",
        name="Samsung Galaxy S25 Ultra",
        model_code="SM-S938B",
        year=2025,
        sections=(SpecSection("Batería", (SpecItem("Batería", "Li-ion 5000 mAh"),)),),
        sources=(SourceRef("Wikipedia", "https://en.wikipedia.org/wiki/Samsung_Galaxy_S25"),),
        image_credit=ImageCredit("Alvis Jean", "CC BY-SA 4.0", None),
    )
    with as_user(ANYONE):
        saved = await cache.save(profile, PHOTO)
        assert saved.profile_id is not None
        assert saved.has_image
        assert await cache.get(S25.tac) == saved
        assert await cache.image(saved.profile_id) == PHOTO
        # Al reemplazarla sin foto conserva su id y ya no tiene foto.
        again = await cache.save(profile, None)
        assert again.profile_id == saved.profile_id
        assert not again.has_image
        assert again.image_credit is None
        assert await cache.image(saved.profile_id) is None
        stored = await cache.get(S25.tac)
        assert stored is not None
        assert stored.image_credit is None
        assert stored.sections == profile.sections


async def test_un_tac_desconocido_tambien_se_guarda(api_engine: AsyncEngine) -> None:
    cache = PostgresDeviceCache(api_engine)
    with as_user(ANYONE):
        saved = await cache.save(DeviceProfile(tac="99000000", found=False, fetched_at=NOW), None)
        stored = await cache.get("99000000")
    assert stored == saved
    assert stored is not None
    assert not stored.found
    assert await cache.get("98000000") is None
