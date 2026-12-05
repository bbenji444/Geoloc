"""Carpetas de casos en PostgreSQL (migración 0006, ADR-0003).

Implementa ``CaseStorePort`` con el contexto de la petición
(``access_scope``). La persona sale de ``app_user_id()`` (migración 0004), no
de un parámetro:

- leer: las políticas dejan ver las carpetas propias y, al superusuario,
  todas;
- cambiar: cada consulta pide ``user_id = app_user_id()`` y las políticas lo
  vuelven a exigir, así que ni el superusuario cambia la carpeta de otro.

Cada cambio escribe su ``audit_log`` en la misma transacción.

**El número de una consulta** se guarda como lo escribió la persona
(``lookups.query`` puede traer espacios, guiones o +52). Para saber si una
consulta es de un número de la carpeta se comparan sus últimos 10 dígitos.
Recorre las consultas del dueño por el índice ``lookups_user_id (user_id,
id)``; para el volumen de una persona basta.

**Qué consultas cuentan para el caso** (ADR-0003): las ligadas a mano
(``case_lookups``) y todas las hechas desde que el número entró a la carpeta
(``case_numbers.added_at``), también las de su seguimiento automático. Nunca
las canceladas.

**El historial para «Agregar número»** (``history_numbers`` y
``history_lookups``) lee solo las consultas de quien pide
(``user_id = app_user_id()``): son las únicas que puede ligar a su carpeta,
y así ni el superusuario ve aquí números de otras personas. No usa índices
nuevos: recorre las consultas de la persona por ``lookups_user_id``. Las dos
listas y «Todas» (``LookupLinks.located``) se filtran aquí por si la
consulta trae ubicación, para que la paginación no salga con páginas vacías.

No hace: no aplica las reglas (``domain/cases.py``) ni crea búsquedas
automáticas.
"""

import json
from collections.abc import Mapping
from datetime import datetime
from typing import Any

from sqlalchemy import RowMapping, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.adapters.persistence.lookup_history_repository import record_of
from app.application.audit import AuditEntry
from app.application.ports.cases import (
    CaseDetail,
    CaseFollow,
    CaseNumber,
    CaseSummary,
    HistoryNumber,
    LookupLinks,
)
from app.domain.automatic_lookups import PHONE_DIGITS
from app.domain.cases import MAX_TRACK_POINTS, CaseDraft, CaseStatus, TrackPoint
from app.domain.lookup import LookupStatus

ENTITY = "case"
# Tope de carpetas en la lista: muchas más de las que una persona trabaja a la
# vez; el superusuario ve las de todos y la respuesta no crece sin fin.
MAX_CASES_LISTED = 500
# Estados que se dibujan en el trayecto: todos los que conoce el dominio
# menos las canceladas (no dicen nada de dónde estaba el teléfono).
_TRACK_STATUSES = [status.value for status in LookupStatus if status is not LookupStatus.CANCELLED]

# Los últimos 10 dígitos del número de una consulta (quita espacios, guiones
# y el +52).
_DIGITS = "right(regexp_replace(l.query, '[^0-9]', '', 'g'), 10)"
# Una consulta cuenta para el caso: ligada a mano o hecha desde que el número
# entró a la carpeta.
_IN_CASE = (
    "(l.created_at >= n.added_at OR EXISTS ("
    "SELECT 1 FROM case_lookups k WHERE k.case_id = n.case_id AND k.lookup_id = l.id))"
)
# La consulta trae ubicación: latitud y longitud numéricas en su resultado (la
# misma regla de «con coordenadas» del trayecto). Nunca es NULL: una consulta
# sin resultado cuenta como «sin ubicación» en el filtro.
_LOCATED = (
    "coalesce(jsonb_typeof(l.result -> 'lat') = 'number'"
    " AND jsonb_typeof(l.result -> 'lng') = 'number', false)"
)

