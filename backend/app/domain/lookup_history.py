"""Cómo se lee el historial de consultas de una persona.

Benji, 29/11/2026: «permitas ver el historial de todas mis búsquedas». Cada
consulta ya quedaba en la bitácora (``lookups``); aquí se define cómo la ve
quien la hizo: de la más nueva a la más vieja, por páginas, con todas sus
salidas (con ubicación, sin coordenadas, fuera de alcance, con error o
cancelada), filtros por compañía y por resultado (exitosas: las que trajeron
un punto; sin éxito: todas las demás) y un buscador por número (solo las que
contienen los dígitos escritos).

No hace: no lee la base ni decide quién puede verla (eso es de
``app.application.use_cases.lookup_history`` y de la migración 0004).
"""

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from app.domain.errors import InvalidRequestError
from app.domain.lookup import Location, LookupSource, LookupStatus

# Las mismas medidas que la bitácora de «Accesos» (``domain/audit_trail.py``):
# 50 llenan la lista sin hacerla pesada; el tope evita pedir la tabla entera.
DEFAULT_PAGE_SIZE = 50
MAX_PAGE_SIZE = 200
# Un número tiene 10 dígitos: buscar más no encontraría nada.
MAX_DIGITS = 10


class HistoryOutcome(StrEnum):
    """Cómo salió la consulta, para el filtro «Resultado» del historial.

    Benji, 04/12/2026: «poder definir si queremos ver … los exitosos, no
    exitosos». Exitosa es la que trajo un punto (``found``), la misma que la
    pantalla pinta en verde; todas las demás (sin coordenadas, fuera de
    alcance, con error o canceladas) van en rojo y son «sin éxito».
    """

    SUCCESS = "success"
    FAILURE = "failure"


_SUCCESS_STATUSES = frozenset({LookupStatus.FOUND})
_FAILURE_STATUSES = frozenset(LookupStatus) - _SUCCESS_STATUSES


@dataclass(frozen=True, slots=True)
class LookupRecord:
    """Una consulta de la bitácora, tal como la ve quien la hizo.

    Attributes:
        lookup_id: Id de la consulta (crece con el tiempo: sirve de cursor).
        created_at: Cuándo terminó (UTC).
        source: La compañía consultada.
        query: El número consultado.
        status: Cómo terminó.
        result: El resultado normalizado, si la compañía trajo datos.
        duration_ms: Cuánto tardó, en milisegundos.
        automatic: Si la hizo una búsqueda automática (F6).
    """

    lookup_id: int
    created_at: datetime
    source: LookupSource
    query: str
    status: LookupStatus
    result: Location | None
    duration_ms: int
    automatic: bool = False


@dataclass(frozen=True, slots=True)
class HistoryQuery:
    """Qué parte del historial se quiere ver.

    Attributes:
        located: Solo las que trajeron un punto (``found``); es lo mismo que
            ``outcome=SUCCESS`` y se queda por los clientes de antes.
        digits: Solo los números que contienen estos dígitos (Benji,
            29/11/2026: «un recuadro de búsqueda para que el usuario pueda
            escribir el número»); ``None`` es sin filtro.
        before: Solo consultas con id menor (la página siguiente).
        limit: Cuántas como máximo.
        source: Solo las de esta compañía; ``None`` es de las dos.
        outcome: Solo las exitosas o solo las que no; ``None`` es todas.

    Raises:
        InvalidRequestError: Si pide «solo con ubicación» y «sin éxito» a la
            vez (no habría ninguna).
    """

    located: bool = False
    digits: str | None = None
    before: int | None = None
    limit: int = DEFAULT_PAGE_SIZE
    source: LookupSource | None = None
    outcome: HistoryOutcome | None = None

    def __post_init__(self) -> None:
        if self.located and self.outcome is HistoryOutcome.FAILURE:
            msg = "«Solo con ubicación» y «Sin éxito» no pueden ir juntos."
            raise InvalidRequestError(msg)

    @property
    def size(self) -> int:
        """``limit`` dentro de 1 y ``MAX_PAGE_SIZE``."""
        return min(max(self.limit, 1), MAX_PAGE_SIZE)

    @property
    def statuses(self) -> frozenset[LookupStatus]:
        """Los estados que entran con el filtro de resultado (todos sin él).

        Example:
            >>> sorted(HistoryQuery(outcome=HistoryOutcome.SUCCESS).statuses)
            [<LookupStatus.FOUND: 'found'>]
        """
        if self.located or self.outcome is HistoryOutcome.SUCCESS:
            return _SUCCESS_STATUSES
        if self.outcome is HistoryOutcome.FAILURE:
            return _FAILURE_STATUSES
        return frozenset(LookupStatus)


@dataclass(frozen=True, slots=True)
class HistoryPage:
    """Una página del historial, de la más nueva a la más vieja.

    Attributes:
        items: Las consultas de la página.
        next_before: Cursor de la página siguiente; ``None`` si ya no hay más.
    """

    items: tuple[LookupRecord, ...]
    next_before: int | None


def digits_filter(raw: str | None) -> str | None:
    """Los dígitos que escribió la persona en el buscador del historial.

    Solo cuentan los dígitos: «55 12-34» busca ``551234``. Así el filtro
    nunca lleva comodines ni nada que no sea un número.

    Args:
        raw: Lo que escribió, tal cual (puede traer espacios o guiones).

    Returns:
        Los dígitos, o ``None`` si no escribió ninguno (sin filtro).

    Raises:
        InvalidRequestError: Si pasa de ``MAX_DIGITS`` dígitos.

    Example:
        >>> digits_filter(" 55 12-34 ")
        '551234'
    """
    digits = "".join(ch for ch in raw or "" if "0" <= ch <= "9")
    if len(digits) > MAX_DIGITS:
        msg = f"Un número tiene {MAX_DIGITS} dígitos; escribiste {len(digits)}."
        raise InvalidRequestError(msg)
    return digits or None
