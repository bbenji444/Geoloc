"""Mis carpetas de casos: crearlas, llenarlas de números y ver sus trayectos (F7).

Benji, 01/12/2026: «lo que queremos es tener el rastreo de todo». Cada
persona maneja sus carpetas; el superusuario ve las de todos, pero solo para
leer (ADR-0003). Las reglas de nombre, notas, números y seguimiento son de
``domain/cases.py``; aquí se aplican con lo guardado y se deja cada cambio en
la bitácora de auditoría **sin el número completo** («55 •••• 0001»).

El seguimiento «cada X minutos» de un número se guarda como una búsqueda
automática de la F6 (``ManageAutomaticLookups``), con su tope diario y su
fecha de fin; la carpeta solo recuerda cuál es.

«Agregar número» busca en el historial **propio** (Benji, 02/12/2026: «que
conforme yo voy escribiendo el número, me vaya saliendo el dropdown… y ya yo
decido cuáles agregar»): los números que empiezan con lo escrito y, de uno,
sus consultas por páginas, para ligar las elegidas o todas al agregarlo.
Las dos listas se filtran por si traen ubicación (``located``; Benji,
02/12/2026: «por default siempre solo las que tienen ubicación»), y
«Todas» liga solo las que pasan el filtro.
Leer el historial no se anota en la bitácora (como ver un trayecto); ligar
sí, con los ids de las consultas.
Cada cambio a una carpeta deja un aviso de cambio con su id (ADR-0007), para
que las otras pestañas y los superusuarios la vean al día sin recargar.

No hace: no consulta a las compañías (eso lo hace el reloj de la F6 o la
persona) ni sabe de HTTP.
"""

from collections.abc import Sequence
from dataclasses import dataclass, replace

from app.application.audit import Actor, AuditEntry
from app.application.ports.cases import (
    CaseDetail,
    CaseStorePort,
    CaseSummary,
    HistoryNumber,
    LookupLinks,
)
from app.application.ports.changes import ChangePublisherPort
from app.application.use_cases.automatic_lookups import (
    AutomaticLookupForm,
    AutomaticLookupView,
    ManageAutomaticLookups,
)
from app.application.use_cases.changes import NO_CHANGES
from app.domain.access import AuthUser
from app.domain.automatic_lookups import MAX_NOTE_CHARS, masked_phone
from app.domain.cases import (
    HISTORY_PAGE_SIZE,
    MAX_HISTORY_NUMBERS,
    CaseDraft,
    CaseStatus,
    TrackPoint,
    TrackSummary,
    case_label,
    case_phone,
    history_prefix,
    link_ids,
    summarize,
)
from app.domain.changes import Change, ChangeKind
from app.domain.errors import (
    CaseClosedError,
    CaseForbiddenError,
    CaseNotFoundError,
    CaseValidationError,
)

ACTION_CREATED = "case.created"
ACTION_UPDATED = "case.updated"
ACTION_CLOSED = "case.closed"
ACTION_REOPENED = "case.reopened"
ACTION_DELETED = "case.deleted"
ACTION_NUMBER_ADDED = "case.number_added"
ACTION_NUMBER_REMOVED = "case.number_removed"
ACTION_NUMBER_RENAMED = "case.number_renamed"
ACTION_FOLLOW_STARTED = "case.follow_started"
# La nota de la búsqueda automática dice de qué carpeta salió.
FOLLOW_NOTE_PREFIX = "Caso: "
_NOT_FOUND = "No existe esa carpeta."
_NOT_IN_CASE = "Ese número no está en la carpeta."
_READ_ONLY = "Solo quien creó la carpeta puede cambiarla; tú la ves para consultar."
_CLOSED = "La carpeta está cerrada: ábrela de nuevo para cambiar sus números."
_ALREADY_FOLLOWED = "Ese número ya tiene un seguimiento prendido: páusalo o bórralo antes."


@dataclass(frozen=True, slots=True)
class CaseForm:
    """Lo que manda la pantalla al crear o cambiar una carpeta, sin revisar."""

    name: str
    notes: str
    status: CaseStatus = CaseStatus.OPEN

    def validated(self) -> CaseDraft:
        """Las reglas de ``CaseDraft.validated``."""
        return CaseDraft.validated(self.name, self.notes, self.status)


@dataclass(frozen=True, slots=True)
class CaseTrack:
    """El trayecto de un número dentro de una carpeta.

    Attributes:
        query: El número.
        include_all: Si trae todo su historial o solo lo del caso.
        points: Sus puntos, del más viejo al más nuevo.
        summary: Distancia, puntos y horas.
    """

    query: str
    include_all: bool
    points: tuple[TrackPoint, ...]
    summary: TrackSummary


