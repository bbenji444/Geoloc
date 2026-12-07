"""Puerto de los créditos de consulta: saldos y solicitudes (ADR-0010).

``CreditsPort`` guarda el saldo de cada persona, sus solicitudes y la
bitácora de auditoría de cada cambio, en la misma transacción.

No hace: no decide quién puede qué ni cuánto cuesta una consulta
(``ManageCredits`` y ``app/domain/credits.py``).
"""

from dataclasses import dataclass
from typing import Protocol

from app.application.audit import AuditEntry
from app.domain.access import AuthUser
from app.domain.credits import CreditRequest


@dataclass(frozen=True, slots=True)
class PersonCredits:
    """Los créditos de una persona, como los ve un superusuario.

    Attributes:
        user_id: La persona.
        balance: Su saldo, o ``None`` si es superusuario (ilimitados).
    """

    user_id: int
    balance: int | None


class CreditGatePort(Protocol):
    """Lo que ``RunLookup`` necesita de los créditos: revisar y cobrar."""

    async def check(self, user: AuthUser, wanted: int = 1) -> None:
        """Corta si no alcanzan los créditos para ``wanted`` consultas.

        Raises:
            InsufficientCreditsError: Si no alcanzan.
        """
        ...

    async def charge(self, user: AuthUser) -> None:
        """Cobra una consulta respondida."""
        ...


class CreditsPort(Protocol):
    """Dónde viven los saldos y las solicitudes."""

    async def balance(self, user_id: int) -> int:
        """El saldo de una persona (0 si nunca tuvo).

        Lo lee como el sistema: el cobro de una búsqueda automática no corre
        a nombre de nadie.
        """
        ...

    async def charge(self, user_id: int, amount: int) -> int:
        """Descuenta créditos sin bajar de 0 y devuelve el saldo que queda.

        Es una sola sentencia: dos consultas que terminan a la vez no se
        pisan.
        """
        ...

    async def requests_of(self, user_id: int, limit: int) -> list[CreditRequest]:
        """Las solicitudes de una persona, de la más nueva a la más vieja."""
        ...

    async def add_request(
        self, user_id: int, amount: int, note: str, audit: AuditEntry
    ) -> CreditRequest:
        """Guarda una solicitud pendiente de la persona (con su auditoría)."""
        ...

    async def all_requests(self, limit: int) -> list[CreditRequest]:
        """Todas las solicitudes: las pendientes primero y luego las más nuevas."""
        ...

    async def decide(
        self, request_id: int, approve: bool, decided_by: int, audit: AuditEntry
    ) -> CreditRequest:
        """Aprueba (suma al saldo) o rechaza una solicitud pendiente.

        Raises:
            CreditRequestClosedError: Si no existe o ya se decidió.
        """
        ...

    async def people(self) -> list[PersonCredits]:
        """El saldo de cada persona activa (``None`` para los superusuarios)."""
        ...

    async def set_balance(self, user_id: int, balance: int, audit: AuditEntry) -> PersonCredits:
        """Deja a una persona con ese saldo (con su auditoría).

        Raises:
            NotFoundError: Si la persona no existe o está dada de baja.
            InvalidCreditBalanceError: Si es superusuario (no usa saldo).
        """
        ...
