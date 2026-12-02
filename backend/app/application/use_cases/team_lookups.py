"""Ver las búsquedas de todas las personas desde «Accesos» (solo superusuarios).

Benji, 01/12/2026: «los superusuarios podemos ver a todos los usuarios y
todo su historial de búsquedas con filtrador para saber qué está buscando
cada uno, búsquedas exitosas y fallidas». Cada persona sigue viendo solo
las suyas en su historial; aquí el superusuario ve las de todos.

Mirar lo que buscaron otros también se audita: cada vez que se abre la
vista con filtros nuevos (la primera página) o se exporta, queda en
``audit_log`` quién lo hizo, desde dónde y con qué filtros. Ese registro se
escribe **antes** de leer: si no se puede escribir, no se lee.

No hace: no cambia la bitácora de consultas ni vuelve a consultar a las
compañías.
"""

from app.application.audit import Actor, AuditEntry
from app.application.clock import MEXICO_CITY
from app.application.ports.team_lookups import TeamLookupsPort
from app.application.use_cases.access import require_superuser
from app.domain.access import AuthUser
from app.domain.team_lookups import (
    DEFAULT_PAGE_SIZE,
    ReviewPurpose,
    TeamLookupFilters,
    TeamLookupPage,
    page_size,
)

# Acciones de la bitácora de auditoría (``<tema>.<verbo>``, como las demás).
ACTION_VIEWED = "team_lookups.viewed"
ACTION_EXPORTED = "team_lookups.exported"
_ACTIONS = {ReviewPurpose.VIEW: ACTION_VIEWED, ReviewPurpose.EXPORT: ACTION_EXPORTED}


class ReadTeamLookups:
    """Lee las consultas de todos, por páginas, y deja constancia.

    Args:
        store: Dónde viven la bitácora de consultas y la de auditoría.
    """

    def __init__(self, store: TeamLookupsPort) -> None:
        self._store = store

    async def page(  # noqa: PLR0913 — filtros, cursor y propósito, por nombre (*)
        self,
        admin: AuthUser,
        filters: TeamLookupFilters,
        *,
        ip: str | None = None,
        before: int | None = None,
        limit: int = DEFAULT_PAGE_SIZE,
        purpose: ReviewPurpose = ReviewPurpose.VIEW,
    ) -> TeamLookupPage:
        """Una página de las consultas de todos, de lo más nuevo a lo más viejo.

        La primera página (``before`` en ``None``) trae además el resumen por
        persona y deja el registro en la bitácora de auditoría; las
        siguientes son la misma revisión y no repiten ninguno de los dos.

        Args:
            admin: Quién pregunta.
            filters: Qué consultas.
            ip: Desde dónde pregunta, para la bitácora de auditoría.
            before: Cursor: ``next_before`` de la página anterior.
            limit: Tamaño de página (se acota a ``MAX_PAGE_SIZE``).
            purpose: Ver en pantalla o exportar (cambia la acción registrada).

        Returns:
            Las consultas, el cursor de la página siguiente (``None`` si ya
            no hay más) y, en la primera, el resumen por persona.

        Raises:
            ForbiddenError: Si quien pregunta no es superusuario.
        """
        require_superuser(admin)
        first = before is None
        if first:
            entry = AuditEntry(
                Actor(admin.username, ip), _ACTIONS[purpose], filters.audit_details()
            )
            entity = "" if filters.user_id is None else str(filters.user_id)
            await self._store.record_review(entry, entity)
        window = filters.window(MEXICO_CITY)
        size = page_size(limit)
        # Se pide una de más: si llega, hay otra página y su cursor es la
        # última de esta.
        rows = await self._store.rows(filters, window, before, size + 1)
        items = tuple(rows[:size])
        more = len(rows) > size
        summary = tuple(await self._store.summary(filters, window)) if first else None
        return TeamLookupPage(items, items[-1].record.lookup_id if more else None, summary)
