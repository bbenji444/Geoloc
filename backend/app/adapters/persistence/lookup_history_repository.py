"""Lectura de las consultas propias (``lookups``) para el historial de la pantalla.

Implementa ``LookupHistoryPort``. Pagina por cursor sobre ``id`` (crece con
el tiempo), nunca con ``OFFSET`` (CLAUDE.md §6.3); el índice
``lookups_user_id (user_id, id)`` cubre la consulta. Los filtros de
compañía y resultado (``source``, ``status``) se aplican sobre esas mismas
filas de la persona; las dos columnas ya tienen índice desde la migración
0001 (``lookups_source_id``, ``lookups_status_id``), aunque aquí manda el de
la persona, que es el más selectivo: no hace falta otra migración.

Corre con el contexto de la petición (``access_scope``). La persona sale de
``app_user_id()`` (migración 0004), no de un parámetro: la consulta pide
``user_id = app_user_id()`` y la política ``lookups_read_own`` lo vuelve a
exigir. Así, ni el superusuario ve aquí las consultas de los demás.

``result`` se guardó con la forma de ``Location`` de cada momento: las filas
viejas traen campos que ya no existen (``label``, ``record_code``…) o les
faltan otros (``radius_m``). Se toman solo los campos que conoce
``Location``; lo que falte queda en ``None``.

No hace: no escribe (``PostgresLookupLog``) ni decide el tamaño de página
(``ReadLookupHistory``).
"""

from collections.abc import Mapping
from typing import Any

from sqlalchemy import RowMapping, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain.lookup import Location, LookupSource, LookupStatus
from app.domain.lookup_history import HistoryQuery, LookupRecord

# El buscador compara solo dígitos (``digits_filter``) con ``strpos`` y no con
# LIKE: así ningún ``%`` o ``_`` se vuelve comodín. Recorre las filas de la
# persona por el índice ``(user_id, id)``; para el volumen de una persona
# basta (una búsqueda por cada consulta que hizo).
_MINE = text(
    """
    SELECT id, created_at, source, query, status, result, duration_ms,
           automatic_lookup_id IS NOT NULL AS automatic
    FROM lookups
    WHERE user_id = app_user_id()
      AND status = ANY(CAST(:statuses AS text[]))
      AND (CAST(:source AS text) IS NULL OR source = CAST(:source AS text))
      AND (CAST(:before AS bigint) IS NULL OR id < CAST(:before AS bigint))
      AND (CAST(:digits AS text) IS NULL
           OR strpos(regexp_replace(query, '[^0-9]', '', 'g'), CAST(:digits AS text)) > 0)
    ORDER BY id DESC
    LIMIT :n
    """
)

_TEXT_FIELDS = ("cell_id", "lac", "mcc", "mnc", "imei", "device_model", "external_url")


def _text(data: Mapping[str, object], key: str) -> str | None:
    value = data.get(key)
    return value if isinstance(value, str) and value else None


def _number(data: Mapping[str, object], key: str) -> float | None:
    value = data.get(key)
    # bool es int en Python: no es una coordenada.
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value)


def _location(source: LookupSource, query: str, data: Mapping[str, object]) -> Location:
    lat, lng = _number(data, "lat"), _number(data, "lng")
    # A la par, como en ``normalize``: nunca media coordenada.
    if lat is None or lng is None:
        lat = lng = None
    texts = {key: _text(data, key) for key in _TEXT_FIELDS}
    return Location(
        query=query,
        source=source,
        lat=lat,
        lng=lng,
        radius_m=_number(data, "radius_m"),
        **texts,
    )


def record_of(row: RowMapping | Mapping[str, Any]) -> LookupRecord:
    """Una fila de ``lookups`` como ``LookupRecord`` (también las viejas)."""
    source = LookupSource(row["source"])
    data: Mapping[str, object] | None = row["result"]
    return LookupRecord(
        lookup_id=row["id"],
        created_at=row["created_at"],
        source=source,
        query=row["query"],
        status=LookupStatus(row["status"]),
        result=_location(source, row["query"], data) if data else None,
        duration_ms=row["duration_ms"],
        automatic=bool(row.get("automatic", False)),
    )


class PostgresLookupHistory:
    """``LookupHistoryPort`` sobre ``lookups``.

    Args:
        engine: Engine de la API (``create_api_engine``).
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def mine(self, query: HistoryQuery, limit: int) -> list[LookupRecord]:
        """Ver ``LookupHistoryPort.mine``."""
        # Solo estados que conoce el dominio: la base también acepta
        # ``invalid`` (migración 0001), que la pantalla nunca guardó.
        statuses = sorted(status.value for status in query.statuses)
        async with self._engine.connect() as conn:
            rows = await conn.execute(
                _MINE,
                {
                    "statuses": statuses,
                    "source": query.source.value if query.source else None,
                    "digits": query.digits,
                    "before": query.before,
                    "n": limit,
                },
            )
            return [record_of(row) for row in rows.mappings()]
