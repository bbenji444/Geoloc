"""Carpetas de casos y trayectos: ``/api/v1/cases`` (F7, ADR-0003).

- ``GET``: las carpetas que ve quien pide (las propias; el superusuario, las
  de todos, solo para leer). Cada una dice si es propia (``own``).
- ``POST``: crea una abierta (201).
- ``GET /{id}``: una con sus números (cuántas consultas cuentan para el caso,
  la última y su seguimiento automático).
- ``PUT /{id}``: cambia nombre, notas o estado (cerrar o volver a abrir).
- ``DELETE /{id}``: la borra (204); las consultas no se tocan.
- ``POST /{id}/numbers``: agrega un número y liga consultas de antes: una
  (``lookupId``, la acción «Agregar a caso»), las elegidas en el
  desplegable (``lookupIds``) o todas (``linkAll``; con ``located``, solo
  las que pasan el filtro de la lista).
- ``POST /{id}/history/numbers``: los números del historial propio que
  empiezan con lo escrito (el desplegable de «Agregar número»).
- ``POST /{id}/history/lookups``: las consultas propias de un número, por
  páginas (``before``), con su fecha, compañía y si traen coordenadas.
  Las dos listas del historial aceptan ``located`` (con ubicación, sin
  ella o todas).
- ``PATCH /{id}/numbers``: cambia la etiqueta de un número («Editar»).
- ``POST /{id}/numbers/remove``: quita un número.
- ``POST /{id}/track``: el trayecto de un número (los puntos para la
  reproducción), del caso o con todo su historial (``includeAll``).
- ``POST /{id}/follow``: seguimiento con el formulario de «Automáticas» (una búsqueda
  automática de la F6).

El número va **siempre en el cuerpo**, nunca en la URL (especificación,
sección 8): por eso quitar un número o pedir su trayecto son POST. En la URL
solo va el id de la carpeta. Las respuestas no se guardan en ningún
intermediario (``no-store``). Cambiar una carpeta ajena: 403
``case_forbidden``; cambiar una cerrada: 409 ``case_closed``; inexistente o
invisible: 404 ``case_not_found``.

No hace: no aplica las reglas (``ManageCases``) ni consulta a las compañías.
"""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.api.auth import CurrentUser, client_ip
from app.api.errors import error_responses
from app.api.v1.automatic_lookups import AutomaticLookupIn, AutomaticLookupOut
from app.application.ports.cases import CaseDetail, CaseNumber, CaseSummary, HistoryNumber
from app.application.use_cases.cases import (
    CaseForm,
    CaseTrack,
    HistoryPage,
    ManageCases,
)
from app.domain.cases import (
    MAX_LABEL_CHARS,
    MAX_LINK_LOOKUPS,
    MAX_NAME_CHARS,
    MAX_NOTES_CHARS,
    CaseStatus,
    TrackPoint,
)
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.schedule import format_time


def _no_store(response: Response) -> None:
    # Traen números y ubicaciones: que ningún intermediario guarde la respuesta.
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(
    prefix="/cases",
    tags=["casos"],
    responses=error_responses(status.HTTP_401_UNAUTHORIZED),
    dependencies=[Depends(_no_store)],
)

# Lo que llega antes de revisar las reglas: el número con espacios, guiones y
# +52 no pasa de 20 caracteres; nombre, notas y etiqueta con holgura para que
# el mensaje claro lo dé el dominio.
_MAX_QUERY_CHARS = 20
CaseId = Annotated[int, Path(ge=1)]
_ERRORS = error_responses(
    status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND, status.HTTP_409_CONFLICT
)


class _CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class CaseIn(_CamelModel):
    """Lo que manda la pantalla al crear o cambiar una carpeta."""

    name: str = Field(max_length=MAX_NAME_CHARS * 2, description="Nombre de la carpeta.")
    notes: str = Field(default="", max_length=MAX_NOTES_CHARS * 2, description="Notas libres.")
    status: CaseStatus = Field(default=CaseStatus.OPEN, description="open o closed.")

    def form(self) -> CaseForm:
        """Como lo pide el caso de uso."""
        return CaseForm(self.name, self.notes, self.status)