_SUMMARY_COLUMNS = """
    c.id, c.name, c.notes, c.status, c.created_at, c.updated_at, c.closed_at,
    c.user_id = app_user_id() AS own,
    u.username AS owner_username, u.display_name AS owner_name,
    ARRAY(SELECT n.query FROM case_numbers n WHERE n.case_id = c.id
          ORDER BY n.added_at DESC, n.id DESC) AS numbers
"""
# users solo la lee el superusuario (migración 0001): para los demás el dueño
# queda en NULL, y su carpeta se reconoce por ``own``.
_LIST = text(
    f"""
    SELECT {_SUMMARY_COLUMNS}
    FROM cases c LEFT JOIN users u ON u.id = c.user_id
    WHERE c.deleted_at IS NULL
    ORDER BY (c.user_id = app_user_id()) DESC, c.updated_at DESC, c.id DESC
    LIMIT :n
    """  # noqa: S608 — solo se interpolan fragmentos fijos de este módulo, no datos.
)
_GET = text(
    f"""
    SELECT {_SUMMARY_COLUMNS}
    FROM cases c LEFT JOIN users u ON u.id = c.user_id
    WHERE c.id = :id AND c.deleted_at IS NULL
    """  # noqa: S608 — solo se interpolan fragmentos fijos de este módulo, no datos.
)
_NUMBERS = text(
    f"""
    SELECT n.query, n.label, n.added_at, n.automatic_lookup_id,
           a.times, a.ends_on, a.is_active AS follow_active,
           s.linked, s.last_at
    FROM case_numbers n
    -- Una automática borrada no deja rastro en la carpeta (Benji, 04/12/2026:
    -- «si lo eliminas ya no tiene que pasar nada»); solo una pausada se ve así.
    LEFT JOIN automatic_lookups a
        ON a.id = n.automatic_lookup_id AND a.deleted_at IS NULL
    LEFT JOIN LATERAL (
        SELECT count(*) AS linked, max(l.created_at) AS last_at
        FROM lookups l
        WHERE l.user_id = n.user_id
          AND l.status = ANY(CAST(:statuses AS text[]))
          AND {_DIGITS} = n.query
          AND {_IN_CASE}
    ) s ON true
    WHERE n.case_id = :id
    ORDER BY n.added_at DESC, n.id DESC
    """  # noqa: S608 — solo se interpolan fragmentos fijos de este módulo, no datos.
)
_CREATE = text(
    """
    INSERT INTO cases (user_id, name, notes, status)
    VALUES (app_user_id(), :name, :notes, :status)
    RETURNING id
    """
)
_UPDATE = text(
    """
    UPDATE cases
    SET name = :name, notes = :notes, status = :status, updated_at = now(),
        closed_at = CASE WHEN :status = 'closed' THEN coalesce(closed_at, now()) END
    WHERE id = :id AND user_id = app_user_id() AND deleted_at IS NULL
    """
)
_DELETE = text(
    """
    UPDATE cases SET deleted_at = now(), updated_at = now()
    WHERE id = :id AND user_id = app_user_id() AND deleted_at IS NULL
    """
)
_TOUCH = text("UPDATE cases SET updated_at = now() WHERE id = :id AND user_id = app_user_id()")
# Si ya estaba, una etiqueta vacía no borra la que tenía.
_ADD_NUMBER = text(
    """
    INSERT INTO case_numbers (case_id, user_id, query, label)
    SELECT c.id, c.user_id, :query, :label FROM cases c
    WHERE c.id = :id AND c.user_id = app_user_id() AND c.deleted_at IS NULL
    ON CONFLICT (case_id, query) DO UPDATE
    SET label = CASE WHEN EXCLUDED.label = '' THEN case_numbers.label ELSE EXCLUDED.label END
    RETURNING id
    """
)
# Solo consultas propias y de ese número; las demás no se ligan. Con
# ``every``, todas las suyas que cuentan (sin las canceladas) y que pasan el
# filtro de ubicación de la lista (``located``; NULL = todas).
_LINK = text(
    f"""
    INSERT INTO case_lookups (case_id, lookup_id, user_id)
    SELECT :id, l.id, l.user_id FROM lookups l
    WHERE l.user_id = app_user_id() AND {_DIGITS} = :query
      AND (l.id = ANY(CAST(:ids AS bigint[]))
           OR (CAST(:every AS boolean) AND l.status = ANY(CAST(:statuses AS text[]))
               AND (CAST(:located AS boolean) IS NULL
                    OR {_LOCATED} = CAST(:located AS boolean))))
    ON CONFLICT DO NOTHING
    """  # noqa: S608 — solo se interpolan fragmentos fijos de este módulo, no datos.
)
# Los números del historial propio que empiezan con lo escrito («Agregar
# número»). Compara los últimos 10 dígitos con ``left`` y no con LIKE: así
# ningún ``%`` o ``_`` se vuelve comodín. Recorre las consultas de quien pide
# por el índice ``lookups_user_id (user_id, id)``, como el historial.
_HISTORY_NUMBERS = text(
    f"""
    SELECT d.query, count(*) AS lookups,
           count(*) FILTER (WHERE {_LOCATED}) AS located,
           max(l.created_at) AS last_at,
           EXISTS (
               SELECT 1 FROM case_numbers n WHERE n.case_id = :id AND n.query = d.query
           ) AS in_case
    FROM lookups l
    CROSS JOIN LATERAL (SELECT {_DIGITS} AS query) d
    WHERE l.user_id = app_user_id()
      AND l.status = ANY(CAST(:statuses AS text[]))
      AND length(d.query) = :digits
      AND left(d.query, length(CAST(:prefix AS text))) = :prefix
    GROUP BY d.query
    HAVING CAST(:located AS boolean) IS NULL OR bool_or({_LOCATED} = CAST(:located AS boolean))
    ORDER BY max(l.created_at) DESC, d.query
    LIMIT :n
    """  # noqa: S608 — solo se interpolan fragmentos fijos de este módulo, no datos.
)
# Las consultas propias de un número, de la más nueva a la más vieja, por
# cursor sobre ``id`` (nunca OFFSET). Cada una dice si ya cuenta para la
# carpeta: el número puede no estar todavía en ella (``n`` vacía).
_HISTORY_LOOKUPS = text(
    f"""
    SELECT l.id, l.created_at, l.source, l.query, l.status, l.result, l.duration_ms,
           l.automatic_lookup_id IS NOT NULL AS automatic,
           coalesce(n.case_id IS NOT NULL AND {_IN_CASE}, false) AS in_case
    FROM lookups l
    LEFT JOIN case_numbers n ON n.case_id = :id AND n.query = :query
    WHERE l.user_id = app_user_id()
      AND l.status = ANY(CAST(:statuses AS text[]))
      AND {_DIGITS} = :query
      AND (CAST(:before AS bigint) IS NULL OR l.id < CAST(:before AS bigint))
      AND (CAST(:located AS boolean) IS NULL OR {_LOCATED} = CAST(:located AS boolean))
    ORDER BY l.id DESC
    LIMIT :n
    """  # noqa: S608 — solo se interpolan fragmentos fijos de este módulo, no datos.
)
_UNLINK = text(
    f"""
    DELETE FROM case_lookups k USING lookups l
    WHERE k.case_id = :id AND k.lookup_id = l.id AND k.user_id = app_user_id()
      AND {_DIGITS} = :query
    """  # noqa: S608 — solo se interpolan fragmentos fijos de este módulo, no datos.
)
_REMOVE_NUMBER = text(
    "DELETE FROM case_numbers WHERE case_id = :id AND query = :query AND user_id = app_user_id()"
)
# La etiqueta de un número («Editar» en «Números del caso»).
_SET_LABEL = text(
    """
    UPDATE case_numbers SET label = :label
    WHERE case_id = :id AND query = :query AND user_id = app_user_id()
    """
)
_SET_FOLLOW = text(
    """
    UPDATE case_numbers SET automatic_lookup_id = :automatic_id
    WHERE case_id = :id AND query = :query AND user_id = app_user_id()
    """
)
_TRACK_NUMBER = text(
    """
    SELECT n.case_id, n.user_id, n.added_at FROM case_numbers n
    JOIN cases c ON c.id = n.case_id
    WHERE n.case_id = :id AND n.query = :query AND c.deleted_at IS NULL
    """
)
# Las más recientes (``MAX_TRACK_POINTS``) y luego en orden de la más vieja a
# la más nueva, que es como se reproducen.
_TRACK = text(
    f"""
    SELECT * FROM (
        SELECT l.id, l.created_at, l.source, l.query, l.status, l.result, l.duration_ms,
               l.automatic_lookup_id IS NOT NULL AS automatic,
               {_IN_CASE} AS in_case
        FROM lookups l,
             (SELECT CAST(:id AS bigint) AS case_id,
                     CAST(:added_at AS timestamptz) AS added_at) n
        WHERE l.user_id = :owner
          AND l.status = ANY(CAST(:statuses AS text[]))
          AND {_DIGITS} = :query
          AND (CAST(:include_all AS boolean) OR {_IN_CASE})
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT :n
    ) t
    -- En orden de hora, no de id: el trayecto es cronológico aunque las
    -- consultas se hayan guardado en otro orden.
    ORDER BY created_at, id
    """  # noqa: S608 — solo se interpolan fragmentos fijos de este módulo, no datos.
)
_AUDIT = text(
    "INSERT INTO audit_log (user_id, action, entity_type, entity_id, payload, ip) "
    "VALUES (:user_id, :action, :entity_type, :entity_id, CAST(:payload AS jsonb), "
    "CAST(:ip AS inet))"
)


