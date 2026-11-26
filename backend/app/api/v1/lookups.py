"""Endpoint ``POST /api/v1/lookups``: consultar un identificador en una fuente.

El identificador viaja en el **cuerpo** JSON, nunca en la URL: así no queda
en los logs de nginx ni del gateway de Oráculo, ni en el historial del
navegador (especificación, sección 8). Pide la misma entrada que el resto de
la API (llave de Oráculo o sesión) y tiene un tope por persona y minuto.

Responde siempre el formato normalizado (especificación, sección 7.2) con
``lookupId`` y ``status``. Si la fuente no conoce el identificador responde
200 con ``status: "not_found"`` y los datos en ``null``; si no trae
coordenadas válidas, ``lat`` y ``lng`` van en ``null`` (nunca 0, 0).

No hace: no aplica las reglas (``RunLookup``) ni escribe logs con el
identificador.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.api.auth import CurrentUser, client_ip, via_gateway
from app.api.errors import error_responses
from app.application.use_cases.lookup import LookupOutcome, LookupRequest, RunLookup
from app.domain.lookup import LookupSource, LookupStatus

router = APIRouter(
    prefix="/lookups",
    tags=["consultas"],
    responses=error_responses(
        status.HTTP_401_UNAUTHORIZED,
        status.HTTP_429_TOO_MANY_REQUESTS,
        status.HTTP_503_SERVICE_UNAVAILABLE,
    ),
)


class _CamelModel(BaseModel):
    # La pantalla habla camelCase (recordCode, externalUrl), como el contrato.
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class LookupIn(_CamelModel):
    """Lo que manda la pantalla."""

    source: LookupSource = Field(description="Fuente a consultar.")
    query: str = Field(description="El identificador, tal como lo escribió el analista.")


class LookupOut(_CamelModel):
    """Resultado normalizado de una consulta."""

    lookup_id: int = Field(description="Id de la consulta en la bitácora.")
    status: LookupStatus
    query: str
    source: LookupSource
    label: str | None
    record_code: str | None
    sector_code: str | None
    carrier_code: str | None
    lat: float | None = Field(description="null si no hay coordenadas válidas; nunca 0, 0.")
    lng: float | None = Field(description="null a la par de lat.")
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
            label=found.label if found else None,
            record_code=found.record_code if found else None,
            sector_code=found.sector_code if found else None,
            carrier_code=found.carrier_code if found else None,
            lat=found.lat if found else None,
            lng=found.lng if found else None,
            external_url=found.external_url if found else None,
        )


def get_run_lookup(request: Request) -> RunLookup:
    """El caso de uso armado al arrancar (las pruebas lo reemplazan)."""
    use_case: RunLookup = request.app.state.run_lookup
    return use_case


@router.post("", response_model=LookupOut, summary="Consultar un identificador")
async def create_lookup(
    body: LookupIn,
    request: Request,
    user: CurrentUser,
    run_lookup: Annotated[RunLookup, Depends(get_run_lookup)],
) -> LookupOut:
    """Consulta el identificador en la fuente y lo deja en la bitácora."""
    outcome = await run_lookup.run(
        user,
        LookupRequest(
            source=body.source,
            query=body.query,
            via_gateway=via_gateway(request),
            client_ip=client_ip(request),
        ),
    )
    return LookupOut.of(outcome)
