"""Créditos de consulta (ADR-0010; Benji, 07/12/2026).

Lo que decidió Benji:

- cada consulta que **respondió la compañía** (con o sin ubicación, o «no
  está») gasta 1 crédito; un error de la compañía o una consulta cancelada
  no gastan. En modo automático (Telcel y Altán a la vez) se cobra una sola
  vez por número;
- los superusuarios tienen créditos **ilimitados**;
- una persona nueva empieza en **0**: un superusuario le asigna los créditos;
- para tener más, la persona **pide** una cantidad y un superusuario la
  aprueba (se le suman) o la rechaza; el pago es por fuera;
- sin créditos no se consulta: Localizar lo rechaza antes de preguntar a la
  compañía y una búsqueda automática se salta la corrida y avisa.

Aquí solo van las reglas y los datos; no conoce la base ni HTTP.
"""

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from app.domain.access import AuthUser
from app.domain.errors import ConflictError, InvalidRequestError

# Lo que cuesta cada consulta respondida (Benji: «cada consulta es igual a
# un crédito»).
CREDITS_PER_LOOKUP = 1
# Lo más que se puede pedir de una vez (el mismo tope de la pantalla,
# `MAX_CREDIT_REQUEST` en frontend/src/services/credits.ts).
MAX_CREDIT_REQUEST = 100_000
# Lo más que se le puede asignar a una persona (cabe de sobra en `integer`).
MAX_CREDIT_BALANCE = 1_000_000_000
# Largo máximo de la nota de una solicitud (`CREDIT_NOTE_MAX_CHARS`).
CREDIT_NOTE_MAX_CHARS = 120


class CreditRequestStatus(StrEnum):
    """Cómo va una solicitud de créditos."""

    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


@dataclass(frozen=True, slots=True)
class CreditRequest:
    """Una solicitud de créditos de una persona.

    Attributes:
        request_id: Id de la solicitud.
        user_id: Quién la pidió.
        display_name: Su nombre (para la lista de los superusuarios).
        amount: Cuántos pidió.
        note: Para qué (vacía si no dijo).
        status: Pendiente, aprobada o rechazada.
        created_at: Cuándo la pidió.
        decided_at: Cuándo se aprobó o rechazó (``None`` si sigue pendiente).
    """

    request_id: int
    user_id: int
    display_name: str
    amount: int
    note: str
    status: CreditRequestStatus
    created_at: datetime
    decided_at: datetime | None


class InsufficientCreditsError(ConflictError):
    """La persona no tiene créditos para esta consulta (responde 409).

    No es un error de la compañía: el reloj de las automáticas la deja como
    corrida fallida con este mensaje (y lo avisa), no como error de fuente.
    """

    code = "insufficient_credits"


class CreditRequestClosedError(ConflictError):
    """La solicitud ya se aprobó o rechazó (o no existe)."""

    code = "credit_request_closed"


class InvalidCreditRequestError(InvalidRequestError):
    """La cantidad pedida no sirve."""

    code = "invalid_credit_request"


class InvalidCreditBalanceError(InvalidRequestError):
    """El saldo que se quiere asignar no sirve."""

    code = "invalid_credit_balance"


def is_unlimited(user: AuthUser) -> bool:
    """Si la persona no gasta créditos (los superusuarios)."""
    return user.is_superuser


def check_request(amount: int, note: str) -> str:
    """Revisa una solicitud y devuelve la nota limpia.

    Args:
        amount: Cuántos créditos pide.
        note: Para qué (opcional).

    Returns:
        La nota sin espacios de más y recortada a ``CREDIT_NOTE_MAX_CHARS``.

    Raises:
        InvalidCreditRequestError: Si la cantidad no es de 1 a ``MAX_CREDIT_REQUEST``.

    Example:
        >>> check_request(50, "  Caso 1  ")
        'Caso 1'
    """
    if amount < 1 or amount > MAX_CREDIT_REQUEST:
        raise InvalidCreditRequestError(f"Pide entre 1 y {MAX_CREDIT_REQUEST:,} créditos.")
    return note.strip()[:CREDIT_NOTE_MAX_CHARS]


def check_balance(balance: int) -> int:
    """Revisa un saldo que asigna un superusuario.

    Raises:
        InvalidCreditBalanceError: Si no es un entero de 0 a ``MAX_CREDIT_BALANCE``.
    """
    if balance < 0 or balance > MAX_CREDIT_BALANCE:
        raise InvalidCreditBalanceError("Escribe un número entero de 0 o más.")
    return balance


def check_enough(balance: int, wanted: int) -> None:
    """Revisa que alcancen los créditos para ``wanted`` consultas.

    Args:
        balance: Los que tiene la persona.
        wanted: Las consultas que tendría en curso con esta (cada una cuesta
            ``CREDITS_PER_LOOKUP``).

    Raises:
        InsufficientCreditsError: Si no alcanzan.
    """
    if balance >= wanted * CREDITS_PER_LOOKUP:
        return
    if balance <= 0:
        raise InsufficientCreditsError(
            "Te quedaste sin créditos: pide más en «Mis créditos» para seguir consultando."
        )
    raise InsufficientCreditsError(
        f"No te alcanzan los créditos: te quedan {balance} y cada consulta gasta 1."
    )