async def _audit(conn: AsyncConnection, audit: AuditEntry, entity_id: int) -> None:
    await conn.execute(
        _AUDIT,
        {
            "user_id": audit.actor.user_id,
            "action": audit.action,
            "entity_type": ENTITY,
            "entity_id": str(entity_id),
            "payload": json.dumps(dict(audit.payload), ensure_ascii=False, default=str),
            "ip": audit.actor.ip,
        },
    )


def _summary(row: RowMapping) -> CaseSummary:
    return CaseSummary(
        case_id=row["id"],
        own=bool(row["own"]),
        owner_username=row["owner_username"],
        owner_name=row["owner_name"],
        draft=CaseDraft(row["name"], row["notes"], CaseStatus(row["status"])),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        closed_at=row["closed_at"],
        numbers=tuple(row["numbers"] or ()),
    )


def _number(row: RowMapping) -> CaseNumber:
    follow = None
    if row["automatic_lookup_id"] is not None and row["times"] is not None:
        follow = CaseFollow(
            automatic_lookup_id=row["automatic_lookup_id"],
            times=tuple(row["times"]),
            ends_on_iso=row["ends_on"].isoformat(),
            is_active=bool(row["follow_active"]),
        )
    return CaseNumber(
        query=row["query"],
        label=row["label"],
        added_at=row["added_at"],
        linked=int(row["linked"] or 0),
        last_at=row["last_at"],
        follow=follow,
    )


