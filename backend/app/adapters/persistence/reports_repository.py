"""Lo que el reporte lee y escribe fuera de las carpetas (ADR-0005).

Implementa ``ReportStorePort`` con el contexto de la petición
(``access_scope``), como el historial y las carpetas:

- ``lookup``: una consulta **propia** (``user_id = app_user_id()``). Ni el
  superusuario lee aquí la de otra persona, igual que en el historial.
- ``record``: la fila de ``audit_log`` con quién generó el reporte, de qué y
  en qué formato (la acción ``report.*``, ya agrupada en «Reportes» en la
  bitácora de superusuarios).

No hace: no lee carpetas (``PostgresCases``) ni arma el archivo.
"""

import json

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.lookup_history_repository import record_of
from app.application.audit import AuditEntry
from app.domain.lookup_history import LookupRecord

_LOOKUP = text(
    """
    SELECT id, created_at, source, query, status, result, duration_ms,
           automatic_lookup_id IS NOT NULL AS automatic
    FROM lookups
    WHERE id = :id AND user_id = app_user_id()
    """
)
_AUDIT = text(
    "INSERT INTO audit_log (user_id, action, entity_type, entity_id, payload, ip) "
    "VALUES (:user_id, :action, :entity_type, :entity_id, CAST(:payload AS jsonb), "
    "CAST(:ip AS inet))"
)


class PostgresReports:
    """``ReportStorePort`` sobre ``lookups`` y ``audit_log``.

    Args:
        engine: Engine de la API (``create_api_engine``).
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def lookup(self, lookup_id: int) -> LookupRecord | None:
        """Ver ``ReportStorePort.lookup``."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(_LOOKUP, {"id": lookup_id})).mappings().first()
            return record_of(row) if row is not None else None

    async def record(self, audit: AuditEntry, entity_type: str, entity_id: int) -> None:
        """Ver ``ReportStorePort.record``."""
        async with self._engine.begin() as conn:
            await conn.execute(
                _AUDIT,
                {
                    "user_id": audit.actor.user_id,
                    "action": audit.action,
                    "entity_type": entity_type,
                    "entity_id": str(entity_id),
                    "payload": json.dumps(dict(audit.payload), ensure_ascii=False, default=str),
                    "ip": audit.actor.ip,
                },
            )
