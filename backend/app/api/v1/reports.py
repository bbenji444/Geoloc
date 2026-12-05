"""Reportes de una carpeta o de una consulta: ``/api/v1/reports`` (F7, ADR-0005).

- ``POST /case``: el reporte de una carpeta que quien pide puede ver (la
  propia; el superusuario, cualquiera), en PDF o en HTML interactivo, con
  las consultas de cada número entre ``fromDate`` y ``toDate`` (el mismo
  periodo que el trayecto: días de la Ciudad de México, los dos inclusive;
  ``null`` = sin límite) y el radio de las «Coincidencias»
  (``coincidenceM``, de 100 a 5000 m; 500 si no se manda). ``colors``
  trae el color de cada número que se cambió en la pantalla (``#rrggbb``,
  por sus 10 dígitos), para que el reporte lo pinte igual; los demás van con
  el de fábrica. ``includeAll`` se quitó el 04/12/2026.
- ``POST /lookup``: el reporte de una consulta **propia** del historial.

Los ids van en el **cuerpo** (POST) como el resto del módulo, aunque no son
números de teléfono: así la petición se ve igual en los logs de nginx que
las de las carpetas. La respuesta es el archivo (``attachment``) con un
nombre que nunca lleva el número consultado, y no se guarda en ningún
intermediario (``no-store``). Inexistente o invisible: 404
``case_not_found`` o ``lookup_not_found``. Cada reporte queda en la
bitácora (``report.case_generated`` / ``report.lookup_generated``).

No hace: no arma el reporte (``GenerateReports``) ni consulta a las compañías.
"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.api.auth import CurrentUser, client_ip
from app.api.errors import error_responses
from app.application.use_cases.reports import GenerateReports, ReportFile
from app.domain.cases import TrackPeriod
from app.domain.coincidences import COINCIDENCE_M, COINCIDENCE_MAX_M, COINCIDENCE_MIN_M
from app.domain.reports import ReportFormat

router = APIRouter(
    prefix="/reports",
    tags=["reportes"],
    responses=error_responses(status.HTTP_401_UNAUTHORIZED, status.HTTP_404_NOT_FOUND),
)

_FILE_RESPONSES: dict[int | str, dict[str, object]] = {
    status.HTTP_200_OK: {
        "description": "El archivo del reporte.",
        "content": {"application/pdf": {}, "text/html": {}},
    }
}


class _CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# El periodo del reporte: el mismo filtro de días que el trayecto de «Casos».
_FROM_DATE = "Desde este día (inclusive), en hora de la Ciudad de México; null = sin límite."
_TO_DATE = "Hasta este día (inclusive), en hora de la Ciudad de México; null = sin límite."


class CaseReportIn(_CamelModel):
    """Qué carpeta, en qué formato, de qué periodo y con qué radio de coincidencia."""

    case_id: int = Field(ge=1, description="La carpeta.")
    format: ReportFormat = Field(description="pdf o html (interactivo).")
    from_date: date | None = Field(default=None, description=_FROM_DATE)
    to_date: date | None = Field(default=None, description=_TO_DATE)
    # Sin límites aquí: el mensaje claro del rango lo da el dominio
    # (``coincidence_radius``), con el campo, en un 422 ``invalid_case``.
    coincidence_m: int = Field(
        default=int(COINCIDENCE_M),
        description=(
            f"Radio de las «Coincidencias» en metros, de {COINCIDENCE_MIN_M} a "
            f"{COINCIDENCE_MAX_M} (500 si no se manda)."
        ),
    )

    # Igual que el radio: el formato del color lo revisa el dominio
    # (``lane_colors``), con el campo, en un 422 ``invalid_case``.
    colors: dict[str, str] = Field(
        default_factory=dict,
        description=(
            "El color de cada número que se cambió en la pantalla (#rrggbb), por sus "
            "10 dígitos; los demás van con el de fábrica."
        ),
    )

    def period(self) -> TrackPeriod:
        """El periodo revisado (``toDate`` antes que ``fromDate`` responde 422)."""
        return TrackPeriod(self.from_date, self.to_date)


class LookupReportIn(_CamelModel):
    """Qué consulta del historial y en qué formato."""

    lookup_id: int = Field(ge=1, description="Una consulta propia del historial.")
    format: ReportFormat = Field(description="pdf o html (interactivo).")


def get_reports(request: Request) -> GenerateReports:
    """El caso de uso armado al arrancar (las pruebas lo reemplazan)."""
    reports: GenerateReports = request.app.state.reports
    return reports


Reports = Annotated[GenerateReports, Depends(get_reports)]


def _download(report: ReportFile) -> Response:
    return Response(
        content=report.content,
        media_type=report.media_type,
        headers={
            # El nombre solo trae letras, números y guiones (report_filename).
            "Content-Disposition": f'attachment; filename="{report.filename}"',
            # Trae números y ubicaciones: que ningún intermediario lo guarde.
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post(
    "/case",
    summary="Reporte de una carpeta (PDF o HTML interactivo)",
    response_class=Response,
    responses=_FILE_RESPONSES,
)
async def case_report(
    body: CaseReportIn, request: Request, user: CurrentUser, reports: Reports
) -> Response:
    """Genera el reporte de una carpeta y lo deja en la bitácora."""
    report = await reports.case(
        user,
        client_ip(request),
        body.case_id,
        body.format,
        period=body.period(),
        coincidence_m=body.coincidence_m,
        colors=body.colors,
    )
    return _download(report)


@router.post(
    "/lookup",
    summary="Reporte de una consulta del historial (PDF o HTML interactivo)",
    response_class=Response,
    responses=_FILE_RESPONSES,
)
async def lookup_report(
    body: LookupReportIn, request: Request, user: CurrentUser, reports: Reports
) -> Response:
    """Genera el reporte de una consulta propia y lo deja en la bitácora."""
    report = await reports.lookup(user, client_ip(request), body.lookup_id, body.format)
    return _download(report)