def track_point(row: RowMapping | Mapping[str, Any]) -> TrackPoint:
    """Una fila de ``lookups`` como punto del trayecto (también las viejas)."""
    record = record_of(row)
    found = record.result
    return TrackPoint(
        lookup_id=record.lookup_id,
        at=record.created_at,
        source=record.source,
        status=record.status,
        lat=found.lat if found else None,
        lng=found.lng if found else None,
        radius_m=found.radius_m if found else None,
        cell_id=found.cell_id if found else None,
        in_case=bool(row["in_case"]),
        automatic=record.automatic,
        lac=found.lac if found else None,
        mcc=found.mcc if found else None,
        mnc=found.mnc if found else None,
        imei=found.imei if found else None,
        device_model=found.device_model if found else None,
    )


class PostgresCases:
    """``CaseStorePort`` sobre las tablas de la migración 0006.

    Args:
        engine: Engine de la API (``create_api_engine``).
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def list_cases(self) -> list[CaseSummary]:
        """Ver ``CaseStorePort.list_cases``."""
        async with self._engine.connect() as conn:
            rows = await conn.execute(_LIST, {"n": MAX_CASES_LISTED})
            return [_summary(row) for row in rows.mappings()]

    async def get_case(self, case_id: int) -> CaseDetail | None:
        """Ver ``CaseStorePort.get_case``."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(_GET, {"id": case_id})).mappings().first()
            if row is None:
                return None
            numbers = await conn.execute(_NUMBERS, {"id": case_id, "statuses": _TRACK_STATUSES})
            return CaseDetail(_summary(row), tuple(_number(item) for item in numbers.mappings()))

    async def create_case(self, draft: CaseDraft, audit: AuditEntry) -> int:
        """Ver ``CaseStorePort.create_case``."""
        async with self._engine.begin() as conn:
            values = {"name": draft.name, "notes": draft.notes, "status": draft.status.value}
            case_id = int((await conn.execute(_CREATE, values)).scalar_one())
            await _audit(conn, audit, case_id)
        return case_id

    async def update_case(self, case_id: int, draft: CaseDraft, audit: AuditEntry) -> bool:
        """Ver ``CaseStorePort.update_case``."""
        values = {
            "id": case_id,
            "name": draft.name,
            "notes": draft.notes,
            "status": draft.status.value,
        }
        async with self._engine.begin() as conn:
            if (await conn.execute(_UPDATE, values)).rowcount == 0:
                return False
            await _audit(conn, audit, case_id)
        return True

    async def delete_case(self, case_id: int, audit: AuditEntry) -> bool:
        """Ver ``CaseStorePort.delete_case``."""
        async with self._engine.begin() as conn:
            if (await conn.execute(_DELETE, {"id": case_id})).rowcount == 0:
                return False
            await _audit(conn, audit, case_id)
        return True

    async def add_number(
        self,
        case_id: int,
        query: str,
        label: str,
        links: LookupLinks,
        audit: AuditEntry,
    ) -> bool:
        """Ver ``CaseStorePort.add_number``."""
        values = {"id": case_id, "query": query, "label": label}
        async with self._engine.begin() as conn:
            if (await conn.execute(_ADD_NUMBER, values)).first() is None:
                return False
            if links.any:
                await conn.execute(
                    _LINK,
                    {
                        "id": case_id,
                        "query": query,
                        "ids": list(links.ids),
                        "every": links.every,
                        "located": links.located,
                        "statuses": _TRACK_STATUSES,
                    },
                )
            await conn.execute(_TOUCH, {"id": case_id})
            await _audit(conn, audit, case_id)
        return True

    async def remove_number(self, case_id: int, query: str, audit: AuditEntry) -> bool:
        """Ver ``CaseStorePort.remove_number``."""
        values = {"id": case_id, "query": query}
        async with self._engine.begin() as conn:
            if (await conn.execute(_REMOVE_NUMBER, values)).rowcount == 0:
                return False
            # Sus consultas ligadas a mano dejan de contar para el caso.
            await conn.execute(_UNLINK, values)
            await conn.execute(_TOUCH, {"id": case_id})
            await _audit(conn, audit, case_id)
        return True

    async def set_label(self, case_id: int, query: str, label: str, audit: AuditEntry) -> bool:
        """Ver ``CaseStorePort.set_label``."""
        values = {"id": case_id, "query": query, "label": label}
        async with self._engine.begin() as conn:
            if (await conn.execute(_SET_LABEL, values)).rowcount == 0:
                return False
            await conn.execute(_TOUCH, {"id": case_id})
            await _audit(conn, audit, case_id)
        return True

    async def set_follow(
        self, case_id: int, query: str, automatic_lookup_id: int, audit: AuditEntry
    ) -> bool:
        """Ver ``CaseStorePort.set_follow``."""
        values = {"id": case_id, "query": query, "automatic_id": automatic_lookup_id}
        async with self._engine.begin() as conn:
            if (await conn.execute(_SET_FOLLOW, values)).rowcount == 0:
                return False
            await conn.execute(_TOUCH, {"id": case_id})
            await _audit(conn, audit, case_id)
        return True

    async def track(self, case_id: int, query: str, include_all: bool) -> list[TrackPoint] | None:
        """Ver ``CaseStorePort.track``."""
        async with self._engine.connect() as conn:
            number = (
                (await conn.execute(_TRACK_NUMBER, {"id": case_id, "query": query}))
                .mappings()
                .first()
            )
            if number is None:
                return None
            added_at: datetime = number["added_at"]
            rows = await conn.execute(
                _TRACK,
                {
                    "id": case_id,
                    "owner": number["user_id"],
                    "added_at": added_at,
                    "query": query,
                    "statuses": _TRACK_STATUSES,
                    "include_all": include_all,
                    "n": MAX_TRACK_POINTS,
                },
            )
            return [track_point(row) for row in rows.mappings()]

    async def history_numbers(
        self, case_id: int, prefix: str, limit: int, *, located: bool | None = None
    ) -> list[HistoryNumber]:
        """Ver ``CaseStorePort.history_numbers``."""
        async with self._engine.connect() as conn:
            rows = await conn.execute(
                _HISTORY_NUMBERS,
                {
                    "id": case_id,
                    "prefix": prefix,
                    "digits": PHONE_DIGITS,
                    "statuses": _TRACK_STATUSES,
                    "located": located,
                    "n": limit,
                },
            )
            return [
                HistoryNumber(
                    query=row["query"],
                    lookups=int(row["lookups"]),
                    located=int(row["located"]),
                    last_at=row["last_at"],
                    in_case=bool(row["in_case"]),
                )
                for row in rows.mappings()
            ]

    async def history_lookups(
        self,
        case_id: int,
        query: str,
        before: int | None,
        limit: int,
        *,
        located: bool | None = None,
    ) -> list[TrackPoint]:
        """Ver ``CaseStorePort.history_lookups``."""
        async with self._engine.connect() as conn:
            rows = await conn.execute(
                _HISTORY_LOOKUPS,
                {
                    "id": case_id,
                    "query": query,
                    "before": before,
                    "statuses": _TRACK_STATUSES,
                    "located": located,
                    "n": limit,
                },
            )
            return [track_point(row) for row in rows.mappings()]