class NumberIn(_CamelModel):
    """Un número para agregar a la carpeta («Agregar a caso»)."""

    query: str = Field(max_length=_MAX_QUERY_CHARS, description="El número (10 dígitos).")
    label: str = Field(
        default="", max_length=MAX_LABEL_CHARS * 2, description="Etiqueta («Sospechoso 1»)."
    )
    lookup_id: int | None = Field(
        default=None, ge=1, description="Una consulta propia de ese número que se liga al caso."
    )
    # El tope fino lo da el dominio (``MAX_LINK_LOOKUPS``, con mensaje claro);
    # aquí solo se corta lo que no tiene sentido recibir.
    lookup_ids: list[Annotated[int, Field(ge=1)]] = Field(
        default_factory=list,
        max_length=MAX_LINK_LOOKUPS * 2,
        description="Consultas propias de ese número que se ligan al caso (del historial).",
    )
    link_all: bool = Field(
        default=False, description="true: liga todas sus consultas propias (casilla «Todas»)."
    )
    located: bool | None = Field(
        default=None,
        description=(
            "Con linkAll: true liga solo las que traen coordenadas, false solo las que no "
            "y null todas (el filtro de la lista)."
        ),
    )


# El filtro «Con ubicación / Sin ubicación / Todas» de las listas del historial.
_LOCATED_FILTER = "true: solo con coordenadas; false: solo sin ellas; null u omitido: todas."


class HistoryNumbersIn(_CamelModel):
    """Lo que va escrito en «Agregar número» (en el cuerpo, nunca en la URL)."""

    prefix: str = Field(max_length=_MAX_QUERY_CHARS, description="Los primeros dígitos.")
    located: bool | None = Field(default=None, description=_LOCATED_FILTER)


class HistoryLookupsIn(_CamelModel):
    """Las consultas de un número del historial, por páginas."""

    query: str = Field(max_length=_MAX_QUERY_CHARS, description="El número (10 dígitos).")
    before: int | None = Field(
        default=None, ge=1, description="Cursor: el id de la última de la página anterior."
    )
    located: bool | None = Field(default=None, description=_LOCATED_FILTER)


class NumberRef(_CamelModel):
    """Un número de la carpeta (en el cuerpo, nunca en la URL)."""

    query: str = Field(max_length=_MAX_QUERY_CHARS, description="El número (10 dígitos).")


class TrackIn(NumberRef):
    """Qué trayecto se pide."""

    include_all: bool = Field(
        default=False,
        description="true: todas las consultas del número; false: solo las del caso.",
    )


class FollowIn(AutomaticLookupIn):
    """Seguimiento de un número de la carpeta: lo mismo que una búsqueda automática.

    La pantalla usa el formulario de «Automáticas» (horas fijas o cada X
    minutos, días, fechas, correos y nota). Sin nota, la búsqueda lleva
    «Caso: <nombre>»; siempre queda prendida (``isActive`` se ignora).
    """


class NumberLabelIn(NumberRef):
    """La etiqueta nueva de un número de la carpeta («Editar»)."""

    label: str = Field(
        max_length=MAX_LABEL_CHARS * 2, description="Etiqueta («Sospechoso 1»); vacía la quita."
    )


class CaseSummaryOut(_CamelModel):
    """Una carpeta en la lista."""

    id: int
    name: str
    notes: str
    status: CaseStatus
    own: bool = Field(description="Si es de quien pide (solo así se puede cambiar).")
    owner: str | None = Field(description="Quién la creó; solo lo ve el superusuario.")
    owner_name: str | None
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None
    numbers: list[str] = Field(description="Sus números (10 dígitos), del más reciente.")

    @classmethod
    def of(cls, summary: CaseSummary) -> "CaseSummaryOut":
        """Desde el caso de uso."""
        return cls(
            id=summary.case_id,
            name=summary.draft.name,
            notes=summary.draft.notes,
            status=summary.status,
            own=summary.own,
            owner=summary.owner_username,
            owner_name=summary.owner_name,
            created_at=summary.created_at,
            updated_at=summary.updated_at,
            closed_at=summary.closed_at,
            numbers=list(summary.numbers),
        )


