"""Consultas en segundo plano: ``/api/v1/lookups``.

Una consulta real tarda hasta unos 4 minutos, así que funciona como un
turno (``application/use_cases/lookup_jobs.py``):

- ``POST /lookups``: pide la consulta y responde **202** al momento con su
  turno (``jobId``). ``source`` es ``fuente_a`` (Telcel) o ``fuente_b`` (Altán)
  y es obligatoria: la compañía se decide antes de consultar y no se pregunta
  a las dos a la vez (Benji, 07/12/2026: «no estresamos al sistema»); así
  cada consulta cobra el precio de su compañía (ADR-0011);
- ``GET /lookups?ids=a,b``: cómo va cada turno (la pantalla pregunta cada
  2 s). Los turnos que no existen o son de otra persona no aparecen;
- ``DELETE /lookups/{jobId}``: cancela un turno en curso.
- ``POST /lookups/history``: todas las consultas de la persona, de la más
  nueva a la más vieja, por páginas, con buscador por dígitos (el
  historial). Es POST porque lleva dígitos del número.

El número viaja en el **cuerpo** del POST y en las respuestas, nunca en la
URL: así no queda en los logs de nginx ni del gateway de Oráculo, ni en el
historial del navegador (especificación, sección 8). El turno sí va en la
URL: es un valor al azar que no dice nada del número.

Cada turno trae, al terminar, el formato normalizado (especificación,
sección 7.2) en ``result``, o el error de la compañía en ``error``.

No hace: no aplica las reglas (``RunLookup`` y ``LookupJobs``) ni escribe
logs con el número.
"""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.api.auth import CurrentUser, client_ip, via_gateway
from app.api.errors import error_responses
from app.application.use_cases.lookup import LookupOutcome, LookupRequest
from app.application.use_cases.lookup_history import ReadLookupHistory
from app.application.use_cases.lookup_jobs import JobState, LookupJob, LookupJobs
from app.domain.errors import InvalidRequestError
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.lookup_history import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    HistoryOutcome,
    HistoryQuery,
    LookupRecord,
    digits_filter,
)

router = APIRouter(
    prefix="/lookups",
    tags=["consultas"],
    responses=error_responses(status.HTTP_401_UNAUTHORIZED),
)

# Cuántos turnos se pueden preguntar de una vez (el tope de consultas en
# curso por persona es 50; con 100 sobra).
MAX_IDS_PER_POLL = 100
# Los turnos son 32 caracteres hexadecimales (secrets.token_hex(16)).
_JOB_ID_PATTERN = r"^[0-9a-f]{32}$"


class _CamelModel(BaseModel):
    # La pantalla habla camelCase (cellId, externalUrl), como el contrato.
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class LookupIn(_CamelModel):
    """Lo que manda la pantalla."""

    source: LookupSource = Field(description="Compañía a consultar (una sola).")
    query: str = Field(description="El número, tal como lo escribió el analista.")


class LookupOut(_CamelModel):
    """Resultado normalizado de una consulta."""

    lookup_id: int = Field(description="Id de la consulta en la bitácora.")
    status: LookupStatus
    query: str
    source: LookupSource | None = Field(
        description="La compañía que respondió; null si en automático ninguna tenía el número."
    )
    cell_id: str | None = Field(description="Identificador de la celda (antena).")
    lac: str | None = Field(description="Código de área de la celda.")
    mcc: str | None = Field(description="Código de país de la red (334 = México).")
    mnc: str | None = Field(description="Código de la compañía en ese país.")
    imei: str | None = Field(description="IMEI del dispositivo.")
    device_model: str | None = Field(description="Marca y modelo del dispositivo.")
    lat: float | None = Field(
        description="Latitud de la antena; null si no hay coordenadas válidas (nunca 0, 0)."
    )
    lng: float | None = Field(description="Longitud de la antena; null a la par de lat.")
    radius_m: float | None = Field(
        description="Radio de cobertura en metros, si la fuente lo envía; null si no."
    )
    external_url: str | None

    @classmethod
    def of(cls, outcome: LookupOutcome) -> "LookupOut":
        """Desde el caso de uso."""
        found = outcome.location
        return cls(
            lookup_id=outcome.lookup_id,
            status=outcome.status,
            query=outcome.query,
            source=outcome.source,
            cell_id=found.cell_id if found else None,
            lac=found.lac if found else None,
            mcc=found.mcc if found else None,
            mnc=found.mnc if found else None,
            imei=found.imei if found else None,
            device_model=found.device_model if found else None,
            lat=found.lat if found else None,
            lng=found.lng if found else None,
            radius_m=found.radius_m if found else None,
            external_url=found.external_url if found else None,
        )


class HistoryItemOut(LookupOut):
    """Una consulta del historial: el resultado, cuándo terminó y cuánto tardó."""

    received_at: datetime = Field(description="Cuándo terminó la consulta (UTC).")
    elapsed_ms: int = Field(description="Cuánto tardó la compañía, en milisegundos.")
    automatic: bool = Field(description="Si la hizo una búsqueda automática.")

    @classmethod
    def of_record(cls, record: LookupRecord) -> "HistoryItemOut":
        """Desde la bitácora."""
        found = record.result
        return cls(
            lookup_id=record.lookup_id,
            status=record.status,
            query=record.query,
            source=record.source,
            cell_id=found.cell_id if found else None,
            lac=found.lac if found else None,
            mcc=found.mcc if found else None,
            mnc=found.mnc if found else None,
            imei=found.imei if found else None,
            device_model=found.device_model if found else None,
            lat=found.lat if found else None,
            lng=found.lng if found else None,
            radius_m=found.radius_m if found else None,
            external_url=found.external_url if found else None,
            received_at=record.created_at,
            elapsed_ms=record.duration_ms,
            automatic=record.automatic,
        )


