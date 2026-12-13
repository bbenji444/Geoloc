"""Mis búsquedas automáticas: ``/api/v1/automatic-lookups`` (F6, ADR-0002 y ADR-0006).

- ``GET``: las propias, con cuántas consultas suman al día (``dailyRuns``;
  solo informa, no hay tope);
- ``POST``: crea una (201); si no cumple las reglas, 422 ``invalid_schedule``
  con ``details.problemas[{campo, mensaje}]``;
- ``PUT /{id}``: la cambia (también pausar con ``isActive=false``);
- ``DELETE /{id}``: la borra (204); sus corridas y consultas se quedan;
- ``GET /{id}/runs``: sus últimas 50 corridas.

La regla: desde el 06/12/2026 la pantalla manda ``mode=every`` (ADR-0009): en
``every``, ``startsAt`` y ``endsAt`` (fecha y hora de la Ciudad de México) y
``everyMinutes`` (1 o más; sin tope). Las de antes (ADR-0006): ``mode`` es
``times`` (horas fijas, en ``times``) o ``interval`` (cada X minutos, en
``interval``: ``start``, ``everyMinutes`` y ``count`` o ``until``); ``startsOn``
es el primer día del rango (opcional) y ``endsOn`` el último. Sin ``mode`` se
entiende ``times``, como antes.

``reportEmails`` es la lista de correos (hasta 5) a los que va el reporte
PDF de cada corrida; un correo mal escrito da 422 con ``campo=reportEmails``.

De otra persona o inexistente: 404. El número va en el cuerpo y en las
respuestas, nunca en la URL (especificación, sección 8); las respuestas no se
guardan en ningún intermediario (``no-store``). Las horas van como «HH:MM».

No hace: no aplica las reglas (``ManageAutomaticLookups``) ni corre las
búsquedas (el reloj de ``app/main.py``).
"""

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.api.auth import CurrentUser, client_ip
from app.api.errors import error_responses
from app.application.ports.automatic_lookups import RunRecord
from app.application.use_cases.automatic_lookups import (
    AutomaticLookupForm,
    AutomaticLookupView,
    ManageAutomaticLookups,
)
from app.domain.automatic_lookups import MAX_NOTE_CHARS, EveryRequest, RunStatus
from app.domain.automatic_plan import (
    MAX_INTERVAL_RUNS,
    EveryRule,
    IntervalRequest,
    IntervalRule,
    ScheduleMode,
    parse_clock,
)
from app.domain.lookup import LookupSource
from app.domain.report_emails import MAX_EMAIL_CHARS, MAX_REPORT_EMAILS
from app.domain.schedule import (
    DAYS_PER_WEEK,
    MAX_RUNS_PER_DAY,
    MINUTES_PER_DAY,
    format_time,
    parse_time,
)


def _no_store(response: Response) -> None:
    # Traen números: que ningún intermediario guarde la respuesta.
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(
    prefix="/automatic-lookups",
    tags=["búsquedas automáticas"],
    responses=error_responses(status.HTTP_401_UNAUTHORIZED),
    dependencies=[Depends(_no_store)],
)

# Tope de lo que llega antes de revisar las reglas: el número con espacios,
# guiones y +52 no pasa de 20 caracteres.
_MAX_QUERY_CHARS = 20
# Una hora «HH:MM» tiene 5 caracteres; con espacios alrededor, unos más.
_MAX_CLOCK_CHARS = 8

LookupId = Annotated[int, Path(ge=1)]


class _CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class IntervalIn(_CamelModel):
    """«Cada X minutos»: desde qué hora, cada cuánto y cuántas o hasta qué hora.

    Los topes de aquí solo frenan basura; los mensajes claros (de 1 a 720
    minutos, al menos una, una de las dos) son del dominio.
    """

    start: str = Field(max_length=_MAX_CLOCK_CHARS, description="Primera hora «HH:MM».")
    every_minutes: int = Field(ge=0, le=MINUTES_PER_DAY, description="Minutos entre consultas.")
    count: int | None = Field(
        default=None,
        ge=0,
        le=MINUTES_PER_DAY,
        description="Cuántas consultas cada día (o `until`, no las dos).",
    )
    until: str | None = Field(
        default=None,
        max_length=_MAX_CLOCK_CHARS,
        description="Hora de fin «HH:MM» (o `count`); antes que `start`, es del día siguiente.",
    )

    def request(self) -> IntervalRequest:
        """Como lo pide el dominio.

        Raises:
            ScheduleValidationError: Si una hora no es «HH:MM».
        """
        return IntervalRequest(
            start=parse_clock(self.start, "intervalStart"),
            every=self.every_minutes,
            count=self.count,
            until=parse_clock(self.until, "intervalUntil") if self.until is not None else None,
        )


