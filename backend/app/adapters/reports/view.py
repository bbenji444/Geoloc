"""Lo que muestran el PDF y el HTML, calculado de ``ReportData`` (ADR-0005).

Cada número del reporte recibe una **letra** (A, B, C…) y un **color**, y
cada consulta una **etiqueta** («A3»: la tercera consulta del número A). Así
el mapa, la tabla y la línea de tiempo hablan de lo mismo, en el PDF y en el
HTML.

Los colores son los mismos de los números en el trayecto de «Casos»
(``LANE_COLORS`` de ``frontend/src/ui/trajectoryLanes.ts``): el mismo número
se ve del mismo color en la pantalla, en el PDF y en el HTML.

No hace: no lee nada ni dibuja (``render.py``, ``track_map.py``,
``interactive.py``).
"""

import string
from dataclasses import dataclass

from app.application.ports.reports import ReportData, ReportDevice, ReportNumber
from app.domain.cases import CaseStatus, TrackPoint
from app.domain.devices import InvalidImeiError, tac_of
from app.domain.reports import Leg, ReportKind

# Copia de LANE_COLORS (frontend/src/ui/trajectoryLanes.ts): el cian de
# Oráculo primero y luego los que se distinguen de él y del ámbar de Altán
# sobre el mapa oscuro. Si cambian allá, se cambian aquí. Con más números se
# repiten. Sin dorado (Benji, 02/12/2026: «el dorado no me gusta»).
PALETTE = (
    "#00d2ff",
    "#ff5ccd",
    "#b4f05a",
    "#a78bfa",
    "#ff7a6b",
    "#e2e8f0",
)
# Con un solo número la etiqueta es solo el orden («3»), sin letra.
_LETTERS = string.ascii_uppercase


@dataclass(frozen=True, slots=True)
class StopView:
    """Una consulta como se ve en el reporte.

    Attributes:
        tag: Su etiqueta («A3», o «3» con un solo número).
        order: Su lugar en el trayecto del número (desde 1).
        point: La consulta.
        leg: El tramo que llega a ella, si hay.
        tac: El TAC de su IMEI, si trae uno válido (para ligar la ficha).
    """

    tag: str
    order: int
    point: TrackPoint
    leg: Leg | None
    tac: str | None


@dataclass(frozen=True, slots=True)
class NumberView:
    """Un número del reporte con su letra, su color y sus consultas.

    Attributes:
        letter: «A», «B»… (vacía con un solo número).
        color: Su color en el mapa y en las tablas.
        number: Los datos del número.
        stops: Sus consultas, en orden.
    """

    letter: str
    color: str
    number: ReportNumber
    stops: tuple[StopView, ...]

    @property
    def located(self) -> tuple[StopView, ...]:
        """Las consultas con coordenadas (las que se dibujan)."""
        return tuple(stop for stop in self.stops if stop.point.located)


def _tac(point: TrackPoint) -> str | None:
    if point.imei is None:
        return None
    try:
        return tac_of(point.imei)
    except InvalidImeiError:
        return None


def number_views(data: ReportData) -> tuple[NumberView, ...]:
    """La letra, el color y las etiquetas de cada número.

    Args:
        data: El reporte.

    Returns:
        Un ``NumberView`` por número, en el orden del reporte.

    """
    single = len(data.numbers) == 1
    views: list[NumberView] = []
    for index, number in enumerate(data.numbers):
        letter = "" if single else _LETTERS[index % len(_LETTERS)]
        stops = tuple(
            StopView(f"{letter}{order}", order, point, leg, _tac(point))
            for order, (point, leg) in enumerate(
                zip(number.points, number.legs, strict=True), start=1
            )
        )
        views.append(NumberView(letter, PALETTE[index % len(PALETTE)], number, stops))
    return tuple(views)


def device_numbers(views: tuple[NumberView, ...], tac: str) -> tuple[NumberView, ...]:
    """Los números del reporte que usaron el equipo de ese TAC, en el orden del reporte.

    Benji, 03/12/2026: cada ficha de equipo dice a qué número(s) pertenece;
    si varios números lo usaron, salen todos.

    Args:
        views: Los números del reporte (``number_views``).
        tac: El TAC de la ficha.

    Returns:
        Los números con al menos una consulta de ese TAC.
    """
    return tuple(view for view in views if any(stop.tac == tac for stop in view.stops))


def device_title(device: ReportDevice) -> str:
    """El nombre del equipo para la ficha («Samsung Galaxy S25 Ultra»)."""
    profile = device.profile
    if profile.name:
        return profile.name
    if profile.brand:
        return profile.brand
    return f"TAC {profile.tac}"


def subtitle(data: ReportData) -> str:
    """La línea debajo del título de la portada."""
    if data.kind is ReportKind.LOOKUP or data.case is None:
        return "Consulta individual del historial"
    state = "abierta" if data.case.status is CaseStatus.OPEN else "cerrada"
    count = len(data.numbers)
    numbers = "1 número" if count == 1 else f"{count} números"
    scope = "todo el historial de cada número" if data.include_all else "solo lo del caso"
    return f"Carpeta {state} · {numbers} · {scope}"
