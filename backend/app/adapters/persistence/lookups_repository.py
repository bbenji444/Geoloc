"""Bitácora de consultas (``lookups``): solo agrega filas.

Implementa ``LookupLogPort``. Corre con el contexto de la petición
(``access_scope``): cualquiera que haya entrado escribe, pero al escribir la
fila todavía no se sabe si la podrá leer (migración 0001; desde la 0004 cada
quien lee las suyas). Por eso:

- el id se pide antes a la secuencia, en vez de ``INSERT … RETURNING``: con
  la seguridad por filas, ``RETURNING`` exige poder **leer** la fila nueva y
  un usuario normal no puede;
- en ``AUTH_MODE=dev`` la persona tiene id 0 (no existe en ``users``): se
  busca su id por nombre, que en ese modo sí se puede leer (es superusuario).

No hace: no lee la bitácora (``PostgresLookupHistory``) ni la cambia (no hay
políticas para eso).
"""

import json
from dataclasses import asdict

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain.lookup import Location, LookupEntry

_NEXT_ID = text("SELECT nextval(pg_get_serial_sequence('lookups', 'id'))")
_INSERT = text(
    """
    INSERT INTO lookups (id, user_id, source, query, status, result, duration_ms,
                         via_gateway, client_ip, automatic_lookup_id)
    VALUES (
        :id,
        COALESCE(NULLIF(:user_id, 0), (SELECT id FROM users WHERE username = :username)),
        :source, :query, :status, CAST(:result AS jsonb), :duration_ms,
        :via_gateway, CAST(:client_ip AS inet), :automatic_lookup_id
    )
    """
)


def _result(location: Location | None) -> str | None:
    if location is None:
        return None
    return json.dumps(asdict(location), ensure_ascii=False)


class PostgresLookupLog:
    """``LookupLogPort`` sobre ``lookups``.

    Args:
        engine: Engine de la API (``create_api_engine``).
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def record(self, entry: LookupEntry) -> int:
        """Ver ``LookupLogPort.record``."""
        async with self._engine.begin() as conn:
            lookup_id = int((await conn.execute(_NEXT_ID)).scalar_one())
            await conn.execute(
                _INSERT,
                {
                    "id": lookup_id,
                    "user_id": entry.user.user_id,
                    "username": entry.user.username,
                    "source": entry.source.value,
                    "query": entry.query,
                    "status": entry.status.value,
                    "result": _result(entry.result),
                    "duration_ms": entry.duration_ms,
                    "via_gateway": entry.via_gateway,
                    "client_ip": entry.client_ip,
                    "automatic_lookup_id": entry.automatic_lookup_id,
                },
            )
        return lookup_id