class EveryIn(_CamelModel):
    """Desde, hasta y cada cuánto (ADR-0009).

    Sin topes: solo se pide que el fin no sea antes del inicio y al menos un
    minuto entre consultas (lo revisa el dominio, con su mensaje).
    """

    starts_at: datetime = Field(description="Primera consulta (fecha y hora de la CDMX).")
    ends_at: datetime = Field(description="Después de esta ya no se consulta.")
    every_minutes: int = Field(ge=0, description="Minutos entre una consulta y la siguiente.")

    def request(self) -> EveryRequest:
        """Como lo pide el dominio (sin zona: hora de la Ciudad de México)."""
        return EveryRequest(
            starts_at=self.starts_at.replace(tzinfo=None),
            ends_at=self.ends_at.replace(tzinfo=None),
            every=self.every_minutes,
        )


class AutomaticLookupIn(_CamelModel):
    """Lo que manda la pantalla al crear o cambiar una."""

    query: str = Field(max_length=_MAX_QUERY_CHARS, description="El número (10 dígitos).")
    source: LookupSource = Field(description="La compañía: fuente_a (Telcel) o fuente_b (Altán).")
    note: str = Field(default="", max_length=MAX_NOTE_CHARS * 2, description="Nota opcional.")
    mode: ScheduleMode = Field(
        default=ScheduleMode.TIMES,
        description=(
            "`every`: desde, hasta y cada cuánto (`every`). Antes: `times` (horas fijas) "
            "o `interval` (cada X minutos)."
        ),
    )
    times: list[str] = Field(
        default_factory=list,
        max_length=MAX_RUNS_PER_DAY * 2,
        description="Horas «HH:MM» (hora de la Ciudad de México); solo con `mode=times`.",
    )
    interval: IntervalIn | None = Field(default=None, description="Solo con `mode=interval`.")
    days: list[int] = Field(
        default_factory=list,
        max_length=DAYS_PER_WEEK,
        description="Días ISO (1 = lunes); vacío = todos.",
    )
    starts_on: date | None = Field(
        default=None, description="Primer día en que corre; vacío = desde que se guarda."
    )
    ends_on: date | None = Field(
        default=None, description="Último día en que corre (no con `mode=every`)."
    )
    every: EveryIn | None = Field(default=None, description="Solo con `mode=every`.")
    notify_email: bool = True
    is_active: bool = True
    report_emails: list[Annotated[str, Field(max_length=MAX_EMAIL_CHARS)]] = Field(
        default_factory=list,
        max_length=MAX_REPORT_EMAILS * 2,
        description="Correos a los que va el reporte (PDF y HTML) de cada corrida; vacío = nadie.",
    )

    def form(self) -> AutomaticLookupForm:
        """Como lo pide el caso de uso.

        En cada X minutos no se leen ``times``: las horas salen de la regla.

        Raises:
            ScheduleValidationError: Si una hora no es «HH:MM».
        """
        interval = (
            self.interval.request()
            if self.mode is ScheduleMode.INTERVAL and self.interval
            else None
        )
        times = (
            tuple(parse_time(value) for value in self.times)
            if self.mode is ScheduleMode.TIMES
            else ()
        )
        return AutomaticLookupForm(
            query=self.query,
            source=self.source,
            note=self.note,
            times=times,
            days=tuple(self.days),
            ends_on=self.ends_on,
            notify_email=self.notify_email,
            is_active=self.is_active,
            report_emails=tuple(self.report_emails),
            mode=self.mode,
            interval=interval,
            starts_on=self.starts_on,
            every=self.every.request() if self.mode is ScheduleMode.EVERY and self.every else None,
        )


class RunOut(_CamelModel):
    """Una corrida."""

    slot: datetime = Field(description="La hora programada.")
    status: RunStatus
    lookup_id: int | None = Field(description="La consulta que hizo (para verla en el mapa).")

    @classmethod
    def of(cls, run: RunRecord) -> "RunOut":
        """Desde el caso de uso."""
        return cls(slot=run.slot, status=run.status, lookup_id=run.lookup_id)


class IntervalOut(_CamelModel):
    """La regla de cada X minutos guardada."""

    start: str = Field(description="Primera hora «HH:MM».")
    every_minutes: int
    count: int = Field(description=f"Consultas de cada serie (hasta {MAX_INTERVAL_RUNS}).")
    until: str | None = Field(description="La hora de fin que se eligió, o vacía si fue cantidad.")
    last: str = Field(description="Hora «HH:MM» de la última de la serie.")
    crosses_midnight: bool = Field(description="Si la serie termina al día siguiente.")

    @classmethod
    def of(cls, rule: IntervalRule) -> "IntervalOut":
        """Desde el dominio."""
        return cls(
            start=format_time(rule.start),
            every_minutes=rule.every,
            count=rule.count,
            until=format_time(rule.until) if rule.until is not None else None,
            last=format_time(rule.last()),
            crosses_midnight=rule.crosses_midnight(),
        )


class EveryOut(_CamelModel):
    """Desde, hasta y cada cuánto, guardado."""

    starts_at: datetime = Field(description="Primera consulta (hora de la CDMX, sin zona).")
    ends_at: datetime = Field(description="Fin (hora de la CDMX, sin zona).")
    every_minutes: int
    total: int = Field(description="Cuántas consultas hace en total, de principio a fin.")

    @classmethod
    def of(cls, rule: EveryRule) -> "EveryOut":
        """Desde el dominio."""
        return cls(
            starts_at=rule.start, ends_at=rule.end, every_minutes=rule.every, total=rule.total()
        )


