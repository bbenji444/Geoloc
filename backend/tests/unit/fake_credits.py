"""Saldos y solicitudes de créditos en memoria, para las pruebas (``CreditsPort``)."""

from dataclasses import replace
from datetime import UTC, datetime

from app.application.audit import AuditEntry
from app.application.ports.credits import PersonCredits
from app.domain.access import AuthUser
from app.domain.credits import (
    CreditRequest,
    CreditRequestClosedError,
    CreditRequestStatus,
    InvalidCreditBalanceError,
)
from app.domain.errors import NotFoundError

WHEN = datetime(2026, 12, 7, 18, 0, tzinfo=UTC)


class FakeCredits:
    """Como ``PostgresCredits``, sin base.

    Args:
        people: Las personas activas (su rol dice si son ilimitadas).
        balances: Saldos de arranque por id de persona.
    """

    def __init__(
        self, people: list[AuthUser] | None = None, balances: dict[int, int] | None = None
    ) -> None:
        self.people_list = list(people or [])
        self.balances = dict(balances or {})
        self.requests: list[CreditRequest] = []
        self.audits: list[AuditEntry] = []
        self.charges: list[int] = []
        self.fail_charge = False

    async def balance(self, user_id: int) -> int:
        return self.balances.get(user_id, 0)

    async def charge(self, user_id: int, amount: int) -> int:
        if self.fail_charge:
            msg = "la base no respondió"
            raise RuntimeError(msg)
        self.charges.append(user_id)
        if user_id in self.balances:
            self.balances[user_id] = max(0, self.balances[user_id] - amount)
        return self.balances.get(user_id, 0)

    async def requests_of(self, user_id: int, limit: int) -> list[CreditRequest]:
        mine = [item for item in self.requests if item.user_id == user_id]
        return sorted(mine, key=lambda item: -item.request_id)[:limit]

    async def add_request(
        self, user_id: int, amount: int, note: str, audit: AuditEntry
    ) -> CreditRequest:
        created = CreditRequest(
            request_id=len(self.requests) + 1,
            user_id=user_id,
            display_name="",
            amount=amount,
            note=note,
            status=CreditRequestStatus.PENDING,
            created_at=WHEN,
            decided_at=None,
        )
        self.requests.append(created)
        self.audits.append(audit)
        return created

    async def all_requests(self, limit: int) -> list[CreditRequest]:
        ordered = sorted(
            self.requests,
            key=lambda item: (item.status is not CreditRequestStatus.PENDING, -item.request_id),
        )
        return ordered[:limit]

    async def decide(
        self, request_id: int, approve: bool, decided_by: int, audit: AuditEntry
    ) -> CreditRequest:
        for index, item in enumerate(self.requests):
            if item.request_id == request_id and item.status is CreditRequestStatus.PENDING:
                status = CreditRequestStatus.APPROVED if approve else CreditRequestStatus.REJECTED
                decided = replace(item, status=status, decided_at=WHEN)
                self.requests[index] = decided
                if approve:
                    self.balances[item.user_id] = self.balances.get(item.user_id, 0) + item.amount
                self.audits.append(audit)
                return decided
        raise CreditRequestClosedError("Esa solicitud ya se aprobó o rechazó.")

    async def people(self) -> list[PersonCredits]:
        return [
            PersonCredits(
                person.user_id,
                None if person.is_superuser else self.balances.get(person.user_id, 0),
            )
            for person in self.people_list
        ]

    async def set_balance(self, user_id: int, balance: int, audit: AuditEntry) -> PersonCredits:
        person = next((p for p in self.people_list if p.user_id == user_id), None)
        if person is None:
            raise NotFoundError("Esa persona no existe o ya se dio de baja.")
        if person.is_superuser:
            raise InvalidCreditBalanceError("Los superusuarios tienen créditos ilimitados.")
        self.balances[user_id] = balance
        self.audits.append(audit)
        return PersonCredits(user_id, balance)
