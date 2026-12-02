"""La lista TAC y las fichas del equipo en PostgreSQL (migración 0007).

- ``PostgresTacDirectory`` implementa ``TacDirectoryPort`` sobre
  ``device_tacs`` y ``device_tac_lists``. Cambiar la lista es borrar e
  insertar en **una sola transacción**: mientras tanto, las consultas siguen
  viendo la lista anterior completa.
- ``PostgresDeviceCache`` implementa ``DeviceCachePort`` sobre
  ``device_profiles``: una ficha por TAC, con su foto en bytes.

Ninguna tabla tiene seguridad por filas (no hay datos de personas), así que
el contexto de la petición (``access_scope``) no cambia nada aquí.

No hace: no decide cuándo cargar ni cuándo una ficha es vieja
(``LookUpDevice``).
"""

import json
from collections.abc import Sequence
from dataclasses import replace as with_changes
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain.devices import (
    DeviceImage,
    DeviceProfile,
    ImageCredit,
    SourceRef,
    SpecItem,
    SpecSection,
    TacEntry,
)

# Renglones por INSERT al cargar la lista: con 5 000, los ~275 000 TAC entran
# en unos 55 viajes a la base (medido: pocos segundos).
_BATCH = 5_000
# El único renglón de device_tac_lists (migración 0007).
_LIST_ROW_ID = 1

_FIND_TAC = text(
    "SELECT tac, brand, name, model_code, year, variant FROM device_tacs WHERE tac = :tac"
)
_LOADED_AT = text("SELECT loaded_at FROM device_tac_lists WHERE id = :id")
_DELETE_TACS = text("DELETE FROM device_tacs")
_INSERT_TACS = text(
    """
    INSERT INTO device_tacs (tac, brand, name, model_code, year, variant)
    SELECT * FROM unnest(
        CAST(:tacs AS text[]), CAST(:brands AS text[]), CAST(:names AS text[]),
        CAST(:codes AS text[]), CAST(:years AS smallint[]), CAST(:variants AS text[])
    )
    """
)
_SAVE_LIST = text(
    """
    INSERT INTO device_tac_lists (id, loaded_at, entries) VALUES (:id, :loaded_at, :entries)
    ON CONFLICT (id) DO UPDATE SET loaded_at = EXCLUDED.loaded_at, entries = EXCLUDED.entries
    """
)
_GET_PROFILE = text(
    """
    SELECT id, tac, found, brand, name, model_code, year, variant, sections, sources,
           image_credit, image IS NOT NULL AS has_image, fetched_at
    FROM device_profiles WHERE tac = :tac
    """
)
_SAVE_PROFILE = text(
    """
    INSERT INTO device_profiles (tac, found, brand, name, model_code, year, variant, sections,
                                 sources, image, image_type, image_credit, fetched_at)
    VALUES (:tac, :found, :brand, :name, :model_code, :year, :variant, CAST(:sections AS jsonb),
            CAST(:sources AS jsonb), :image, :image_type, CAST(:image_credit AS jsonb),
            :fetched_at)
    ON CONFLICT (tac) DO UPDATE SET
        found = EXCLUDED.found, brand = EXCLUDED.brand, name = EXCLUDED.name,
        model_code = EXCLUDED.model_code, year = EXCLUDED.year, variant = EXCLUDED.variant,
        sections = EXCLUDED.sections, sources = EXCLUDED.sources, image = EXCLUDED.image,
        image_type = EXCLUDED.image_type, image_credit = EXCLUDED.image_credit,
        fetched_at = EXCLUDED.fetched_at
    RETURNING id
    """
)
_GET_IMAGE = text(
    "SELECT image, image_type FROM device_profiles WHERE id = :id AND image IS NOT NULL"
)


