"""Puertos y datos del reporte de una carpeta o de una consulta (ADR-0005).

``ReportData`` es todo lo que lleva un reporte, ya leído con los permisos de
quien lo pide. Lo arma ``GenerateReports`` y lo dibujan los adaptadores de
``adapters/reports/`` (PDF con WeasyPrint y HTML interactivo con MapLibre).

- ``ReportStorePort``: lee **una consulta propia** (como el historial) y
  deja en la bitácora que se generó un reporte.
- ``ReportDocumentsPort``: convierte ``ReportData`` en el archivo.

No hace: no decide qué consultas salen en un caso (``CaseStorePort``) ni
arma la ficha del equipo (la lee de su caché, ADR-0004).
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from app.application.audit import AuditEntry
from app.application.ports.cases import CaseFollow, CaseSummary
from app.domain.cases import TrackPeriod, TrackPoint, TrackSummary
from app.domain.devices import DeviceImage, DeviceProfile
from app.domain.lookup_history import LookupRecord
from app.domain.reports import Leg, ReportKind, ReportTotals


@dataclass(frozen=True, slots=True)
class ReportNumber:
    """Un número del reporte con su trayecto.

    Attributes:
        query: Los 10 dígitos.
        label: Su etiqueta en la carpeta («Sospechoso 1»); vacía en una
            consulta suelta.
        added_at: Desde cuándo está en la carpeta (``None`` en una consulta).
        follow: Su seguimiento automático, si tiene.
        points: Sus consultas del periodo, de la más vieja a la más nueva.
        legs: El tramo que llega a cada consulta (a la par de ``points``).
        summary: Puntos, distancia y horas.
        truncated: Si en el periodo había más de ``MAX_TRACK_POINTS``
            consultas (van solo las más recientes).
        color: El color que le eligieron en «Casos» (``#rrggbb``), si se
            cambió; sin él, el de fábrica por su orden de alta
            (``view.lane_color``).
    """

    query: str
    label: str
    added_at: datetime | None
    follow: CaseFollow | None
    points: tuple[TrackPoint, ...]
    legs: tuple[Leg | None, ...]
    summary: TrackSummary
    truncated: bool = False
    color: str | None = None


@dataclass(frozen=True, slots=True)
class ReportDevice:
    """La ficha de un equipo que aparece en el reporte.

    Attributes:
        profile: Lo que se sabe del modelo (de la caché o de la lista TAC).
        image: Su foto, si está guardada.
    """

    profile: DeviceProfile
    image: DeviceImage | None


@dataclass(frozen=True, slots=True)
class ReportData:
    """Todo lo que lleva un reporte.

    Attributes:
        kind: Carpeta o consulta.
        entity_id: El id de la carpeta o de la consulta.
        code: El número de expediente (``LOC-C000007-…``).
        title: El título de la portada (nombre de la carpeta, o «Consulta 41»).
        case: La carpeta, si es reporte de carpeta.
        period: De qué día a qué día son las consultas de cada número (el
            mismo filtro que el trayecto); sin límites, todo su historial.
        coincidence_m: El radio de las «Coincidencias», en metros.
        numbers: Los números con su trayecto.
        devices: Las fichas de los equipos (por TAC).
        totals: Los totales de todos los números.
        generated_at: Cuándo se generó (UTC).
        generated_by: Quién lo pidió (su nombre para mostrar).
        generated_by_username: Su usuario (para el pie).
    """

    kind: ReportKind
    entity_id: int
    code: str
    title: str
    case: CaseSummary | None
    period: TrackPeriod
    coincidence_m: float
    numbers: tuple[ReportNumber, ...]
    devices: tuple[ReportDevice, ...]
    totals: ReportTotals
    generated_at: datetime
    generated_by: str
    generated_by_username: str


class ReportStorePort(Protocol):
    """Lo que el reporte lee y escribe fuera de las carpetas."""

    async def lookup(self, lookup_id: int) -> LookupRecord | None:
        """Una consulta **propia** (como el historial), o ``None``.

        Ni el superusuario lee aquí la de otra persona.
        """
        ...

    async def record(self, audit: AuditEntry, entity_type: str, entity_id: int) -> None:
        """Deja en la bitácora que se generó un reporte.

        Args:
            audit: Quién, qué acción y con qué datos (sin el número completo).
            entity_type: ``case`` o ``lookup``.
            entity_id: El id de la carpeta o de la consulta.
        """
        ...


class ReportDocumentsPort(Protocol):
    """Convierte los datos del reporte en el archivo."""

    def pdf(self, data: ReportData) -> bytes:
        """El reporte en PDF (A4). Tarda: se llama desde un hilo aparte."""
        ...

    def html(self, data: ReportData) -> str:
        """El reporte en un solo archivo HTML interactivo."""
        ...
