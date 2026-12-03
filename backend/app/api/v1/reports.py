"""Reportes de una carpeta o de una consulta: ``/api/v1/reports`` (F7, ADR-0005).

- ``POST /case``: el reporte de una carpeta que quien pide puede ver (la
  propia; el superusuario, cualquiera), en PDF o en HTML interactivo, con lo
  del caso o con todo el historial de cada número (``includeAll``).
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

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.api.auth import CurrentUser, client_ip
from app.api.errors import error_responses
from app.application.use_cases.reports import GenerateReports, ReportFile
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


class CaseReportIn(_CamelModel):
    """Qué carpeta y en qué formato."""

    case_id: int = Field(ge=1, description="La carpeta.")
    format: ReportFormat = Field(description="pdf o html (interactivo).")
    include_all: bool = Field(
        default=False,
        description="true: todas las consultas de cada número; false: solo las del caso.",
    )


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
        user, client_ip(request), body.case_id, body.format, include_all=body.include_all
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
