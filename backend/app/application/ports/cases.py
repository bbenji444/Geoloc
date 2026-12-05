"""Puerto de las carpetas de casos (F7, ADR-0003).

``CaseStorePort`` guarda y lee las carpetas a nombre de la persona de la
petición. La persona sale del contexto de la petición (``access_scope``), no
de un parámetro: la seguridad por filas de la migración 0006 deja leer las
propias (y todas al superusuario) y cambiar **solo las propias**. Cada cambio
se guarda con su registro de auditoría en la misma transacción.

También busca en el historial **propio** los números y las consultas que se
pueden ligar a una carpeta («Agregar número» con su desplegable).

No hace: no decide reglas (``domain/cases.py``) ni crea las búsquedas
automáticas del seguimiento (``ManageAutomaticLookups``).
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from app.application.audit import AuditEntry
from app.domain.cases import CaseDraft, CaseStatus, TrackPoint


@dataclass(frozen=True, slots=True)
class CaseFollow:
    """El seguimiento automático de un número de la carpeta (una búsqueda F6).

    Attributes:
        automatic_lookup_id: La búsqueda automática.
        times: Sus horas (minutos del día).
        ends_on_iso: Su último día, ``AAAA-MM-DD``.
        is_active: Si sigue prendida (y sin borrar).
    """

    automatic_lookup_id: int
    times: tuple[int, ...]
    ends_on_iso: str
    is_active: bool


@dataclass(frozen=True, slots=True)
class CaseNumber:
    """Un número dentro de una carpeta.

    Attributes:
        query: Sus 10 dígitos.
        label: Etiqueta libre («Sospechoso 1»).
        added_at: Desde cuándo está en la carpeta (sus consultas desde ahí
            cuentan para el caso).
        linked: Cuántas consultas suyas cuentan para el caso.
        last_at: Su consulta más reciente que cuenta, si hay.
        follow: Su seguimiento automático, si se creó desde la carpeta.
    """

    query: str
    label: str
    added_at: datetime
    linked: int
    last_at: datetime | None
    follow: CaseFollow | None


@dataclass(frozen=True, slots=True)
class LookupLinks:
    """Qué consultas del historial se ligan a mano al agregar un número.

    Attributes:
        ids: Las elegidas en la lista (``lookups.id``).
        every: Todas las suyas de ese número (la casilla «Todas»), aunque no
            se hayan cargado en la pantalla.
        located: Con ``every``, el filtro que se veía en la lista: ``True``
            solo las que traen coordenadas, ``False`` solo las que no y
            ``None`` todas. Las elegidas una por una (``ids``) se ligan
            siempre.
    """

    ids: tuple[int, ...] = ()
    every: bool = False
    located: bool | None = None

    @property
    def any(self) -> bool:
        """Si hay algo que ligar."""
        return self.every or bool(self.ids)


@dataclass(frozen=True, slots=True)
class HistoryNumber:
    """Un número del historial propio que empieza con lo que se escribió.

    Attributes:
        query: Sus 10 dígitos.
        lookups: Cuántas consultas suyas hay (sin las canceladas).
        located: Cuántas de ellas traen coordenadas.
        last_at: La más reciente.
        in_case: Si ya está en la carpeta.
    """

    query: str
    lookups: int
    located: int
    last_at: datetime
    in_case: bool


@dataclass(frozen=True, slots=True)
class CaseSummary:
    """Una carpeta en la lista.

    Attributes:
        case_id: Su id.
        own: Si es de quien pide (la única persona que la cambia).
        owner_username: Quién la creó; solo lo ve el superusuario (``users``
            no la lee nadie más), ``None`` para los demás.
        owner_name: Su nombre para mostrar, con la misma regla.
        draft: Nombre, notas y estado.
        created_at: Cuándo se creó.
        updated_at: Último cambio.
        closed_at: Cuándo se cerró (``None`` si está abierta).
        numbers: Los números que tiene (solo los dígitos).
    """

    case_id: int
    own: bool
    owner_username: str | None
    owner_name: str | None
    draft: CaseDraft
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None
    numbers: tuple[str, ...]

    @property
    def status(self) -> CaseStatus:
        """Abierta o cerrada."""
        return self.draft.status


@dataclass(frozen=True, slots=True)
class CaseDetail:
    """Una carpeta abierta: la de la lista y sus números con detalle.

    Attributes:
        summary: Lo de la lista.
        numbers: Sus números, del más reciente al más viejo.
    """

    summary: CaseSummary
    numbers: tuple[CaseNumber, ...]


class CaseStorePort(Protocol):
    """Las carpetas de casos, vistas por quien pide."""

    async def list_cases(self) -> list[CaseSummary]:
        """Las que puede ver, de la más reciente a la más vieja (sin borradas)."""
        ...

    async def get_case(self, case_id: int) -> CaseDetail | None:
        """Una que puede ver, o ``None`` si no existe o no puede verla."""
        ...

    async def create_case(self, draft: CaseDraft, audit: AuditEntry) -> int:
        """Guarda una nueva de quien pide.

        Returns:
            Su id.
        """
        ...

    async def update_case(self, case_id: int, draft: CaseDraft, audit: AuditEntry) -> bool:
        """Cambia nombre, notas o estado de una propia.

        Returns:
            ``False`` si no existe o no es suya.
        """
        ...

    async def delete_case(self, case_id: int, audit: AuditEntry) -> bool:
        """La marca como borrada (``deleted_at``); sus consultas no se tocan.

        Returns:
            ``False`` si no existe o no es suya.
        """
        ...

    async def add_number(
        self,
        case_id: int,
        query: str,
        label: str,
        links: LookupLinks,
        audit: AuditEntry,
    ) -> bool:
        """Agrega un número a una propia (si ya estaba, cambia su etiqueta).

        Args:
            case_id: La carpeta.
            query: Los 10 dígitos.
            label: Su etiqueta (vacía = la deja como estaba si ya existía).
            links: Las consultas suyas que se ligan al caso (las que se
                eligieron en el historial o la ficha, o todas); se ignoran
                las que no son de quien pide o son de otro número.
            audit: Su registro de auditoría.

        Returns:
            ``False`` si la carpeta no existe o no es suya.
        """
        ...

    async def remove_number(self, case_id: int, query: str, audit: AuditEntry) -> bool:
        """Quita un número de una propia (sus consultas siguen en el historial).

        Returns:
            ``False`` si la carpeta no es suya o el número no estaba.
        """
        ...

    async def set_label(self, case_id: int, query: str, label: str, audit: AuditEntry) -> bool:
        """Cambia la etiqueta de un número de una propia (con su auditoría).

        Args:
            case_id: La carpeta.
            query: Los 10 dígitos.
            label: La etiqueta nueva, ya revisada (vacía = sin etiqueta).
            audit: Su registro de auditoría.

        Returns:
            ``False`` si la carpeta no es suya o el número no está.
        """
        ...

    async def set_follow(
        self, case_id: int, query: str, automatic_lookup_id: int, audit: AuditEntry
    ) -> bool:
        """Anota la búsqueda automática que sigue a un número de una propia (con su auditoría).

        Returns:
            ``False`` si la carpeta no es suya o el número no está.
        """
        ...

    async def track(self, case_id: int, query: str, include_all: bool) -> list[TrackPoint] | None:
        """Las consultas del número que cuentan para el trayecto, de la más vieja a la más nueva.

        Cuentan las ligadas a mano y las hechas desde que el número entró a la
        carpeta; con ``include_all``, todas las del dueño de la carpeta. Nunca
        las canceladas. A lo más ``MAX_TRACK_POINTS`` (las más recientes).

        Returns:
            Los puntos, o ``None`` si no puede ver la carpeta o el número no
            está en ella.
        """
        ...

    async def history_numbers(
        self, case_id: int, prefix: str, limit: int, *, located: bool | None = None
    ) -> list[HistoryNumber]:
        """Los números del historial **propio** que empiezan con ``prefix``.

        Solo las consultas de quien pide (las únicas que se pueden ligar a su
        carpeta), sin las canceladas; del consultado más recientemente al
        más viejo.

        Args:
            case_id: La carpeta (para decir cuáles ya están en ella).
            prefix: Los primeros dígitos (de 2 a 10).
            limit: Cuántos a lo más.
            located: ``True``: solo los que tienen alguna consulta con
                coordenadas; ``False``: alguna sin ellas; ``None``: todos. Las
                cuentas de cada número siguen siendo de todas sus consultas.
        """
        ...

    async def history_lookups(
        self,
        case_id: int,
        query: str,
        before: int | None,
        limit: int,
        *,
        located: bool | None = None,
    ) -> list[TrackPoint]:
        """Las consultas propias de un número, de la más nueva a la más vieja.

        Pagina por cursor: con ``before``, solo las de ``id`` menor. Cada una
        dice si ya cuenta para la carpeta (``in_case``). Sin las canceladas.

        Args:
            case_id: La carpeta.
            query: Los 10 dígitos.
            before: El ``id`` de la última de la página anterior.
            limit: Cuántas a lo más.
            located: ``True``: solo las que traen coordenadas; ``False``: solo
                las que no; ``None``: todas. Se filtra en la base, así ninguna
                página sale vacía por el filtro.
        """
        ...