class FollowOut(_CamelModel):
    """El seguimiento automático de un número."""

    automatic_lookup_id: int
    times: list[str] = Field(description="Sus horas «HH:MM».")
    ends_on: str
    is_active: bool


class CaseNumberOut(_CamelModel):
    """Un número de la carpeta."""

    query: str
    label: str
    added_at: datetime = Field(description="Desde cuándo sus consultas cuentan para el caso.")
    linked: int = Field(description="Cuántas consultas suyas cuentan para el caso.")
    last_at: datetime | None = Field(description="Su consulta más reciente que cuenta.")
    follow: FollowOut | None

    @classmethod
    def of(cls, number: CaseNumber) -> "CaseNumberOut":
        """Desde el caso de uso."""
        follow = number.follow
        return cls(
            query=number.query,
            label=number.label,
            added_at=number.added_at,
            linked=number.linked,
            last_at=number.last_at,
            follow=FollowOut(
                automatic_lookup_id=follow.automatic_lookup_id,
                times=[format_time(minutes) for minutes in follow.times],
                ends_on=follow.ends_on_iso,
                is_active=follow.is_active,
            )
            if follow
            else None,
        )


class CaseOut(CaseSummaryOut):
    """Una carpeta con el detalle de sus números."""

    entries: list[CaseNumberOut] = Field(description="Sus números con detalle.")

    @classmethod
    def of_detail(cls, detail: CaseDetail) -> "CaseOut":
        """Desde el caso de uso."""
        base = CaseSummaryOut.of(detail.summary)
        return cls(
            **base.model_dump(),
            entries=[CaseNumberOut.of(number) for number in detail.numbers],
        )


class CasesOut(_CamelModel):
    """Las carpetas que ve quien pide."""

    items: list[CaseSummaryOut]


class TrackPointOut(_CamelModel):
    """Un punto del trayecto."""

    lookup_id: int
    at: datetime = Field(description="Cuándo terminó la consulta (UTC).")
    source: LookupSource
    status: LookupStatus
    lat: float | None = Field(description="Latitud de la antena; null sin coordenadas.")
    lng: float | None
    radius_m: float | None = Field(description="Radio de cobertura en metros, si lo envió.")
    cell_id: str | None
    imei: str | None = Field(default=None, description="IMEI del equipo, si lo envió.")
    device_model: str | None = Field(
        default=None, description="Modelo que dijo la compañía, si lo envió."
    )
    in_case: bool = Field(description="Si cuenta para el caso (no solo en su historial).")
    automatic: bool = Field(description="Si la hizo una búsqueda automática.")

    @classmethod
    def of(cls, point: TrackPoint) -> "TrackPointOut":
        """Desde el dominio."""
        return cls(
            lookup_id=point.lookup_id,
            at=point.at,
            source=point.source,
            status=point.status,
            lat=point.lat,
            lng=point.lng,
            radius_m=point.radius_m,
            cell_id=point.cell_id,
            imei=point.imei,
            device_model=point.device_model,
            in_case=point.in_case,
            automatic=point.automatic,
        )


class TrackOut(_CamelModel):
    """El trayecto de un número dentro de la carpeta."""

    query: str
    include_all: bool
    points: list[TrackPointOut] = Field(description="De la más vieja a la más nueva.")
    located: int = Field(description="Cuántos puntos tienen coordenadas.")
    distance_m: float = Field(description="Lo recorrido de antena en antena, en metros.")
    started_at: datetime | None
    ended_at: datetime | None
    average_kmh: float | None = Field(description="Velocidad media estimada.")

    @classmethod
    def of(cls, track: CaseTrack) -> "TrackOut":
        """Desde el caso de uso."""
        summary = track.summary
        return cls(
            query=track.query,
            include_all=track.include_all,
            points=[TrackPointOut.of(point) for point in track.points],
            located=summary.located,
            distance_m=summary.distance_m,
            started_at=summary.started_at,
            ended_at=summary.ended_at,
            average_kmh=summary.average_kmh,
        )