@dataclass(frozen=True, slots=True)
class HistoryPage:
    """Una página de las consultas de un número en el historial propio.

    Attributes:
        query: El número.
        items: Sus consultas, de la más nueva a la más vieja.
        next_before: El cursor para la siguiente página (``None`` si no hay más).
    """

    query: str
    items: tuple[TrackPoint, ...]
    next_before: int | None


def _payload(draft: CaseDraft) -> dict[str, object]:
    # Las notas pueden traer nombres o datos del caso: no van a la bitácora.
    return {"nombre": draft.name, "estado": draft.status.value}


def _update_action(before: CaseDraft, after: CaseDraft) -> str:
    if before.status is CaseStatus.OPEN and after.status is CaseStatus.CLOSED:
        return ACTION_CLOSED
    if before.status is CaseStatus.CLOSED and after.status is CaseStatus.OPEN:
        return ACTION_REOPENED
    return ACTION_UPDATED


def follow_note(case_name: str) -> str:
    """La nota de la búsqueda automática de un seguimiento («Caso: Robo 7»).

    Se recorta al largo de la nota de una búsqueda automática.
    """
    return f"{FOLLOW_NOTE_PREFIX}{case_name}"[:MAX_NOTE_CHARS].rstrip()


class ManageCases:
    """Las carpetas de casos de quien pide.

    Args:
        store: Dónde se guardan.
        automatic: Las búsquedas automáticas (para el seguimiento).
        changes: Dónde se deja el aviso de cada cambio (ADR-0007).
    """

    def __init__(
        self,
        store: CaseStorePort,
        automatic: ManageAutomaticLookups,
        changes: ChangePublisherPort = NO_CHANGES,
    ) -> None:
        self._store = store
        self._automatic = automatic
        self._changes = changes

    async def visible(self) -> list[CaseSummary]:
        """Las carpetas que puede ver quien pide: las suyas y, si es superusuario, todas.

        Quién ve qué lo decide la seguridad por filas; cada una dice si es
        suya (``own``), que es lo único que deja cambiarla.
        """
        return await self._store.list_cases()

    async def get(self, case_id: int) -> CaseDetail:
        """Una carpeta con sus números.

        Raises:
            CaseNotFoundError: Si no existe o no puede verla.
        """
        detail = await self._store.get_case(case_id)
        if detail is None:
            raise CaseNotFoundError(_NOT_FOUND)
        return detail

    async def create(self, user: AuthUser, ip: str | None, form: CaseForm) -> CaseDetail:
        """Crea una carpeta abierta.

        Raises:
            CaseValidationError: Si el nombre o las notas no cumplen.
        """
        # Una carpeta nueva siempre empieza abierta.
        draft = CaseDraft.validated(form.name, form.notes, CaseStatus.OPEN)
        audit = AuditEntry(Actor(user.username, ip), ACTION_CREATED, _payload(draft))
        case_id = await self._store.create_case(draft, audit)
        await self._changed(user, case_id)
        return await self.get(case_id)

    async def update(
        self, user: AuthUser, ip: str | None, case_id: int, form: CaseForm
    ) -> CaseDetail:
        """Cambia nombre, notas o estado (cerrar o volver a abrir) de una propia.

        Raises:
            CaseNotFoundError: Si no existe o no puede verla.
            CaseForbiddenError: Si la ve pero no es suya (superusuario).
            CaseValidationError: Si el nombre o las notas no cumplen.
        """
        draft = form.validated()
        before = (await self._own(case_id)).summary.draft
        audit = AuditEntry(
            Actor(user.username, ip),
            _update_action(before, draft),
            {"before": _payload(before), "after": _payload(draft)},
        )
        if not await self._store.update_case(case_id, draft, audit):
            raise CaseNotFoundError(_NOT_FOUND)
        await self._changed(user, case_id)
        return await self.get(case_id)

    async def delete(self, user: AuthUser, ip: str | None, case_id: int) -> None:
        """Borra una propia; las consultas siguen en el historial y la bitácora.

        Raises:
            CaseNotFoundError: Si no existe o no puede verla.
            CaseForbiddenError: Si no es suya.
        """
        await self._own(case_id)
        audit = AuditEntry(Actor(user.username, ip), ACTION_DELETED, {})
        if not await self._store.delete_case(case_id, audit):
            raise CaseNotFoundError(_NOT_FOUND)
        await self._changed(user, case_id)

    async def add_number(  # noqa: PLR0913 — persona, IP, carpeta y los datos del número.
        self,
        user: AuthUser,
        ip: str | None,
        case_id: int,
        query: str,
        *,
        label: str = "",
        lookup_id: int | None = None,
        lookup_ids: Sequence[int] = (),
        link_all: bool = False,
        located: bool | None = None,
    ) -> CaseDetail:
        """Agrega un número a una carpeta propia y abierta.

        Es la acción «Agregar a caso» del historial y de la ficha: con
        ``lookup_id``, esa consulta queda ligada al caso aunque sea de antes.
        Desde «Agregar número» se eligen varias de su historial
        (``lookup_ids``) o todas (``link_all``); con ``located``, «todas»
        son solo las que traen coordenadas (``True``) o las que no
        (``False``), igual que el filtro de la lista. Si el número ya estaba,
        solo cambia su etiqueta (si se manda una) y liga las consultas.

        Raises:
            CaseNotFoundError: Si no existe o no puede verla.
            CaseForbiddenError: Si no es suya.
            CaseClosedError: Si está cerrada.
            CaseValidationError: Si el número, la etiqueta o cuántas
                consultas se ligan no cumplen.
        """
        clean = case_phone(query)
        clean_label = case_label(label)
        chosen = link_ids([*([lookup_id] if lookup_id is not None else []), *lookup_ids])
        await self._open(case_id)
        payload: dict[str, object] = {"numero": masked_phone(clean), "consulta": lookup_id}
        # Qué se ligó queda en la bitácora (los ids, nunca el número completo).
        if lookup_ids:
            payload["consultas"] = list(chosen)
        # El filtro solo cambia qué son «todas»: sin ellas no se guarda.
        every_located = located if link_all else None
        if link_all:
            payload["todas"] = True
        if every_located is not None:
            payload["con_ubicacion"] = every_located
        audit = AuditEntry(Actor(user.username, ip), ACTION_NUMBER_ADDED, payload)
        links = LookupLinks(chosen, link_all, every_located)
        if not await self._store.add_number(case_id, clean, clean_label, links, audit):
            raise CaseNotFoundError(_NOT_FOUND)
        await self._changed(user, case_id)
        return await self.get(case_id)

    async def history_numbers(
        self, case_id: int, prefix: str, located: bool | None = None
    ) -> list[HistoryNumber]:
        """Los números del historial propio que empiezan con lo que se escribió.

        Es el desplegable de «Agregar número»: solo las consultas de quien
        pide (las únicas que puede ligar a su carpeta). No cambia nada.

        Args:
            case_id: La carpeta.
            prefix: Lo escrito (de 2 a 10 dígitos).
            located: ``True``: solo números con alguna consulta con
                coordenadas; ``False``: con alguna sin ellas; ``None``: todos.

        Raises:
            CaseNotFoundError: Si no existe o no puede verla.
            CaseForbiddenError: Si no es suya (solo quien la creó agrega).
            CaseValidationError: Si hay menos de 2 dígitos o más de 10.
        """
        clean = history_prefix(prefix)
        await self._own(case_id)
        return await self._store.history_numbers(
            case_id, clean, MAX_HISTORY_NUMBERS, located=located
        )

    async def history_lookups(
        self, case_id: int, query: str, before: int | None, located: bool | None = None
    ) -> HistoryPage:
        """Las consultas propias de un número, por páginas, para elegir cuáles ligar.

        Args:
            case_id: La carpeta.
            query: El número (10 dígitos).
            before: El cursor de la página anterior.
            located: ``True``: solo las que traen coordenadas; ``False``: solo
                las que no; ``None``: todas.

        Raises:
            CaseNotFoundError: Si no existe o no puede verla.
            CaseForbiddenError: Si no es suya.
            CaseValidationError: Si el número no tiene 10 dígitos.
        """
        clean = case_phone(query)
        await self._own(case_id)
        # Una de más para saber si hay otra página sin contar todas.
        rows = await self._store.history_lookups(
            case_id, clean, before, HISTORY_PAGE_SIZE + 1, located=located
        )
        items = tuple(rows[:HISTORY_PAGE_SIZE])
        more = len(rows) > HISTORY_PAGE_SIZE and len(items) > 0
        return HistoryPage(clean, items, items[-1].lookup_id if more else None)

    async def remove_number(
        self, user: AuthUser, ip: str | None, case_id: int, query: str
    ) -> CaseDetail:
        """Quita un número de una carpeta propia y abierta.

        Su seguimiento automático, si tenía, sigue en «Automáticas» (se pausa
        o borra desde ahí).

        Raises:
            CaseNotFoundError: Si no existe, no puede verla o el número no estaba.
            CaseForbiddenError: Si no es suya.
            CaseClosedError: Si está cerrada.
        """
        clean = case_phone(query)
        await self._open(case_id)
        audit = AuditEntry(
            Actor(user.username, ip), ACTION_NUMBER_REMOVED, {"numero": masked_phone(clean)}
        )
        if not await self._store.remove_number(case_id, clean, audit):
            raise CaseNotFoundError(_NOT_IN_CASE)
        await self._changed(user, case_id)
        return await self.get(case_id)

    async def rename_number(
        self, user: AuthUser, ip: str | None, case_id: int, query: str, label: str
    ) -> CaseDetail:
        """Cambia la etiqueta de un número de una carpeta propia y abierta.

        Es la acción «Editar» de «Números del caso» (Benji, 04/12/2026: «debe
        de haber una opción para editar el nombre de cada número»). Una
        etiqueta vacía la borra (el número se ve solo con sus dígitos).

        Raises:
            CaseNotFoundError: Si no existe, no puede verla o el número no está.
            CaseForbiddenError: Si no es suya.
            CaseClosedError: Si está cerrada.
            CaseValidationError: Si el número o la etiqueta no cumplen.
        """
        clean = case_phone(query)
        clean_label = case_label(label)
        await self._open(case_id)
        audit = AuditEntry(
            Actor(user.username, ip),
            ACTION_NUMBER_RENAMED,
            {"numero": masked_phone(clean), "etiqueta": clean_label},
        )
        if not await self._store.set_label(case_id, clean, clean_label, audit):
            raise CaseNotFoundError(_NOT_IN_CASE)
        await self._changed(user, case_id)
        return await self.get(case_id)

    async def track(self, case_id: int, query: str, *, include_all: bool) -> CaseTrack:
        """El trayecto de un número de la carpeta (también para el superusuario).

        Quién ve qué lo decide la seguridad por filas: el dueño ve sus
        consultas y el superusuario las de todos.

        Raises:
            CaseNotFoundError: Si no puede ver la carpeta o el número no está.
            CaseValidationError: Si el número no tiene 10 dígitos.
        """
        clean = case_phone(query)
        points = await self._store.track(case_id, clean, include_all)
        if points is None:
            raise CaseNotFoundError(_NOT_IN_CASE)
        return CaseTrack(clean, include_all, tuple(points), summarize(points))

    async def follow(
        self, user: AuthUser, ip: str | None, case_id: int, form: AutomaticLookupForm
    ) -> tuple[CaseDetail, AutomaticLookupView]:
        """Crea el seguimiento de un número de la carpeta.

        Es una búsqueda automática de la F6 a nombre de quien pide, armada con
        el mismo formulario de «Automáticas» (horas fijas o cada X minutos,
        días, rango de fechas, correos): pasa por sus reglas (tope diario,
        fecha de fin a 30 días o menos) y queda también en «Automáticas».
        Sin nota, lleva «Caso: <nombre>»; siempre queda prendida.

        Raises:
            CaseNotFoundError: Si no existe, no puede verla o el número no está.
            CaseForbiddenError: Si no es suya.
            CaseClosedError: Si está cerrada.
            CaseValidationError: Si el número ya tiene un seguimiento prendido.
            ScheduleValidationError: Si no cumple el horario, las fechas o el
                tope diario de las búsquedas automáticas.
        """
        clean = case_phone(form.query)
        detail = await self._open(case_id)
        if clean not in detail.summary.numbers:
            raise CaseNotFoundError(_NOT_IN_CASE)
        # Un doble clic o dos pestañas pedían dos seguimientos: el segundo
        # tapaba al primero en la carpeta y el primero seguía haciendo
        # consultas reales (pagadas) sin verse. La pantalla ya apaga el botón;
        # aquí se impide también.
        if any(
            number.query == clean and number.follow is not None and number.follow.is_active
            for number in detail.numbers
        ):
            raise CaseValidationError(_ALREADY_FOLLOWED)
        note = form.note.strip() or follow_note(detail.summary.draft.name)
        automatic = await self._automatic.create(
            user, ip, replace(form, query=clean, note=note, is_active=True)
        )
        automatic_id = automatic.stored.lookup_id
        audit = AuditEntry(
            Actor(user.username, ip),
            ACTION_FOLLOW_STARTED,
            {"numero": masked_phone(clean), "busqueda_automatica": automatic_id},
        )
        if not await self._store.set_follow(case_id, clean, automatic_id, audit):
            # Se quitó el número a la mitad: la búsqueda no se queda huérfana.
            await self._automatic.delete(user, ip, automatic_id)
            raise CaseNotFoundError(_NOT_IN_CASE)
        await self._changed(user, case_id)
        return await self.get(case_id), automatic

    async def _changed(self, user: AuthUser, case_id: int) -> None:
        # Solo el dueño cambia una carpeta (``_own``): el aviso es suyo.
        await self._changes.publish(Change(ChangeKind.CASE, case_id, user.user_id))

    async def _own(self, case_id: int) -> CaseDetail:
        detail = await self.get(case_id)
        if not detail.summary.own:
            raise CaseForbiddenError(_READ_ONLY)
        return detail

    async def _open(self, case_id: int) -> CaseDetail:
        detail = await self._own(case_id)
        if detail.summary.status is CaseStatus.CLOSED:
            raise CaseClosedError(_CLOSED)
        return detail
