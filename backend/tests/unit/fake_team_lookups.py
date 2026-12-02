"""Las consultas de todos en memoria, para probar ``ReadTeamLookups`` y su ruta.

Filtra como la base (persona, estados, compañía, rango, dígitos y origen) y
anota lo que le piden y lo que deja en la bitácora de auditoría.
"""

from dataclasses import dataclass, field
from datetime import datetime

from app.application.audit import AuditEntry
from app.application.ports.team_lookups import Window
from app.domain.team_lookups import (
    LookupOrigin,
    PersonSummary,
    TeamLookupFilters,
    TeamLookupRecord,
)


def _matches(item: TeamLookupRecord, filters: TeamLookupFilters, window: Window) -> bool:
    record = item.record
    since, until = window
    return (
        record.status.value in filters.status_values
        and (filters.user_id is None or item.user_id == filters.user_id)
        and (filters.source is None or record.source is filters.source)
        and (since is None or record.created_at >= since)
        and (until is None or record.created_at < until)
        and (filters.digits is None or filters.digits in record.query)
        and (
            filters.origin is None or record.automatic == (filters.origin is LookupOrigin.AUTOMATIC)
        )
    )


@dataclass
class FakeTeamLookups:
    """``TeamLookupsPort`` en memoria; ``records`` va de la más nueva a la más vieja."""

    records: list[TeamLookupRecord]
    asked: list[tuple[TeamLookupFilters, Window, int | None, int]] = field(default_factory=list)
    reviews: list[tuple[AuditEntry, str]] = field(default_factory=list)
    summaries: int = 0

    async def rows(
        self, filters: TeamLookupFilters, window: Window, before: int | None, limit: int
    ) -> list[TeamLookupRecord]:
        self.asked.append((filters, window, before, limit))
        found = [
            item
            for item in self.records
            if (before is None or item.record.lookup_id < before)
            and _matches(item, filters, window)
        ]
        return found[:limit]

    async def summary(self, filters: TeamLookupFilters, window: Window) -> list[PersonSummary]:
        self.summaries += 1
        people: dict[int, list[TeamLookupRecord]] = {}
        for item in self.records:
            if _matches(item, filters, window):
                people.setdefault(item.user_id, []).append(item)
        result = []
        for user_id, items in people.items():
            statuses = [i.record.status.value for i in items]
            last: datetime = max(i.record.created_at for i in items)
            result.append(
                PersonSummary(
                    user_id=user_id,
                    username=items[0].username,
                    display_name=items[0].display_name,
                    total=len(items),
                    found=statuses.count("found"),
                    without_coordinates=statuses.count("found_without_coordinates"),
                    not_found=statuses.count("not_found"),
                    errors=statuses.count("source_error"),
                    cancelled=statuses.count("cancelled"),
                    automatic=sum(1 for i in items if i.record.automatic),
                    last_at=last,
                )
            )
        return sorted(result, key=lambda p: p.last_at, reverse=True)

    async def record_review(self, entry: AuditEntry, entity_id: str) -> None:
        self.reviews.append((entry, entity_id))
