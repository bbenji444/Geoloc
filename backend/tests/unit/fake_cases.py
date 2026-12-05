"""Carpetas de casos en memoria (para pruebas): las de quien pide y, si se siembran, ajenas."""

from dataclasses import dataclass, field, replace
from datetime import UTC, datetime

from app.application.audit import AuditEntry
from app.application.ports.cases import (
    CaseDetail,
    CaseFollow,
    CaseNumber,
    CaseSummary,
    HistoryNumber,
    LookupLinks,
)
from app.domain.cases import CaseDraft, TrackPoint

NOW = datetime(2026, 12, 1, 16, 0, tzinfo=UTC)


@dataclass
class _Stored:
    summary: CaseSummary
    numbers: dict[str, CaseNumber] = field(default_factory=dict)
    links: set[int] = field(default_factory=set)


class FakeCaseStore:
    """Como la base con la seguridad por filas: solo se cambian las propias."""

    def __init__(self) -> None:
        self.items: dict[int, _Stored] = {}
        self.audits: list[AuditEntry] = []
        self.points: dict[str, list[TrackPoint]] = {}
        self.deleted: set[int] = set()
        # El historial propio: las consultas de cada número (``in_case`` lo
        # calcula el falso con las ligadas).
        self.history: dict[str, list[TrackPoint]] = {}
        self.last_links: LookupLinks | None = None

    def seed_foreign(self, name: str = "Ajena") -> int:
        """Una carpeta de otra persona que quien pide puede ver (superusuario)."""
        case_id = len(self.items) + 1
        self.items[case_id] = _Stored(
            CaseSummary(case_id, False, "pepe", "Pepe", CaseDraft(name, ""), NOW, NOW, None, ())
        )
        return case_id

    def _visible(self, case_id: int) -> _Stored | None:
        if case_id in self.deleted:
            return None
        return self.items.get(case_id)

    def _own(self, case_id: int) -> _Stored | None:
        stored = self._visible(case_id)
        return stored if stored and stored.summary.own else None

    async def list_cases(self) -> list[CaseSummary]:
        return [
            stored.summary
            for case_id, stored in sorted(self.items.items(), reverse=True)
            if case_id not in self.deleted
        ]

    async def get_case(self, case_id: int) -> CaseDetail | None:
        stored = self._visible(case_id)
        if stored is None:
            return None
        return CaseDetail(stored.summary, tuple(stored.numbers.values()))

    async def create_case(self, draft: CaseDraft, audit: AuditEntry) -> int:
        case_id = len(self.items) + 1
        self.items[case_id] = _Stored(
            CaseSummary(case_id, True, None, None, draft, NOW, NOW, None, ())
        )
        self.audits.append(audit)
        return case_id

    async def update_case(self, case_id: int, draft: CaseDraft, audit: AuditEntry) -> bool:
        stored = self._own(case_id)
        if stored is None:
            return False
        stored.summary = replace(stored.summary, draft=draft)
        self.audits.append(audit)
        return True

    async def delete_case(self, case_id: int, audit: AuditEntry) -> bool:
        if self._own(case_id) is None:
            return False
        self.deleted.add(case_id)
        self.audits.append(audit)
        return True

    async def add_number(
        self, case_id: int, query: str, label: str, links: LookupLinks, audit: AuditEntry
    ) -> bool:
        stored = self._own(case_id)
        if stored is None:
            return False
        self.last_links = links
        current = stored.numbers.get(query)
        if current is None:
            stored.numbers[query] = CaseNumber(query, label, NOW, 0, None, None)
        elif label:
            stored.numbers[query] = replace(current, label=label)
        mine = {
            point.lookup_id
            for point in self.history.get(query, [])
            if _passes(point, links.located)
        }
        stored.links.update(links.ids)
        if links.every:
            stored.links.update(mine)
        stored.summary = replace(stored.summary, numbers=tuple(stored.numbers))
        self.audits.append(audit)
        return True

    async def remove_number(self, case_id: int, query: str, audit: AuditEntry) -> bool:
        stored = self._own(case_id)
        if stored is None or stored.numbers.pop(query, None) is None:
            return False
        stored.summary = replace(stored.summary, numbers=tuple(stored.numbers))
        self.audits.append(audit)
        return True

    async def set_label(self, case_id: int, query: str, label: str, audit: AuditEntry) -> bool:
        stored = self._own(case_id)
        if stored is None or query not in stored.numbers:
            return False
        stored.numbers[query] = replace(stored.numbers[query], label=label)
        self.audits.append(audit)
        return True

    async def set_follow(
        self, case_id: int, query: str, automatic_lookup_id: int, audit: AuditEntry
    ) -> bool:
        stored = self._own(case_id)
        if stored is None or query not in stored.numbers:
            return False
        stored.numbers[query] = replace(
            stored.numbers[query],
            follow=CaseFollow(automatic_lookup_id, (540, 600), "2026-12-07", True),
        )
        self.audits.append(audit)
        return True

    async def track(self, case_id: int, query: str, include_all: bool) -> list[TrackPoint] | None:
        stored = self._visible(case_id)
        if stored is None or query not in stored.numbers:
            return None
        points = self.points.get(query, [])
        return points if include_all else [point for point in points if point.in_case]

    async def history_numbers(
        self, case_id: int, prefix: str, limit: int, *, located: bool | None = None
    ) -> list[HistoryNumber]:
        stored = self._visible(case_id)
        found = [
            HistoryNumber(
                query=query,
                lookups=len(points),
                located=sum(1 for point in points if point.located),
                last_at=max(point.at for point in points),
                in_case=stored is not None and query in stored.numbers,
            )
            for query, points in self.history.items()
            if query.startswith(prefix)
            and points
            and any(_passes(point, located) for point in points)
        ]
        return sorted(found, key=lambda item: item.last_at, reverse=True)[:limit]

    async def history_lookups(
        self,
        case_id: int,
        query: str,
        before: int | None,
        limit: int,
        *,
        located: bool | None = None,
    ) -> list[TrackPoint]:
        stored = self._visible(case_id)
        links = stored.links if stored else set()
        points = sorted(self.history.get(query, []), key=lambda p: p.lookup_id, reverse=True)
        return [
            replace(point, in_case=point.lookup_id in links)
            for point in points
            if (before is None or point.lookup_id < before) and _passes(point, located)
        ][:limit]


def _passes(point: TrackPoint, located: bool | None) -> bool:
    """Si la consulta pasa el filtro «con ubicación / sin ubicación / todas»."""
    return located is None or point.located is located
