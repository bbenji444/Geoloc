"""Lectura de las consultas de todas las personas (``lookups``) para «Accesos».

Implementa ``TeamLookupsPort``. Corre con el contexto de la petición
(``access_scope``) y **no** abre ningún atajo en la seguridad por filas: la
política ``lookups_read`` de la migración 0001 ya deja leer todas las filas
al superusuario (``app_privileged()``), y ``users`` también la lee solo él.
Si alguien que no es superusuario llegara aquí saltándose el caso de uso, la
base le daría solo sus propias consultas (``lookups_read_own``, migración
0004): nunca las de otro.

Pagina por cursor sobre ``id`` (crece con el tiempo), nunca con ``OFFSET``
(CLAUDE.md §6.3). Los índices de la migración 0001 (``(user_id, id)``,
``(status, id)``, ``(source, id)`` y ``created_at``) y el de la 0005
(``automatic_lookup_id``) cubren los filtros.

No hace: no decide quién puede leer (``ReadTeamLookups``) ni el tamaño de
página.
"""

import json

from sqlalchemy import RowMapping, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.lookup_history_repository import record_of
from app.application.audit import AuditEntry
from app.application.ports.team_lookups import Window
from app.domain.team_lookups import PersonSummary, TeamLookupFilters, TeamLookupRecord

ENTITY = "lookups"

# Los filtros de la vista, compartidos por la lista y el resumen. Texto fijo,
# sin datos de nadie: todo valor entra como parámetro. El número se compara
# solo con dígitos y con ``strpos``, no con LIKE: ningún ``%`` o ``_`` se
# vuelve comodín (igual que el historial propio).
_FILTERS = """
    l.status = ANY(CAST(:statuses AS text[]))
    AND (CAST(:user_id AS bigint) IS NULL OR l.user_id = CAST(:user_id AS bigint))
    AND (CAST(:source AS text) IS NULL OR l.source = CAST(:source AS text))
    AND (CAST(:since AS timestamptz) IS NULL OR l.created_at >= CAST(:since AS timestamptz))
    AND (CAST(:until AS timestamptz) IS NULL OR l.created_at < CAST(:until AS timestamptz))
    AND (CAST(:digits AS text) IS NULL
         OR strpos(regexp_replace(l.query, '[^0-9]', '', 'g'), CAST(:digits AS text)) > 0)
    AND (CAST(:automatic AS boolean) IS NULL
         OR (l.automatic_lookup_id IS NOT NULL) = CAST(:automatic AS boolean))
"""

_ROWS = text(
    f"""
    SELECT l.id, l.created_at, l.source, l.query, l.status, l.result, l.duration_ms,
           l.automatic_lookup_id IS NOT NULL AS automatic, l.via_gateway,
           l.user_id, u.username, u.display_name
    FROM lookups l
    JOIN users u ON u.id = l.user_id
    WHERE {_FILTERS}
      AND (CAST(:before AS bigint) IS NULL OR l.id < CAST(:before AS bigint))
    ORDER BY l.id DESC
    LIMIT :n
    """  # noqa: S608 — _FILTERS es texto fijo de este módulo; los valores van como parámetros
)

_SUMMARY = text(
    f"""
    SELECT l.user_id, u.username, u.display_name,
           count(*) AS total,
           count(*) FILTER (WHERE l.status = 'found') AS found,
           count(*) FILTER (WHERE l.status = 'found_without_coordinates') AS without_coordinates,
           count(*) FILTER (WHERE l.status = 'not_found') AS not_found,
           count(*) FILTER (WHERE l.status = 'source_error') AS errors,
           count(*) FILTER (WHERE l.status = 'cancelled') AS cancelled,
           count(*) FILTER (WHERE l.automatic_lookup_id IS NOT NULL) AS automatic,
           max(l.created_at) AS last_at
    FROM lookups l
    JOIN users u ON u.id = l.user_id
    WHERE {_FILTERS}
    GROUP BY l.user_id, u.username, u.display_name
    ORDER BY last_at DESC, l.user_id
    """  # noqa: S608 — _FILTERS es texto fijo de este módulo; los valores van como parámetros
)

_AUDIT = text(
    "INSERT INTO audit_log (user_id, action, entity_type, entity_id, payload, ip) "
    "VALUES (:user_id, :action, :entity_type, :entity_id, CAST(:payload AS jsonb), "
    "CAST(:ip AS inet))"
)


def _params(filters: TeamLookupFilters, window: Window) -> dict[str, object]:
    since, until = window
    automatic = None if filters.origin is None else filters.origin.value == "automatic"
    return {
        "statuses": list(filters.status_values),
        "user_id": filters.user_id,
        "source": None if filters.source is None else filters.source.value,
        "since": since,
        "until": until,
        "digits": filters.digits,
        "automatic": automatic,
    }


def _record(row: RowMapping) -> TeamLookupRecord:
    return TeamLookupRecord(
        record=record_of(row),
        user_id=row["user_id"],
        username=row["username"],
        display_name=row["display_name"],
        via_gateway=row["via_gateway"],
    )


def _summary(row: RowMapping) -> PersonSummary:
    return PersonSummary(
        user_id=row["user_id"],
        username=row["username"],
        display_name=row["display_name"],
        total=row["total"],
        found=row["found"],
        without_coordinates=row["without_coordinates"],
        not_found=row["not_found"],
        errors=row["errors"],
        cancelled=row["cancelled"],
        automatic=row["automatic"],
        last_at=row["last_at"],
    )


class PostgresTeamLookups:
    """``TeamLookupsPort`` sobre ``lookups``, ``users`` y ``audit_log``.

    Args:
        engine: Engine de la API (``create_api_engine``).
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def rows(
        self, filters: TeamLookupFilters, window: Window, before: int | None, limit: int
    ) -> list[TeamLookupRecord]:
        """Ver ``TeamLookupsPort.rows``."""
        params = {**_params(filters, window), "before": before, "n": limit}
        async with self._engine.connect() as conn:
            rows = await conn.execute(_ROWS, params)
            return [_record(row) for row in rows.mappings()]

    async def summary(self, filters: TeamLookupFilters, window: Window) -> list[PersonSummary]:
        """Ver ``TeamLookupsPort.summary``."""
        async with self._engine.connect() as conn:
            rows = await conn.execute(_SUMMARY, _params(filters, window))
            return [_summary(row) for row in rows.mappings()]

    async def record_review(self, entry: AuditEntry, entity_id: str) -> None:
        """Ver ``TeamLookupsPort.record_review``."""
        async with self._engine.begin() as conn:
            await conn.execute(
                _AUDIT,
                {
                    "user_id": entry.actor.user_id,
                    "action": entry.action,
                    "entity_type": ENTITY,
                    "entity_id": entity_id,
                    "payload": json.dumps(dict(entry.payload), ensure_ascii=False),
                    "ip": entry.actor.ip,
                },
            )