class HistoryPageOut(_CamelModel):
    """Una página del historial."""

    items: list[HistoryItemOut]
    next_before: int | None = Field(
        description="Cursor de la página siguiente (parámetro before); null si ya no hay más."
    )


class JobErrorOut(BaseModel):
    """Por qué falló un turno."""

    code: str
    message: str


class JobOut(_CamelModel):
    """Cómo va un turno."""

    job_id: str = Field(description="El turno.")
    state: JobState
    query: str
    source: LookupSource | None = Field(description="La compañía pedida; null = automático.")
    elapsed_ms: int = Field(description="Cuánto lleva, o cuánto tardó si ya terminó.")
    result: LookupOut | None = Field(description="El resultado, cuando state es done.")
    error: JobErrorOut | None = Field(description="El error, cuando state es failed.")

    @classmethod
    def of(cls, job: LookupJob, now: float) -> "JobOut":
        """Desde el turno."""
        return cls(
            job_id=job.job_id,
            state=job.state,
            query=job.query,
            source=job.source,
            elapsed_ms=job.elapsed_ms(now),
            result=LookupOut.of(job.outcome) if job.outcome else None,
            error=JobErrorOut(code=job.error.code, message=job.error.message)
            if job.error
            else None,
        )


def get_lookup_jobs(request: Request) -> LookupJobs:
    """Los turnos armados al arrancar (las pruebas los reemplazan)."""
    jobs: LookupJobs = request.app.state.lookup_jobs
    return jobs


Jobs = Annotated[LookupJobs, Depends(get_lookup_jobs)]


def get_lookup_history(request: Request) -> ReadLookupHistory:
    """El historial armado al arrancar (las pruebas lo reemplazan)."""
    history: ReadLookupHistory = request.app.state.lookup_history
    return history


History = Annotated[ReadLookupHistory, Depends(get_lookup_history)]


@router.post(
    "",
    response_model=JobOut,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Pedir una consulta",
    responses=error_responses(status.HTTP_429_TOO_MANY_REQUESTS),
)
async def create_lookup(body: LookupIn, request: Request, user: CurrentUser, jobs: Jobs) -> JobOut:
    """Lanza la consulta en segundo plano y responde su turno."""
    job = await jobs.start(
        user,
        LookupRequest(
            source=body.source,
            query=body.query,
            via_gateway=via_gateway(request),
            client_ip=client_ip(request),
        ),
    )
    return JobOut.of(job, jobs.now())


@router.get("", response_model=list[JobOut], summary="Cómo van las consultas")
async def list_lookups(
    user: CurrentUser,
    jobs: Jobs,
    ids: Annotated[str, Query(description="Turnos separados por comas.")] = "",
) -> list[JobOut]:
    """Los turnos pedidos que son de la persona."""
    wanted = [job_id for job_id in ids.split(",") if job_id]
    if len(wanted) > MAX_IDS_PER_POLL:
        msg = f"Se pueden preguntar hasta {MAX_IDS_PER_POLL} consultas a la vez."
        raise InvalidRequestError(msg)
    now = jobs.now()
    return [JobOut.of(job, now) for job in jobs.status(user, wanted)]


class HistoryIn(_CamelModel):
    """Qué parte del historial se pide (en el cuerpo: el buscador lleva dígitos)."""

    located: bool = Field(default=False, description="Solo las que trajeron un punto en el mapa.")
    source: LookupSource | None = Field(default=None, description="Solo las de esta compañía.")
    outcome: HistoryOutcome | None = Field(
        default=None,
        description="Solo las exitosas (trajeron un punto) o solo las que no.",
    )
    digits: str | None = Field(
        default=None,
        max_length=32,
        description="Lo escrito en el buscador; solo cuentan los dígitos (hasta 10).",
    )
    before: int | None = Field(
        default=None, ge=1, description="Cursor: nextBefore de la página anterior."
    )
    limit: int = Field(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE)


@router.post("/history", response_model=HistoryPageOut, summary="Todas mis consultas")
async def lookup_history(
    body: HistoryIn, response: Response, _user: CurrentUser, history: History
) -> HistoryPageOut:
    """Las consultas de quien pide, de la más nueva a la más vieja.

    Solo las propias: la persona sale de la sesión, no de un parámetro. Es
    POST, no GET, porque el buscador lleva dígitos del número y el número
    nunca va en la URL (especificación, sección 8). No cambia nada.
    """
    query = HistoryQuery(
        located=body.located,
        source=body.source,
        outcome=body.outcome,
        digits=digits_filter(body.digits),
        before=body.before,
        limit=body.limit,
    )
    page = await history.page(query)
    # Trae números y ubicaciones: que ningún intermediario la guarde.
    response.headers["Cache-Control"] = "no-store"
    return HistoryPageOut(
        items=[HistoryItemOut.of_record(item) for item in page.items],
        next_before=page.next_before,
    )


@router.delete(
    "/{job_id}",
    response_model=JobOut,
    summary="Cancelar una consulta",
    responses=error_responses(status.HTTP_404_NOT_FOUND),
)
async def cancel_lookup(
    job_id: Annotated[str, Path(pattern=_JOB_ID_PATTERN)], user: CurrentUser, jobs: Jobs
) -> JobOut:
    """Cancela el turno si sigue en curso."""
    job = jobs.cancel(user, job_id)
    return JobOut.of(job, jobs.now())
