"""Créditos de consulta: ver, pedir, aprobar, asignar y cobrar (ADR-0010).

- Cada persona ve su saldo y sus solicitudes, y pide más.
- Un superusuario ve todas las solicitudes, las aprueba (se suman al saldo)
  o rechaza, y asigna el saldo de cualquier persona.
- ``RunLookup`` pregunta antes de consultar si alcanzan (``check``) y cobra
  1 crédito por cada consulta que respondió la compañía (``charge``).

Los superusuarios no gastan: tienen créditos ilimitados.

No hace: no conoce HTTP ni la base.
"""

import logging
from dataclasses import dataclass, replace

from app.application.audit import Actor, AuditEntry
from app.application.ports.credits import CreditsPort, PersonCredits
from app.application.use_cases.access import require_superuser
from app.domain.access import AuthUser
from app.domain.credits import (
    CREDITS_PER_LOOKUP,
    CreditRequest,
    check_balance,
    check_enough,
    check_request,
    is_unlimited,
)

logger = logging.getLogger(__name__)

ACTION_REQUESTED = "credit.requested"
ACTION_APPROVED = "credit.approved"
ACTION_REJECTED = "credit.rejected"
ACTION_BALANCE_SET = "credit.balance_set"
# Las solicitudes que se muestran: de sobra para una persona o para revisar.
REQUESTS_SHOWN = 200


@dataclass(frozen=True, slots=True)
class MyCredits:
    """Lo que ve una persona en «Mis créditos».

    Attributes:
        balance: Su saldo, o ``None`` si es superusuario (ilimitados).
        requests: Sus solicitudes, de la más nueva a la más vieja.
    """

    balance: int | None
    requests: list[CreditRequest]


class ManageCredits:
    """Saldos y solicitudes de créditos.

    Args:
        store: Dónde viven los saldos y las solicitudes.
    """

    def __init__(self, store: CreditsPort) -> None:
        self._store = store

    async def mine(self, user: AuthUser) -> MyCredits:
        """El saldo y las solicitudes de la persona."""
        balance = None if is_unlimited(user) else await self._store.balance(user.user_id)
        requests = await self._store.requests_of(user.user_id, REQUESTS_SHOWN)
        # Una persona normal no lee ``users``: su nombre lo sabemos nosotros.
        named = [replace(item, display_name=user.display_name) for item in requests]
        return MyCredits(balance=balance, requests=named)

    async def ask(
        self, user: AuthUser, amount: int, note: str, ip: str | None = None
    ) -> CreditRequest:
        """Pide más créditos (queda pendiente hasta que un superusuario decida).

        Raises:
            InvalidCreditRequestError: Si la cantidad no sirve.
        """
        clean = check_request(amount, note)
        audit = AuditEntry(
            Actor(user.username, ip), ACTION_REQUESTED, {"amount": amount, "note": clean}
        )
        created = await self._store.add_request(user.user_id, amount, clean, audit)
        return replace(created, display_name=user.display_name)

    async def all_requests(self, user: AuthUser) -> list[CreditRequest]:
        """Todas las solicitudes, pendientes primero (solo superusuarios).

        Raises:
            ForbiddenError: Si no es superusuario.
        """
        require_superuser(user)
        return await self._store.all_requests(REQUESTS_SHOWN)

    async def decide(
        self, user: AuthUser, request_id: int, approve: bool, ip: str | None = None
    ) -> CreditRequest:
        """Aprueba o rechaza una solicitud pendiente (solo superusuarios).

        Raises:
            ForbiddenError: Si no es superusuario.
            CreditRequestClosedError: Si no existe o ya se decidió.
        """
        require_superuser(user)
        action = ACTION_APPROVED if approve else ACTION_REJECTED
        audit = AuditEntry(Actor(user.username, ip), action, {"request_id": request_id})
        return await self._store.decide(request_id, approve, user.user_id, audit)

    async def people(self, user: AuthUser) -> list[PersonCredits]:
        """El saldo de cada persona activa (solo superusuarios).

        Raises:
            ForbiddenError: Si no es superusuario.
        """
        require_superuser(user)
        return await self._store.people()

    async def set_balance(
        self, user: AuthUser, user_id: int, balance: int, ip: str | None = None
    ) -> PersonCredits:
        """Deja a una persona con ese saldo (solo superusuarios).

        Raises:
            ForbiddenError: Si no es superusuario.
            InvalidCreditBalanceError: Si el saldo no sirve o la persona es
                superusuario.
            NotFoundError: Si la persona no existe.
        """
        require_superuser(user)
        audit = AuditEntry(Actor(user.username, ip), ACTION_BALANCE_SET, {})
        return await self._store.set_balance(user_id, check_balance(balance), audit)

    async def check(self, user: AuthUser, wanted: int = 1) -> None:
        """Revisa, sin cobrar, que alcancen los créditos para ``wanted`` consultas.

        Args:
            user: Quién consulta.
            wanted: Las consultas que tendría en curso contando esta.

        Raises:
            InsufficientCreditsError: Si no alcanzan.
        """
        if is_unlimited(user):
            return
        check_enough(await self._store.balance(user.user_id), wanted)

    async def charge(self, user: AuthUser) -> None:
        """Cobra una consulta respondida (nada si es superusuario)."""
        if is_unlimited(user):
            return
        left = await self._store.charge(user.user_id, CREDITS_PER_LOOKUP)
        # Solo ids y números de créditos, nunca el número consultado.
        logger.info("Crédito cobrado", extra={"user_id": user.user_id, "left": left})


class NoCredits:
    """Sin créditos que cuidar: todo alcanza y nada se cobra.

    Es lo que usa ``RunLookup`` cuando no le pasan créditos (las pruebas de
    antes de los créditos y las herramientas de consola).
    """

    async def check(self, user: AuthUser, wanted: int = 1) -> None:
        """Siempre alcanza."""

    async def charge(self, user: AuthUser) -> None:
        """No cobra."""


NO_CREDITS = NoCredits()
