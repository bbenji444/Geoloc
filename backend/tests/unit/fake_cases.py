"""Carpetas de casos en memoria (para pruebas): las de quien pide y, si se siembran, ajenas."""

from dataclasses import dataclass, field, replace
from datetime import UTC, datetime

from app.application.audit import AuditEntry
from app.application.ports.cases import CaseDetail, CaseFollow, CaseNumber, CaseSummary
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
        self, case_id: int, query: str, label: str, lookup_id: int | None, audit: AuditEntry
    ) -> bool:
        stored = self._own(case_id)
        if stored is None:
            return False
        current = stored.numbers.get(query)
        if current is None:
            stored.numbers[query] = CaseNumber(query, label, NOW, 0, None, None)
        elif label:
            stored.numbers[query] = replace(current, label=label)
        if lookup_id is not None:
            stored.links.add(lookup_id)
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
