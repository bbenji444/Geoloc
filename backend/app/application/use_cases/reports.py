"""Generar el reporte de una carpeta o de una consulta, en PDF o HTML (ADR-0005).

Benji, 02/12/2026: «se tiene que hacer para cualquier carpeta o búsqueda
individual que yo solicite».

Los pasos:

1. Se leen los datos **con los permisos de quien pide** (la seguridad por
   filas ya está en los repositorios):
   - una carpeta: la propia o, si es superusuario, cualquiera; sus números y
     el trayecto de cada uno: todas sus consultas de la dueña de la carpeta
     en el periodo elegido (el mismo filtro de días que el trayecto de
     «Casos», Benji 04/12/2026), con el radio de coincidencia elegido y
     los colores que se le cambiaron a cada número en la pantalla;
   - una consulta: solo una propia, igual que el historial.
2. De los IMEI que trajeron las consultas se toma el TAC y se busca la ficha
   del equipo **ya guardada** (ADR-0004) o, si no hay, la marca y el modelo de
   la lista TAC de la base. El reporte nunca sale a internet.
3. Se dibuja el archivo en un hilo aparte (WeasyPrint tarda ~1 s).
4. Se deja en la bitácora quién lo generó, de qué y en qué formato, **sin el
   número completo**.

No hace: no consulta a las compañías, no guarda el archivo ni sabe de HTTP.
"""

import asyncio
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime

from app.application.audit import Actor, AuditEntry
from app.application.clock import MEXICO_CITY
from app.application.ports.cases import CaseStorePort
from app.application.ports.device_catalog import DeviceCachePort, TacDirectoryPort
from app.application.ports.reports import (
    ReportData,
    ReportDevice,
    ReportDocumentsPort,
    ReportNumber,
    ReportStorePort,
)
from app.domain.access import AuthUser
from app.domain.automatic_lookups import masked_phone
from app.domain.cases import TrackPeriod, TrackPoint, summarize
from app.domain.coincidences import COINCIDENCE_M, coincidence_radius
from app.domain.devices import DeviceProfile, display_name
from app.domain.errors import CaseNotFoundError
from app.domain.lookup_history import LookupRecord
from app.domain.reports import (
    LookupNotFoundError,
    ReportFormat,
    ReportKind,
    lane_colors,
    legs,
    report_code,
    report_filename,
    tacs,
    totals,
)

ACTION_CASE_REPORT = "report.case_generated"
ACTION_LOOKUP_REPORT = "report.lookup_generated"
ENTITY_CASE = "case"
ENTITY_LOOKUP = "lookup"
_MEDIA_TYPE = {
    ReportFormat.PDF: "application/pdf",
    ReportFormat.HTML: "text/html; charset=utf-8",
}
_CASE_NOT_FOUND = "No existe esa carpeta."
_LOOKUP_NOT_FOUND = "No existe esa consulta en tu historial."
# Los 10 dígitos que se tapan en la bitácora (``masked_phone``).
_PHONE_DIGITS = 10


@dataclass(frozen=True, slots=True)
class ReportFile:
    """El archivo listo para descargar.

    Attributes:
        content: Sus bytes.
        media_type: ``application/pdf`` o ``text/html; charset=utf-8``.
        filename: El nombre sugerido (sin el número consultado).
    """

    content: bytes
    media_type: str
    filename: str


def point_of(record: LookupRecord) -> TrackPoint:
    """Una consulta del historial como parada (para el reporte de una consulta).

    Args:
        record: La consulta, como la ve quien la hizo.

    Returns:
        La parada, con la antena, el IMEI y el modelo si los trajo.
    """
    found = record.result
    return TrackPoint(
        lookup_id=record.lookup_id,
        at=record.created_at,
        source=record.source,
        status=record.status,
        lat=found.lat if found else None,
        lng=found.lng if found else None,
        radius_m=found.radius_m if found else None,
        cell_id=found.cell_id if found else None,
        automatic=record.automatic,
        lac=found.lac if found else None,
        mcc=found.mcc if found else None,
        mnc=found.mnc if found else None,
        imei=found.imei if found else None,
        device_model=found.device_model if found else None,
    )


