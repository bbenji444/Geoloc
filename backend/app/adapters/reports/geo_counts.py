"""¿Dónde se registraron más geos? El peso del mapa de calor (ADR-0005, punto 9).

Benji, 04/12/2026: «no se va a tratar de tiempo, sino de geolocalizaciones.
Quiero que los puntos calientes sean donde más geolocalizaciones se han
registrado de ese número… Ya no va a ser de menos tiempo a más tiempo, sino de
menos geos a más geos». Antes (desde el 02/12/2026) cada consulta pesaba el
tiempo hasta la siguiente; ahora:

- cada consulta **con coordenadas** es **una geo** (la que no trae
  coordenadas no suma a ningún lugar: no se sabe dónde estaba);
- las geos del mismo número en el mismo **sitio** (la misma antena o sus
  sectores, que comparten coordenadas) se juntan en un ``Place``, con cuántas
  son y la primera y la última: ese es el renglón de «¿Dónde se registraron
  más geos?» en el PDF y en el HTML;
- el calor de un sitio es **sus geos entre las del sitio con más geos del
  reporte** (``heat_weight``): el más caliente vale 1 y los demás se comparan
  con él. La leyenda lleva las cifras («1 geo» … «12 geos», ``heat_legend``).

Lo usan ``track_map.heat_svg`` (la figura del PDF), ``render.py`` (la tabla)
e ``interactive.py`` (los sitios y la fórmula del calor en el JSON del HTML).
No hace: no dibuja ni decide qué consultas van en el reporte (``view.py``).
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from app.adapters.reports.view import NumberView, StopView

# Coordenadas redondeadas a 4 decimales (~11 m): los sectores de una misma
# torre comparten coordenadas o difieren en metros; dos torres distintas
# están a cientos de metros.
SITE_DECIMALS = 4
# Cuántos lugares lleva la tabla «¿Dónde se registraron más geos?» (entre 3 y
# 5 se lee de un vistazo; más ya es la tabla de consultas).
TOP_PLACES = 5

# ---------------------------------------------------------------- El calor
#
# La fórmula del mapa de calor, la misma en el PDF, en el HTML y en «Casos»
# del localizador (ADR-0005 trae estos números para copiarlos tal cual).

# La rampa: (peso, color, opacidad), de casi transparente a cálido. Colores
# mate (Benji, 04/12/2026, por su jefe: «que no sean tan IA o tan
# brillosos… un poquito más mate»): azul acero, azul grisáceo, verde olivo,
# ocre y rojo óxido. La misma rampa usa la pantalla de «Casos».
HEAT_RAMP: tuple[tuple[float, str, float], ...] = (
    (0.0, "#2f5d78", 0.0),
    (0.15, "#2f5d78", 0.35),
    (0.35, "#4f8aa6", 0.50),
    (0.55, "#8f9e45", 0.65),
    (0.75, "#c4a443", 0.80),
    (1.0, "#a8473a", 0.90),
)
# El núcleo gaussiano de la capa heatmap de MapLibre vale en su centro
# ``peso × intensidad × 1/√(2π)`` (su shader: GAUSS_COEF = 0.3989…). Con
# intensidad √(2π) la densidad en el centro de un sitio solo es su peso, y el
# color de la rampa es el de sus geos.
HEAT_UNIT_INTENSITY = math.sqrt(2 * math.pi)
# (zoom, factor de HEAT_UNIT_INTENSITY): de lejos los sitios de una colonia
# se enciman y se suman; bajar la intensidad evita que todo salga rojo.
HEAT_INTENSITY_BY_ZOOM: tuple[tuple[float, float], ...] = ((9, 0.5), (11, 0.75), (13, 1.0))
# (zoom, radio en px): la mancha crece con el zoom y sale de abajo del número
# del lugar (~28 px) sin cubrir la ciudad entera de lejos.
HEAT_RADIUS_BY_ZOOM: tuple[tuple[float, float], ...] = (
    (9, 18),
    (11, 34),
    (13, 64),
    (15, 120),
    (18, 300),
)
# Los extremos de la leyenda (la barra va de menos a más).
HEAT_LEGEND_LOW = "Menos geos"
HEAT_LEGEND_HIGH = "Más geos"


def geos_text(count: int) -> str:
    """Cuántas geos, en singular o plural.

    Example:
        >>> geos_text(1)
        '1 geo'
        >>> geos_text(12)
        '12 geos'
    """
    return f"{count} geo" if count == 1 else f"{count} geos"


def heat_weight(geos: int, max_geos: int) -> float:
    """El peso de un sitio en el mapa de calor: sus geos contra las del más caliente.

    Args:
        geos: Las geos del sitio (``Place.geos``).
        max_geos: Las del sitio con más geos del reporte (``max_geos``).

    Returns:
        ``geos / max_geos`` recortado a [0, 1]; 0 si no hay geos.

    Example:
        >>> heat_weight(3, 12)
        0.25
        >>> heat_weight(12, 12)
        1.0
    """
    if max_geos <= 0:
        return 0.0
    return min(max(geos / max_geos, 0.0), 1.0)


def heat_legend(max_geos: int) -> tuple[tuple[float, str], ...]:
    """Las marcas de la leyenda del calor (peso, texto), en geos.

    Van «1 geo», la mitad (si cae entre las dos) y el máximo del reporte, cada
    una en el peso que le toca (``heat_weight``).

    Args:
        max_geos: Las geos del sitio más caliente del reporte.

    Returns:
        Las marcas de menos a más; vacío sin geos.

    Example:
        >>> heat_legend(12)
        ((0.08333333333333333, '1 geo'), (0.5, '6 geos'), (1.0, '12 geos'))
    """
    if max_geos <= 0:
        return ()
    counts = sorted({1, math.ceil(max_geos / 2), max_geos})
    return tuple((heat_weight(count, max_geos), geos_text(count)) for count in counts)


@dataclass(frozen=True, slots=True)
class Place:
    """Un sitio donde se registraron geos de un número.

    Attributes:
        key: Identificador estable del sitio dentro del reporte («0:19.3467,-99.1617»).
        number_index: El número (su lugar en el reporte).
        letter: Su letra («A»; vacía con un solo número).
        color: Su color.
        lat: Latitud de la antena.
        lng: Longitud de la antena.
        geos: Cuántas consultas con coordenadas cayeron ahí.
        first_at: La primera de ellas (UTC).
        last_at: La última (UTC).
        tags: Las etiquetas de esas consultas («A1», «A4»), en orden.
        antenna: «LAC · CI» de la primera consulta que lo trae, si hay.
        radius_m: El radio de cobertura más grande que reportó la compañía.
    """

    key: str
    number_index: int
    letter: str
    color: str
    lat: float
    lng: float
    geos: int
    first_at: datetime
    last_at: datetime
    tags: tuple[str, ...]
    antenna: str | None
    radius_m: float | None


def site_key(number_index: int, lat: float, lng: float) -> str:
    """El sitio de una consulta: el número y sus coordenadas redondeadas.

    Example:
        >>> site_key(0, 19.34671, -99.16172)
        '0:19.3467,-99.1617'
    """
    return f"{number_index}:{lat:.{SITE_DECIMALS}f},{lng:.{SITE_DECIMALS}f}"


def _antenna(stop: StopView) -> str | None:
    point = stop.point
    if not point.cell_id and not point.lac:
        return None
    return f"{point.lac or '—'} · {point.cell_id or '—'}"


def places(views: Sequence[NumberView]) -> tuple[Place, ...]:
    """Los sitios de todos los números, del que tiene más geos al que tiene menos.

    Args:
        views: Los números del reporte (``number_views``).

    Returns:
        Un ``Place`` por número y sitio. A igual número de geos, primero el
        número de arriba y luego el sitio que se registró antes.
    """
    found: dict[str, Place] = {}
    for number_index, view in enumerate(views):
        for stop in view.located:
            lat, lng = stop.point.lat, stop.point.lng
            if lat is None or lng is None:
                continue  # pragma: no cover — ``located`` ya las trae con coordenadas
            key = site_key(number_index, lat, lng)
            radius = stop.point.radius_m
            at = stop.point.at
            seen = found.get(key)
            if seen is None:
                found[key] = Place(
                    key=key,
                    number_index=number_index,
                    letter=view.letter,
                    color=view.color,
                    lat=lat,
                    lng=lng,
                    geos=1,
                    first_at=at,
                    last_at=at,
                    tags=(stop.tag,),
                    antenna=_antenna(stop),
                    radius_m=radius,
                )
                continue
            biggest = max((r for r in (seen.radius_m, radius) if r is not None), default=None)
            found[key] = Place(
                key=key,
                number_index=number_index,
                letter=seen.letter,
                color=seen.color,
                lat=seen.lat,
                lng=seen.lng,
                geos=seen.geos + 1,
                first_at=min(seen.first_at, at),
                last_at=max(seen.last_at, at),
                tags=(*seen.tags, stop.tag),
                antenna=seen.antenna or _antenna(stop),
                radius_m=biggest,
            )
    # sorted es estable: a igual número de geos queda el orden en que se
    # encontraron.
    return tuple(sorted(found.values(), key=lambda place: -place.geos))


def max_geos(ranked: Sequence[Place]) -> int:
    """Las geos del sitio más caliente (el peso 1 del calor); 0 sin sitios."""
    return max((place.geos for place in ranked), default=0)


def top_places(views: Sequence[NumberView], limit: int = TOP_PLACES) -> tuple[Place, ...]:
    """Los ``limit`` sitios con más geos (la tabla del PDF).

    Args:
        views: Los números del reporte.
        limit: Cuántos.

    Returns:
        Los primeros ``limit`` de ``places``.
    """
    return places(views)[:limit]
