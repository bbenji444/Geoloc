"""Endpoint ``POST /api/v1/access/lookups``: las búsquedas de todos (solo superusuarios).

La pestaña «Búsquedas» de «Accesos» lo usa para ver qué consultó cada
persona: quién, cuándo, qué número, a qué compañía, cómo terminó, cuánto
tardó, si fue a mano o automática y si entró por Oráculo. Con filtros por
persona, estado, compañía, días, número y origen; la primera página trae
además el resumen por persona.

Es POST porque los filtros llevan dígitos del número y el número nunca va
en la URL (especificación, sección 8). No cambia ninguna consulta, pero sí
deja en la bitácora de auditoría que el superusuario las revisó.

A quien no es superusuario le responde 403 (``SuperUser``), y el caso de uso
lo vuelve a revisar.

No hace: no aplica las reglas (``ReadTeamLookups``).
"""

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.api.auth import SuperUser, client_ip
from app.api.errors import ERROR_RESPONSES, error_responses
from app.api.v1.lookups import HistoryItemOut
from app.application.use_cases.team_lookups import ReadTeamLookups
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.lookup_history import digits_filter
from app.domain.team_lookups import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    LookupOrigin,
    PersonSummary,
    ReviewPurpose,
    TeamLookupFilters,
    TeamLookupRecord,
)

router = APIRouter(prefix="/access/lookups", tags=["acceso"], responses=ERROR_RESPONSES)

# Hay cinco estados; repetirlos no tiene caso.
_MAX_STATUSES = len(LookupStatus)


class _CamelModel(BaseModel):
    # La pantalla habla camelCase, como en ``/lookups`` (``userId``, ``dateFrom``).
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class TeamLookupsIn(_CamelModel):
    """Qué búsquedas ver (en el cuerpo: el filtro de número lleva dígitos)."""

    user_id: int | None = Field(default=None, ge=1, description="Solo las de esta persona.")
    statuses: list[LookupStatus] = Field(
        default_factory=list,
        max_length=_MAX_STATUSES,
        description="Solo las que terminaron así; vacío = todas.",
    )
    source: LookupSource | None = Field(default=None, description="Solo las de esta compañía.")
    date_from: date | None = Field(
        default=None, description="Desde este día (inclusive), en hora de la Ciudad de México."
    )
    date_to: date | None = Field(
        default=None, description="Hasta este día (inclusive), en hora de la Ciudad de México."
    )
    digits: str | None = Field(
        default=None,
        max_length=32,
        description="Solo los números con estos dígitos (hasta 10; lo demás se ignora).",
    )
    origin: LookupOrigin | None = Field(
        default=None, description="Solo las hechas a mano o solo las automáticas."
    )
    purpose: ReviewPurpose = Field(
        default=ReviewPurpose.VIEW,
        description="view = verlas en pantalla; export = descargarlas (se registra distinto).",
    )
    before: int | None = Field(
        default=None, ge=1, description="Cursor: nextBefore de la página anterior."
    )
    limit: int = Field(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE)


class TeamLookupOut(HistoryItemOut):
    """Una consulta, con quién la hizo."""

    user_id: int
    username: str
    display_name: str
    via_gateway: bool = Field(description="Si la persona entró por Oráculo.")

    @classmethod
    def of_team(cls, item: TeamLookupRecord) -> "TeamLookupOut":
        """Desde el dominio."""
        base = HistoryItemOut.of_record(item.record)
        return cls(
            **base.model_dump(),
            user_id=item.user_id,
            username=item.username,
            display_name=item.display_name,
            via_gateway=item.via_gateway,
        )


class PersonSummaryOut(_CamelModel):
    """Cuánto buscó una persona con los filtros puestos."""

    user_id: int
    username: str
    display_name: str
    total: int
    found: int = Field(description="Con un punto en el mapa (exitosas).")
    without_coordinates: int
    not_found: int = Field(description="Fuera de alcance.")
    errors: int = Field(description="Falló la compañía.")
    cancelled: int
    automatic: int = Field(description="Las que lanzó una búsqueda automática.")
    success_rate: float = Field(description="found / total, de 0 a 1.")
    last_at: datetime = Field(description="La más reciente (UTC).")

    @classmethod
    def of(cls, person: PersonSummary) -> "PersonSummaryOut":
        """Desde el dominio."""
        return cls(
            user_id=person.user_id,
            username=person.username,
            display_name=person.display_name,
            total=person.total,
            found=person.found,
            without_coordinates=person.without_coordinates,
            not_found=person.not_found,
            errors=person.errors,
            cancelled=person.cancelled,
            automatic=person.automatic,
            success_rate=person.success_rate,
            last_at=person.last_at,
        )


class TeamLookupsPageOut(_CamelModel):
    """Una página de las búsquedas de todos."""

    items: list[TeamLookupOut]
    next_before: int | None = Field(
        description="Cursor de la página siguiente (before); null si ya no hay más."
    )
    summary: list[PersonSummaryOut] | None = Field(
        description="Resumen por persona; solo en la primera página (null en las demás)."
    )


def get_team_lookups(request: Request) -> ReadTeamLookups:
    """La lectura armada al arrancar (las pruebas la reemplazan)."""
    reader: ReadTeamLookups = request.app.state.team_lookups
    return reader


Reader = Annotated[ReadTeamLookups, Depends(get_team_lookups)]


@router.post(
    "",
    response_model=TeamLookupsPageOut,
    summary="Búsquedas de todas las personas",
    responses=error_responses(422),
)
async def team_lookups(
    body: TeamLookupsIn, request: Request, response: Response, reader: Reader, user: SuperUser
) -> TeamLookupsPageOut:
    """Las consultas de todos, de la más nueva a la más vieja, con sus filtros.

    La primera página queda en la bitácora de auditoría (quién revisó, desde
    dónde y con qué filtros) y trae el resumen por persona.
    """
    filters = TeamLookupFilters(
        user_id=body.user_id,
        statuses=tuple(dict.fromkeys(body.statuses)),
        source=body.source,
        date_from=body.date_from,
        date_to=body.date_to,
        digits=digits_filter(body.digits),
        origin=body.origin,
    )
    page = await reader.page(
        user,
        filters,
        ip=client_ip(request),
        before=body.before,
        limit=body.limit,
        purpose=body.purpose,
    )
    # Trae números y ubicaciones de todos: que ningún intermediario la guarde.
    response.headers["Cache-Control"] = "no-store"
    return TeamLookupsPageOut(
        items=[TeamLookupOut.of_team(item) for item in page.items],
        next_before=page.next_before,
        summary=None if page.summary is None else [PersonSummaryOut.of(p) for p in page.summary],
    )