class HistoryNumberOut(_CamelModel):
    """Un número del historial propio para el desplegable de «Agregar número»."""

    query: str
    lookups: int = Field(description="Cuántas consultas suyas hay (sin las canceladas).")
    located: int = Field(description="Cuántas traen coordenadas.")
    last_at: datetime = Field(description="La más reciente (UTC).")
    in_case: bool = Field(description="Si ya está en la carpeta.")

    @classmethod
    def of(cls, number: HistoryNumber) -> "HistoryNumberOut":
        """Desde el caso de uso."""
        return cls(
            query=number.query,
            lookups=number.lookups,
            located=number.located,
            last_at=number.last_at,
            in_case=number.in_case,
        )


class HistoryNumbersOut(_CamelModel):
    """Los números que empiezan con lo escrito, del consultado más reciente."""

    items: list[HistoryNumberOut]


class HistoryLookupsOut(_CamelModel):
    """Una página de las consultas de un número (de la más nueva a la más vieja)."""

    query: str
    items: list[TrackPointOut]
    next_before: int | None = Field(description="Cursor de la siguiente página; null si no hay.")

    @classmethod
    def of(cls, page: HistoryPage) -> "HistoryLookupsOut":
        """Desde el caso de uso."""
        return cls(
            query=page.query,
            items=[TrackPointOut.of(point) for point in page.items],
            next_before=page.next_before,
        )


class FollowResultOut(_CamelModel):
    """La carpeta y la búsqueda automática que se creó."""

    case: CaseOut
    automatic: AutomaticLookupOut


def get_cases(request: Request) -> ManageCases:
    """El caso de uso armado al arrancar (las pruebas lo reemplazan)."""
    cases: ManageCases = request.app.state.cases
    return cases


Cases = Annotated[ManageCases, Depends(get_cases)]


@router.get("", response_model=CasesOut, summary="Mis carpetas de casos")
async def list_cases(_user: CurrentUser, cases: Cases) -> CasesOut:
    """Las propias primero y luego, para el superusuario, las de los demás."""
    return CasesOut(items=[CaseSummaryOut.of(item) for item in await cases.visible()])


@router.post(
    "",
    response_model=CaseOut,
    status_code=status.HTTP_201_CREATED,
    summary="Crear una carpeta",
    responses=_ERRORS,
)
async def create_case(body: CaseIn, request: Request, user: CurrentUser, cases: Cases) -> CaseOut:
    """Crea una carpeta abierta de quien pide."""
    return CaseOut.of_detail(await cases.create(user, client_ip(request), body.form()))


@router.get("/{case_id}", response_model=CaseOut, summary="Una carpeta", responses=_ERRORS)
async def get_case(case_id: CaseId, _user: CurrentUser, cases: Cases) -> CaseOut:
    """Una carpeta con sus números."""
    return CaseOut.of_detail(await cases.get(case_id))


@router.put("/{case_id}", response_model=CaseOut, summary="Cambiar una carpeta", responses=_ERRORS)
async def update_case(
    case_id: CaseId, body: CaseIn, request: Request, user: CurrentUser, cases: Cases
) -> CaseOut:
    """Cambia nombre, notas o estado de una propia."""
    return CaseOut.of_detail(await cases.update(user, client_ip(request), case_id, body.form()))