class PostgresTacDirectory:
    """``TacDirectoryPort`` sobre ``device_tacs``.

    Args:
        engine: Engine de la API.
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def find(self, tac: str) -> TacEntry | None:
        """Ver ``TacDirectoryPort.find``."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(_FIND_TAC, {"tac": tac})).mappings().first()
        if row is None:
            return None
        return TacEntry(
            tac=row["tac"],
            brand=row["brand"],
            name=row["name"],
            model_code=row["model_code"],
            year=row["year"],
            variant=row["variant"],
        )

    async def loaded_at(self) -> datetime | None:
        """Ver ``TacDirectoryPort.loaded_at``."""
        async with self._engine.connect() as conn:
            value = (await conn.execute(_LOADED_AT, {"id": _LIST_ROW_ID})).scalar_one_or_none()
        return value if isinstance(value, datetime) else None

    async def replace(self, entries: Sequence[TacEntry], loaded_at: datetime) -> int:
        """Ver ``TacDirectoryPort.replace``."""
        async with self._engine.begin() as conn:
            await conn.execute(_DELETE_TACS)
            for start in range(0, len(entries), _BATCH):
                batch = entries[start : start + _BATCH]
                await conn.execute(
                    _INSERT_TACS,
                    {
                        "tacs": [entry.tac for entry in batch],
                        "brands": [entry.brand for entry in batch],
                        "names": [entry.name for entry in batch],
                        "codes": [entry.model_code for entry in batch],
                        "years": [entry.year for entry in batch],
                        "variants": [entry.variant for entry in batch],
                    },
                )
            await conn.execute(
                _SAVE_LIST, {"id": _LIST_ROW_ID, "loaded_at": loaded_at, "entries": len(entries)}
            )
        return len(entries)


class PostgresDeviceCache:
    """``DeviceCachePort`` sobre ``device_profiles``.

    Args:
        engine: Engine de la API.
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def get(self, tac: str) -> DeviceProfile | None:
        """Ver ``DeviceCachePort.get``."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(_GET_PROFILE, {"tac": tac})).mappings().first()
        return _profile(row) if row is not None else None

    async def save(self, profile: DeviceProfile, image: DeviceImage | None) -> DeviceProfile:
        """Ver ``DeviceCachePort.save``."""
        async with self._engine.begin() as conn:
            profile_id = (
                await conn.execute(
                    _SAVE_PROFILE,
                    {
                        "tac": profile.tac,
                        "found": profile.found,
                        "brand": profile.brand,
                        "name": profile.name,
                        "model_code": profile.model_code,
                        "year": profile.year,
                        "variant": profile.variant,
                        "sections": json.dumps(_sections_json(profile.sections)),
                        "sources": json.dumps(_sources_json(profile.sources)),
                        "image": image.content if image else None,
                        "image_type": image.media_type if image else None,
                        "image_credit": json.dumps(_credit_json(profile.image_credit))
                        if image and profile.image_credit
                        else None,
                        "fetched_at": profile.fetched_at,
                    },
                )
            ).scalar_one()
        return with_changes(
            profile,
            image_credit=profile.image_credit if image else None,
            has_image=image is not None,
            profile_id=int(profile_id),
        )

    async def image(self, profile_id: int) -> DeviceImage | None:
        """Ver ``DeviceCachePort.image``."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(_GET_IMAGE, {"id": profile_id})).first()
        if row is None:
            return None
        return DeviceImage(content=bytes(row[0]), media_type=str(row[1]))


def _sections_json(sections: tuple[SpecSection, ...]) -> list[dict[str, Any]]:
    return [
        {"title": section.title, "items": [[item.label, item.value] for item in section.items]}
        for section in sections
    ]


def _sources_json(sources: tuple[SourceRef, ...]) -> list[dict[str, str | None]]:
    return [{"name": source.name, "url": source.url} for source in sources]


def _credit_json(credit: ImageCredit | None) -> dict[str, str | None] | None:
    if credit is None:
        return None
    return {"author": credit.author, "license": credit.license, "url": credit.url}


def _profile(row: Any) -> DeviceProfile:
    sections = tuple(
        SpecSection(
            str(section["title"]),
            tuple(SpecItem(str(label), str(value)) for label, value in section["items"]),
        )
        for section in row["sections"] or []
    )
    sources = tuple(
        SourceRef(str(source["name"]), source.get("url")) for source in row["sources"] or []
    )
    credit = row["image_credit"]
    return DeviceProfile(
        tac=row["tac"],
        found=row["found"],
        fetched_at=row["fetched_at"],
        brand=row["brand"],
        name=row["name"],
        model_code=row["model_code"],
        year=row["year"],
        variant=row["variant"],
        sections=sections,
        sources=sources,
        image_credit=ImageCredit(credit.get("author"), credit.get("license"), credit.get("url"))
        if isinstance(credit, dict)
        else None,
        has_image=bool(row["has_image"]),
        profile_id=int(row["id"]),
    )