def _digits(query: str) -> str:
    # El historial guarda el número como lo escribió la persona (puede traer
    # espacios o +52): para la bitácora y el reporte, sus últimos 10 dígitos.
    digits = "".join(ch for ch in query if ch.isdigit())
    return digits[-_PHONE_DIGITS:]


class GenerateReports:
    """Los reportes que puede pedir una persona.

    Args:
        cases: Las carpetas, vistas por quien pide.
        store: La consulta suelta y la bitácora.
        device_cache: Las fichas del equipo ya armadas.
        tac_directory: La lista TAC de la base (marca y modelo sin internet).
        documents: Quien dibuja el PDF y el HTML.
        clock: La hora actual (UTC), para el expediente y el pie.
    """

    def __init__(  # noqa: PLR0913 — cada colaborador por nombre, sin agruparlos a la fuerza
        self,
        *,
        cases: CaseStorePort,
        store: ReportStorePort,
        device_cache: DeviceCachePort,
        tac_directory: TacDirectoryPort,
        documents: ReportDocumentsPort,
        clock: Callable[[], datetime],
    ) -> None:
        self._cases = cases
        self._store = store
        self._device_cache = device_cache
        self._tac_directory = tac_directory
        self._documents = documents
        self._clock = clock

    async def case(  # noqa: PLR0913 — persona, IP, carpeta, formato, filtros y colores.
        self,
        user: AuthUser,
        ip: str | None,
        case_id: int,
        fmt: ReportFormat,
        *,
        period: TrackPeriod | None = None,
        coincidence_m: float = COINCIDENCE_M,
        colors: Mapping[str, str] | None = None,
    ) -> ReportFile:
        """El reporte de una carpeta que quien pide puede ver.

        Args:
            user: Quién lo pide.
            ip: Su IP, para la bitácora.
            case_id: La carpeta.
            fmt: PDF o HTML.
            period: De qué día a qué día (el mismo filtro que el trayecto);
                ``None`` o sin límites es todo el historial de cada número.
            coincidence_m: El radio de las «Coincidencias», en metros (de
                ``COINCIDENCE_MIN_M`` a ``COINCIDENCE_MAX_M``).
            colors: El color de cada número que se cambió en «Casos»
                (``#rrggbb``), por sus 10 dígitos; los demás van con el de
                fábrica.

        Returns:
            El archivo.

        Raises:
            CaseNotFoundError: Si no existe o no puede verla.
            CaseValidationError: Si el radio está fuera de sus límites o un
                color no es ``#rrggbb``.
        """
        radius = coincidence_radius(coincidence_m)
        chosen = lane_colors(colors or {})
        period = period or TrackPeriod()
        window = period.window(MEXICO_CITY)
        detail = await self._cases.get_case(case_id)
        if detail is None:
            raise CaseNotFoundError(_CASE_NOT_FOUND)
        numbers: list[ReportNumber] = []
        # En el orden de la carpeta (el más reciente arriba), el mismo de la
        # lista de «Casos»: así cada número lleva la misma letra en la tabla
        # y el mismo color que en la pantalla. De este orden sale también su
        # orden de alta, y con él su color de fábrica (``laneColor`` y
        # ``view.lane_color``). Antes iban al revés y el número de arriba
        # salía de otro color en el reporte (revisión del 05/12/2026).
        for entry in detail.numbers:
            found = await self._cases.track(case_id, entry.query, window)
            if found is None:
                # Lo quitaron mientras se armaba el reporte: no va.
                continue
            numbers.append(
                ReportNumber(
                    query=entry.query,
                    label=entry.label,
                    added_at=entry.added_at,
                    follow=entry.follow,
                    points=found.points,
                    legs=legs(found.points),
                    summary=summarize(found.points),
                    truncated=found.truncated,
                    color=chosen.get(entry.query),
                )
            )
        now = self._clock()
        data = ReportData(
            kind=ReportKind.CASE,
            entity_id=case_id,
            code=report_code(ReportKind.CASE, case_id, now),
            title=detail.summary.draft.name,
            case=detail.summary,
            period=period,
            coincidence_m=radius,
            numbers=tuple(numbers),
            devices=await self._devices([p for n in numbers for p in n.points], now),
            totals=totals([number.summary for number in numbers]),
            generated_at=now,
            generated_by=user.display_name or user.username,
            generated_by_username=user.username,
        )
        content = await self._render(data, fmt)
        audit = AuditEntry(
            Actor(user.username, ip),
            ACTION_CASE_REPORT,
            {
                "formato": fmt.value,
                "nombre": detail.summary.draft.name,
                "numeros": len(numbers),
                "consultas": data.totals.points,
                # El periodo y el radio con que se armó (sin límite: null).
                "desde": period.from_date.isoformat() if period.from_date else None,
                "hasta": period.to_date.isoformat() if period.to_date else None,
                "radio_m": round(radius),
            },
        )
        await self._store.record(audit, ENTITY_CASE, case_id)
        return ReportFile(
            content, _MEDIA_TYPE[fmt], report_filename(ReportKind.CASE, case_id, fmt, now)
        )

    async def lookup(
        self, user: AuthUser, ip: str | None, lookup_id: int, fmt: ReportFormat
    ) -> ReportFile:
        """El reporte de una consulta propia del historial.

        Args:
            user: Quién lo pide.
            ip: Su IP, para la bitácora.
            lookup_id: La consulta.
            fmt: PDF o HTML.

        Returns:
            El archivo.

        Raises:
            LookupNotFoundError: Si no existe o no es suya.
        """
        record = await self._store.lookup(lookup_id)
        if record is None:
            raise LookupNotFoundError(_LOOKUP_NOT_FOUND)
        point = point_of(record)
        query = _digits(record.query)
        now = self._clock()
        number = ReportNumber(
            query=query,
            label="",
            added_at=None,
            follow=None,
            points=(point,),
            legs=legs([point]),
            summary=summarize([point]),
        )
        data = ReportData(
            kind=ReportKind.LOOKUP,
            entity_id=lookup_id,
            code=report_code(ReportKind.LOOKUP, lookup_id, now),
            title=f"Consulta {lookup_id}",
            case=None,
            # Una sola consulta: ni periodo ni coincidencias (el radio queda
            # en el de siempre, no se usa).
            period=TrackPeriod(),
            coincidence_m=COINCIDENCE_M,
            numbers=(number,),
            devices=await self._devices([point], now),
            totals=totals([number.summary]),
            generated_at=now,
            generated_by=user.display_name or user.username,
            generated_by_username=user.username,
        )
        content = await self._render(data, fmt)
        audit = AuditEntry(
            Actor(user.username, ip),
            ACTION_LOOKUP_REPORT,
            {"formato": fmt.value, "numero": masked_phone(query)},
        )
        await self._store.record(audit, ENTITY_LOOKUP, lookup_id)
        return ReportFile(
            content, _MEDIA_TYPE[fmt], report_filename(ReportKind.LOOKUP, lookup_id, fmt, now)
        )

    async def _render(self, data: ReportData, fmt: ReportFormat) -> bytes:
        if fmt is ReportFormat.PDF:
            # WeasyPrint es síncrono y tarda: en un hilo, para no frenar la API.
            return await asyncio.to_thread(self._documents.pdf, data)
        html = await asyncio.to_thread(self._documents.html, data)
        return html.encode("utf-8")

    async def _devices(
        self, points: Sequence[TrackPoint], now: datetime
    ) -> tuple[ReportDevice, ...]:
        devices: list[ReportDevice] = []
        for tac in tacs(points):
            profile = await self._device_cache.get(tac)
            if profile is not None:
                image = None
                if profile.has_image and profile.profile_id is not None:
                    image = await self._device_cache.image(profile.profile_id)
                devices.append(ReportDevice(profile, image))
                continue
            entry = await self._tac_directory.find(tac)
            devices.append(
                ReportDevice(
                    DeviceProfile(
                        tac=tac,
                        found=entry is not None,
                        fetched_at=now,
                        brand=display_name(entry.brand) if entry else None,
                        name=display_name(entry.name) if entry else None,
                        model_code=entry.model_code if entry else None,
                        year=entry.year if entry else None,
                        variant=entry.variant if entry else None,
                        complete=False,
                    ),
                    None,
                )
            )
        return tuple(devices)
