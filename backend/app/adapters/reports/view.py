"""Lo que muestran el PDF y el HTML, calculado de ``ReportData`` (ADR-0005).

Cada número del reporte recibe una **letra** (A, B, C…) y un **color**, y
cada consulta una **etiqueta** («A3»: la tercera consulta del número A). Así
el mapa, la tabla y la línea de tiempo hablan de lo mismo, en el PDF y en el
HTML.

Los colores son los mismos de los números en el trayecto de «Casos»
(``LANE_COLORS`` de ``frontend/src/ui/trajectoryLanes.ts``, por su orden de
alta en la carpeta: ``lane_color``), o el que el analista le eligió a un
número en la pantalla (``ReportNumber.color``): el mismo número se ve del
mismo color en la pantalla, en el PDF y en el HTML.

No hace: no lee nada ni dibuja (``render.py``, ``track_map.py``,
``interactive.py``).
"""

import string
from dataclasses import dataclass

from app.adapters.reports.labels import meters_text, period_phrase
from app.application.ports.reports import ReportData, ReportDevice, ReportNumber
from app.domain.cases import CaseStatus, TrackPoint
from app.domain.devices import InvalidImeiError, tac_of
from app.domain.reports import Leg, ReportKind

# Copia de LANE_COLORS (frontend/src/ui/trajectoryLanes.ts), en el mismo
# orden: el del primer número que entra a la carpeta, el del segundo… Desde
# el 04/12/2026 son mate (el jefe de Benji: «que no sean tan IA o tan
# brillosos… un poquito más mate»): azul acero, rosa viejo, verde olivo,
# lavanda, terracota, ocre, azul pizarra, verde salvia y naranja tostado. Si
# cambian allá, se cambian aquí. Con más números se repiten.
PALETTE = (
    "#4a90b8",
    "#b0607e",
    "#8f9e45",
    "#8170b8",
    "#c06a52",
    "#c4a443",
    "#5a74b0",
    "#4f9a7c",
    "#c57f3e",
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


def lane_color(index: int, count: int) -> str:
    """El color de fábrica del número en el lugar ``index`` de la carpeta.

    Es la misma regla que ``laneColor`` de la pantalla: el color sale del
    **orden de alta**, no del lugar en la lista. La lista (y el reporte) va
    del más reciente al más viejo (``ORDER BY added_at DESC, id DESC``), así
    que el de abajo es el primero que entró y lleva ``PALETTE[0]``. Al
    agregar un número, el nuevo toma el color siguiente y los demás se
    quedan con el suyo (revisión del 05/12/2026: antes todos cambiaban de
    color); al quitar uno, los que entraron después bajan un color. Con más
    números que colores, se repiten.

    Args:
        index: Su lugar en la lista (0, el de arriba).
        count: Cuántos números lleva el reporte.

    Returns:
        Su color, ``#rrggbb``.

    Example:
        >>> lane_color(1, 2) == PALETTE[0]
        True
    """
    return PALETTE[(count - 1 - index) % len(PALETTE)]


def number_views(data: ReportData) -> tuple[NumberView, ...]:
    """La letra, el color y las etiquetas de cada número.

    La letra sale de su lugar en la lista (la «A» es el de arriba, el más
    reciente); el color, del que se le eligió en la pantalla o, sin él, del
    de fábrica por su orden de alta (``lane_color``).

    Args:
        data: El reporte.

    Returns:
        Un ``NumberView`` por número, en el orden del reporte.

    """
    count = len(data.numbers)
    single = count == 1
    views: list[NumberView] = []
    for index, number in enumerate(data.numbers):
        letter = "" if single else _LETTERS[index % len(_LETTERS)]
        stops = tuple(
            StopView(f"{letter}{order}", order, point, leg, _tac(point))
            for order, (point, leg) in enumerate(
                zip(number.points, number.legs, strict=True), start=1
            )
        )
        color = number.color or lane_color(index, count)
        views.append(NumberView(letter, color, number, stops))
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
    """La línea debajo del título de la portada.

    En una carpeta dice su estado, cuántos números lleva, el periodo de las
    consultas y el radio de las «Coincidencias» con que se armó (Benji,
    04/12/2026).

    Example:
        «Carpeta abierta · 2 números · Periodo: del 01/12/2026 al
        04/12/2026 · Radio de coincidencia: 500 m»
    """
    if data.kind is ReportKind.LOOKUP or data.case is None:
        return "Consulta individual del historial"
    state = "abierta" if data.case.status is CaseStatus.OPEN else "cerrada"
    count = len(data.numbers)
    numbers = "1 número" if count == 1 else f"{count} números"
    return (
        f"Carpeta {state} · {numbers} · Periodo: {period_phrase(data.period)} · "
        f"Radio de coincidencia: {meters_text(data.coincidence_m)}"
    )