@router.delete(
    "/{case_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Borrar una carpeta",
    responses=_ERRORS,
)
async def delete_case(
    case_id: CaseId, request: Request, user: CurrentUser, cases: Cases
) -> Response:
    """La borra; las consultas siguen en el historial."""
    await cases.delete(user, client_ip(request), case_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{case_id}/numbers",
    response_model=CaseOut,
    summary="Agregar un número a la carpeta",
    responses=_ERRORS,
)
async def add_number(
    case_id: CaseId, body: NumberIn, request: Request, user: CurrentUser, cases: Cases
) -> CaseOut:
    """Agrega el número y liga sus consultas (``lookupId``, ``lookupIds`` o ``linkAll``)."""
    detail = await cases.add_number(
        user,
        client_ip(request),
        case_id,
        body.query,
        label=body.label,
        lookup_id=body.lookup_id,
        lookup_ids=body.lookup_ids,
        link_all=body.link_all,
        located=body.located,
    )
    return CaseOut.of_detail(detail)


@router.post(
    "/{case_id}/history/numbers",
    response_model=HistoryNumbersOut,
    summary="Números de mi historial que empiezan así",
    responses=_ERRORS,
)
async def history_numbers(
    case_id: CaseId, body: HistoryNumbersIn, _user: CurrentUser, cases: Cases
) -> HistoryNumbersOut:
    """El desplegable de «Agregar número». Solo lee las consultas propias."""
    items = await cases.history_numbers(case_id, body.prefix, body.located)
    return HistoryNumbersOut(items=[HistoryNumberOut.of(item) for item in items])


@router.post(
    "/{case_id}/history/lookups",
    response_model=HistoryLookupsOut,
    summary="Las consultas de un número de mi historial",
    responses=_ERRORS,
)
async def history_lookups(
    case_id: CaseId, body: HistoryLookupsIn, _user: CurrentUser, cases: Cases
) -> HistoryLookupsOut:
    """Por páginas (``before``), para elegir cuáles ligar. No cambia nada."""
    page = await cases.history_lookups(case_id, body.query, body.before, body.located)
    return HistoryLookupsOut.of(page)


@router.post(
    "/{case_id}/numbers/remove",
    response_model=CaseOut,
    summary="Quitar un número de la carpeta",
    responses=_ERRORS,
)
async def remove_number(
    case_id: CaseId, body: NumberRef, request: Request, user: CurrentUser, cases: Cases
) -> CaseOut:
    """Quita el número; sus consultas siguen en el historial."""
    return CaseOut.of_detail(
        await cases.remove_number(user, client_ip(request), case_id, body.query)
    )


@router.post(
    "/{case_id}/track",
    response_model=TrackOut,
    summary="El trayecto de un número",
    responses=_ERRORS,
)
async def track(case_id: CaseId, body: TrackIn, _user: CurrentUser, cases: Cases) -> TrackOut:
    """Los puntos de sus consultas, de la más vieja a la más nueva. No cambia nada."""
    return TrackOut.of(await cases.track(case_id, body.query, include_all=body.include_all))


@router.post(
    "/{case_id}/follow",
    response_model=FollowResultOut,
    status_code=status.HTTP_201_CREATED,
    summary="Seguir un número con una búsqueda automática",
    responses=_ERRORS,
)
async def follow(
    case_id: CaseId, body: FollowIn, request: Request, user: CurrentUser, cases: Cases
) -> FollowResultOut:
    """Crea su búsqueda automática (F6) y la anota en la carpeta."""
    detail, automatic = await cases.follow(user, client_ip(request), case_id, body.form())
    return FollowResultOut(
        case=CaseOut.of_detail(detail), automatic=AutomaticLookupOut.of(automatic)
    )


@router.patch(
    "/{case_id}/numbers",
    response_model=CaseOut,
    summary="Cambiar la etiqueta de un número de la carpeta",
    responses=_ERRORS,
)
async def rename_number(
    case_id: CaseId, body: NumberLabelIn, request: Request, user: CurrentUser, cases: Cases
) -> CaseOut:
    """La acción «Editar» de «Números del caso»; el número va en el cuerpo."""
    return CaseOut.of_detail(
        await cases.rename_number(user, client_ip(request), case_id, body.query, body.label)
    )