class AutomaticLookupOut(_CamelModel):
    """Una búsqueda automática como la ve su tarjeta."""

    id: int
    query: str
    source: LookupSource
    note: str
    mode: ScheduleMode
    times: list[str] = Field(description="Las horas del día en que corre (en los dos modos).")
    interval: IntervalOut | None
    every: EveryOut | None = Field(description="Desde, hasta y cada cuánto (ADR-0009).")
    days: list[int]
    starts_on: date | None
    ends_on: date
    notify_email: bool
    is_active: bool
    report_emails: list[str] = Field(description="Correos a los que va el reporte (PDF y HTML).")
    expired: bool = Field(description="Si su fecha de fin ya pasó.")
    runs_per_day: int
    total_runs: int = Field(description="Consultas que faltan hasta su fecha de fin.")
    upcoming: list[datetime] = Field(description="Sus siguientes corridas (hasta 3).")
    last_run: RunOut | None

    @classmethod
    def of(cls, view: AutomaticLookupView) -> "AutomaticLookupOut":
        """Desde el caso de uso."""
        stored = view.stored
        draft = stored.draft
        return cls(
            id=stored.lookup_id,
            query=draft.query,
            source=draft.source,
            note=draft.note,
            mode=draft.mode,
            times=[format_time(minutes) for minutes in draft.schedule.times],
            interval=IntervalOut.of(draft.interval) if draft.interval else None,
            every=EveryOut.of(draft.every) if draft.every else None,
            days=list(draft.schedule.days),
            starts_on=draft.starts_on,
            ends_on=draft.ends_on,
            notify_email=draft.notify_email,
            is_active=draft.is_active,
            report_emails=list(draft.report_emails),
            expired=view.expired,
            runs_per_day=view.runs_per_day,
            total_runs=view.total_runs,
            upcoming=list(view.upcoming),
            last_run=RunOut.of(stored.last_run) if stored.last_run else None,
        )


class AutomaticLookupsOut(_CamelModel):
    """Mis búsquedas."""

    items: list[AutomaticLookupOut]
    daily_runs: int = Field(
        description="Corridas de la fecha con más, sumando las prendidas (solo informa)."
    )


def get_automatic_lookups(request: Request) -> ManageAutomaticLookups:
    """El caso de uso armado al arrancar (las pruebas lo reemplazan)."""
    manage: ManageAutomaticLookups = request.app.state.automatic_lookups
    return manage


Manage = Annotated[ManageAutomaticLookups, Depends(get_automatic_lookups)]
# 422 (invalid_schedule) lo documenta error_responses en todas las rutas.
_ERRORS = error_responses(status.HTTP_404_NOT_FOUND)


@router.get("", response_model=AutomaticLookupsOut, summary="Mis búsquedas automáticas")
async def list_automatic_lookups(user: CurrentUser, manage: Manage) -> AutomaticLookupsOut:
    """Las propias, de la más nueva a la más vieja."""
    mine = await manage.mine(user)
    return AutomaticLookupsOut(
        items=[AutomaticLookupOut.of(item) for item in mine.items],
        daily_runs=mine.daily_runs,
    )


@router.post(
    "",
    response_model=AutomaticLookupOut,
    status_code=status.HTTP_201_CREATED,
    summary="Crear una búsqueda automática",
    responses=_ERRORS,
)
async def create_automatic_lookup(
    body: AutomaticLookupIn, request: Request, user: CurrentUser, manage: Manage
) -> AutomaticLookupOut:
    """Guarda una nueva; corre desde su siguiente hora."""
    view = await manage.create(user, client_ip(request), body.form())
    return AutomaticLookupOut.of(view)


@router.put(
    "/{lookup_id}",
    response_model=AutomaticLookupOut,
    summary="Cambiar, pausar o prender una búsqueda automática",
    responses=_ERRORS,
)
async def update_automatic_lookup(
    lookup_id: LookupId,
    body: AutomaticLookupIn,
    request: Request,
    user: CurrentUser,
    manage: Manage,
) -> AutomaticLookupOut:
    """Cambia una propia."""
    view = await manage.update(user, client_ip(request), lookup_id, body.form())
    return AutomaticLookupOut.of(view)


@router.delete(
    "/{lookup_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Borrar una búsqueda automática",
    responses=error_responses(status.HTTP_404_NOT_FOUND),
)
async def delete_automatic_lookup(
    lookup_id: LookupId, request: Request, user: CurrentUser, manage: Manage
) -> Response:
    """La deja de correr; su historia se queda."""
    await manage.delete(user, client_ip(request), lookup_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{lookup_id}/runs",
    response_model=list[RunOut],
    summary="Sus últimas corridas",
    responses=error_responses(status.HTTP_404_NOT_FOUND),
)
async def automatic_lookup_runs(
    lookup_id: LookupId, _user: CurrentUser, manage: Manage
) -> list[RunOut]:
    """Las últimas 50, de la más nueva a la más vieja."""
    return [RunOut.of(run) for run in await manage.runs(lookup_id)]
