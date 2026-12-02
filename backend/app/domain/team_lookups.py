"""Cómo ve un superusuario las búsquedas de todas las personas.

Benji, 01/12/2026: «cada usuario ve sus propias carpetas pero los
superusuarios podemos ver a todos los usuarios y todo su historial de
búsquedas con filtrador para saber qué está buscando cada uno, búsquedas
exitosas y fallidas, etc.».

Cada consulta ya quedaba en la bitácora (``lookups``). El historial de cada
quien (``lookup_history.py``) muestra solo las propias; aquí se define la
vista de «Accesos» → «Búsquedas»: las de todos, con quién la hizo, sus
filtros (persona, estado, compañía, días, número y si fue a mano o
automática) y un resumen por persona (cuántas, cuántas con ubicación y la
última).

No hace: no lee la base, no decide quién puede verla (eso es del caso de
uso, ``ReadTeamLookups``) ni escribe en la bitácora de auditoría.
"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, tzinfo
from enum import StrEnum

from app.domain.errors import InvalidRequestError
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.lookup_history import LookupRecord

# Las mismas medidas que el historial propio y la bitácora de «Accesos».
DEFAULT_PAGE_SIZE = 50
MAX_PAGE_SIZE = 200
# Un año de días basta para cualquier revisión; más que eso es un error de
# captura (un año de 2062) y obligaría a recorrer la tabla entera.
MAX_RANGE_DAYS = 366


class LookupOrigin(StrEnum):
    """Quién lanzó la consulta: la persona o una búsqueda automática (F6)."""

    MANUAL = "manual"
    AUTOMATIC = "automatic"


class ReviewPurpose(StrEnum):
    """Para qué se abre la vista; cambia la acción en la bitácora de auditoría."""

    VIEW = "view"
    EXPORT = "export"


@dataclass(frozen=True, slots=True)
class TeamLookupFilters:
    """Qué búsquedas se quieren ver.

    Todos los campos en ``None`` (o vacíos) son «sin filtro».

    Attributes:
        user_id: Solo las de esta persona (id en ``users``).
        statuses: Solo las que terminaron así; vacío es todas.
        source: Solo las de esta compañía.
        date_from: Desde este día (inclusive), en hora de la Ciudad de México.
        date_to: Hasta este día (inclusive), en hora de la Ciudad de México.
        digits: Solo los números que contienen estos dígitos (ya limpios con
            ``digits_filter``).
        origin: Solo las hechas a mano o solo las automáticas.

    Raises:
        InvalidRequestError: Si ``date_to`` es anterior a ``date_from`` o el
            rango pasa de ``MAX_RANGE_DAYS``.
    """

    user_id: int | None = None
    statuses: tuple[LookupStatus, ...] = ()
    source: LookupSource | None = None
    date_from: date | None = None
    date_to: date | None = None
    digits: str | None = None
    origin: LookupOrigin | None = None

    def __post_init__(self) -> None:
        """Revisa que el rango de días tenga sentido."""
        if self.date_from is None or self.date_to is None:
            return
        if self.date_to < self.date_from:
            msg = "La fecha «hasta» es anterior a la fecha «desde»."
            raise InvalidRequestError(msg)
        if (self.date_to - self.date_from).days >= MAX_RANGE_DAYS:
            msg = f"El rango de fechas puede ser de hasta {MAX_RANGE_DAYS} días."
            raise InvalidRequestError(msg)

    @property
    def status_values(self) -> tuple[str, ...]:
        """Los estados pedidos como texto; sin filtro, todos los que conoce el dominio."""
        wanted = self.statuses or tuple(LookupStatus)
        return tuple(status.value for status in wanted)

    def window(self, zone: tzinfo) -> tuple[datetime | None, datetime | None]:
        """El rango de días como instantes, para comparar con ``created_at``.

        Args:
            zone: Zona en la que piensa la persona (la Ciudad de México).

        Returns:
            ``(desde, hasta)``: desde la medianoche de ``date_from``
            (inclusive) hasta la medianoche del día siguiente a ``date_to``
            (exclusive). ``None`` donde no hay filtro.

        Example:
            Del 1 al 1 de diciembre son las 24 horas de ese día en la Ciudad
            de México, aunque en UTC empiecen a las 06:00.
        """
        since = datetime.combine(self.date_from, time.min, zone) if self.date_from else None
        until = (
            datetime.combine(self.date_to + timedelta(days=1), time.min, zone)
            if self.date_to
            else None
        )
        return since, until

    def audit_details(self) -> dict[str, object]:
        """Los filtros, en español, para el registro de la bitácora de auditoría.

        Solo los que se usaron. El número sí va: la bitácora de auditoría es el
        único lugar donde puede quedar (CLAUDE.md §6.1 y §8), y es justo lo
        que se quiere saber («qué buscó el superusuario»).

        Returns:
            Un diccionario listo para guardarse como JSON.
        """
        details: dict[str, object] = {}
        if self.user_id is not None:
            details["persona"] = self.user_id
        if self.statuses:
            details["estados"] = [status.value for status in self.statuses]
        if self.source is not None:
            details["compania"] = self.source.value
        if self.date_from is not None:
            details["desde"] = self.date_from.isoformat()
        if self.date_to is not None:
            details["hasta"] = self.date_to.isoformat()
        if self.digits is not None:
            details["numero"] = self.digits
        if self.origin is not None:
            details["origen"] = self.origin.value
        return details


@dataclass(frozen=True, slots=True)
class TeamLookupRecord:
    """Una consulta de la bitácora con quién la hizo.

    Attributes:
        record: La consulta, igual que en el historial propio.
        user_id: Id de quien la hizo.
        username: Su usuario.
        display_name: Su nombre en «Accesos».
        via_gateway: Si entró por Oráculo.
    """

    record: LookupRecord
    user_id: int
    username: str
    display_name: str
    via_gateway: bool


@dataclass(frozen=True, slots=True)
class PersonSummary:
    """Cuánto buscó una persona con los filtros puestos.

    Attributes:
        user_id: Id de la persona.
        username: Su usuario.
        display_name: Su nombre.
        total: Cuántas consultas.
        found: Cuántas trajeron un punto en el mapa (las exitosas).
        without_coordinates: Cuántas respondieron sin ubicación.
        not_found: Cuántas quedaron fuera de alcance.
        errors: Cuántas fallaron por la compañía.
        cancelled: Cuántas se cancelaron.
        automatic: Cuántas lanzó una búsqueda automática.
        last_at: La más reciente (UTC).
    """

    user_id: int
    username: str
    display_name: str
    total: int
    found: int
    without_coordinates: int
    not_found: int
    errors: int
    cancelled: int
    automatic: int
    last_at: datetime

    @property
    def success_rate(self) -> float:
        """Qué parte trajo un punto, de 0 a 1 (exitosa = con ubicación, como el historial)."""
        return self.found / self.total if self.total else 0.0


@dataclass(frozen=True, slots=True)
class TeamLookupPage:
    """Una página de la vista, de la más nueva a la más vieja.

    Attributes:
        items: Las consultas de la página.
        next_before: Cursor de la página siguiente; ``None`` si ya no hay más.
        summary: El resumen por persona; solo en la primera página (``None``
            en las demás: no cambia al avanzar).
    """

    items: tuple[TeamLookupRecord, ...]
    next_before: int | None
    summary: tuple[PersonSummary, ...] | None


def page_size(limit: int) -> int:
    """``limit`` dentro de 1 y ``MAX_PAGE_SIZE``."""
    return min(max(limit, 1), MAX_PAGE_SIZE)
