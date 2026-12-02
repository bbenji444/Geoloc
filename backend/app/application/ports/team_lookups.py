"""Puerto para leer las búsquedas de todas las personas (solo superusuarios).

``TeamLookupsPort`` entrega filas de ``lookups`` de cualquier persona, con
quién la hizo, y el resumen por persona. También guarda en la bitácora de
auditoría que un superusuario las revisó.

No hace: no decide quién puede leer (``ReadTeamLookups``) ni convierte los
días a instantes (``TeamLookupFilters.window``).
"""

from datetime import datetime
from typing import Protocol

from app.application.audit import AuditEntry
from app.domain.team_lookups import PersonSummary, TeamLookupFilters, TeamLookupRecord

# Desde y hasta (exclusivo), ya como instantes; ``None`` es sin límite.
Window = tuple[datetime | None, datetime | None]


class TeamLookupsPort(Protocol):
    """Dónde se leen las consultas de todos."""

    async def rows(
        self, filters: TeamLookupFilters, window: Window, before: int | None, limit: int
    ) -> list[TeamLookupRecord]:
        """Consultas que cumplen los filtros, del id más alto al más bajo.

        Args:
            filters: Persona, estados, compañía, número y origen.
            window: El rango de días ya convertido a instantes.
            before: Solo ids menores (la página siguiente); ``None`` es la
                primera.
            limit: Cuántas como máximo (puede ser una más que la página, para
                saber si hay otra).

        Returns:
            Hasta ``limit`` consultas.
        """
        ...

    async def summary(self, filters: TeamLookupFilters, window: Window) -> list[PersonSummary]:
        """Cuántas consultas hizo cada persona con esos filtros.

        Args:
            filters: Los mismos de ``rows``.
            window: El mismo de ``rows``.

        Returns:
            Una fila por persona con al menos una consulta, la de actividad
            más reciente primero.
        """
        ...

    async def record_review(self, entry: AuditEntry, entity_id: str) -> None:
        """Deja en la bitácora de auditoría que alguien revisó las consultas.

        Args:
            entry: Quién, qué acción y con qué filtros.
            entity_id: La persona revisada, o vacío si fueron todas.
        """
        ...
