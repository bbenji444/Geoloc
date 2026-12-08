"""Los mapas fijos del PDF, en SVG y sin servidor (ADR-0005).

El monitor dibuja su mapa con PostGIS (``static_map.py``); este módulo no
tiene PostGIS ni puede pedir teselas desde WeasyPrint. Desde el rediseño del
02/12/2026 (Benji: «quiero algo así», con un reporte de ejemplo de fondo
blanco y mapas con calles) los mapas son **claros**, como los de un
navegador:

- abajo, las calles del mapa base propio dibujadas en SVG
  (``street_svg.py``: agua, parques, calles y sus nombres, con los colores
  claros del globo) con un velo blanco tenue para que no compitan con los
  datos; sin mapa base (o fuera de México), un fondo gris claro con una
  cuadrícula en metros;
- la escala («500 m») abajo a la izquierda y el norte arriba a la derecha,
  en el azul marino de la barra del reporte;
- el radio de cobertura de cada antena, la ruta de cada número en su color
  (con un borde oscuro para que hasta el gris claro se vea sobre las calles)
  y una flecha a la mitad de cada tramo;
- cada consulta con su etiqueta («A3»); si varias caen en la misma antena,
  una sola marca («A3 +2»);
- todas las letras en Orbitron, como el resto del PDF (``map_text.py``,
  desde el 03/12/2026): 400 en escala, crédito y leyenda; 700 en las marcas,
  los lugares del calor y la «N».

Hay cuatro mapas:

- ``track_svg``: el trayecto de todos los números (el resumen del caso);
- ``heat_svg``: «¿Dónde se registraron más geos?», una mancha por sitio
  (``geo_counts.py``) que se calienta hacia el centro con ``HEAT_RAMP`` (la
  misma del HTML), más grande y más caliente mientras más geos se
  registraron ahí;
- ``location_svg``: la última ubicación de un número: una antena con un
  radio fijo de 1 km en rojo (Benji, 08/12/2026), con resplandor, relleno
  que se aviva hacia el centro y su rótulo;
- ``route_svg``: el trayecto del número (sus otras ubicaciones y su ruta),
  con la última marcada con la antena y su kilómetro.

La proyección es equirectangular local (metros alrededor del centro): en las
distancias de un caso (calles, una ciudad, un estado) la deformación no se
nota. Todo el texto que entra al SVG son etiquetas y cifras armadas aquí.

No hace: no decide qué puntos van (``view.py``, ``sheet.py``) ni lee las
calles (``street_svg.py`` con ``basemap.py``).
"""

import itertools
import math
from collections.abc import Sequence
from dataclasses import dataclass

from app.adapters.reports.basemap import BASEMAP_CREDIT, Basemap
from app.adapters.reports.geo_counts import (
    HEAT_LEGEND_HIGH,
    HEAT_LEGEND_LOW,
    HEAT_RAMP,
    SITE_DECIMALS,
    TOP_PLACES,
    Place,
    heat_legend,
    heat_weight,
    max_geos,
)
from app.adapters.reports.labels import distance_text
from app.adapters.reports.map_text import MAP_FONT_FAMILY, Weight, text_width
from app.adapters.reports.street_svg import Box, Canvas, street_ground, street_svg
from app.adapters.reports.view import NumberView, StopView


@dataclass(frozen=True, slots=True)
class Frame:
    """El lienzo de un mapa, en unidades del SVG.

    Todos miden lo mismo por unidad en la hoja (~0.58 pt): así un texto de
    13 unidades se lee igual en cualquier mapa del reporte.

    Attributes:
        width: Ancho.
        height: Alto.
        padding: Margen para que etiquetas y radios de la orilla no se corten.
    """

    width: float
    height: float
    padding: float


# El trayecto y el calor a todo lo ancho de la hoja carta (~584 pt).
WIDE_FRAME = Frame(1000, 560, 56)
# La última ubicación, en la columna derecha de la hoja de cada número
# (~394 pt de ancho y ~313 pt de alto, como el mapa grande del ejemplo).
# Con el de abajo y la ficha del equipo, la hoja cabe en una página carta.
LOCATION_FRAME = Frame(680, 540, 40)
# Las otras ubicaciones, debajo (~394 × 191 pt).
ROUTE_FRAME = Frame(680, 330, 40)
# Lienzo de referencia de ``track_svg`` (lo usan las pruebas).
SVG_WIDTH = WIDE_FRAME.width
SVG_HEIGHT = WIDE_FRAME.height

# Metros por grado de latitud (promedio; suficiente para una escala visual).
METERS_PER_DEGREE = 111_320.0
# Un caso con un solo punto o con puntos encimados se ve con este ancho
# mínimo: el barrio alrededor de la antena.
MIN_SPAN_M = 1200.0
# La última ubicación: la antena con un radio fijo de 1 km (Benji,
# 08/12/2026: «una antenita y pongas un radio de 1 kilómetro en los mapas»;
# antes era el radio que daba la compañía). El radio ocupa ~70 % del lado
# corto, con la colonia alrededor.
AREA_RADIUS_M = 1000.0
AREA_RADIUS_LABEL = "Radio 1 km"
LOCATION_RADIUS_MARGIN = 1.4
# Escalas «redondas» de la cuadrícula y de la barra, en metros.
NICE_STEPS_M = (
    50,
    100,
    200,
    250,
    500,
    1_000,
    2_000,
    2_500,
    5_000,
    10_000,
    20_000,
    25_000,
    50_000,
    100_000,
    200_000,
    250_000,
    500_000,
    1_000_000,
)
# Cuántas líneas de cuadrícula se buscan a lo ancho (entre 4 y 10 se lee bien).
TARGET_GRID_LINES = 7
# Un radio de cobertura más grande que esto veces el tamaño del trayecto no
# se usa para encuadrar: una antena rural de 20 km encogería todo el caso.
MAX_RADIUS_FOR_FIT = 1.5

# Colores: el azul marino de la barra del reporte (#18283e) para la escala,
# el norte, los bordes y los textos; el gris de los rótulos; y el fondo gris
# claro del plano sin calles. Sin dorado (Benji, 02/12/2026).
INK = "#18283e"
MUTED = "#5b6472"
PAPER = "#eef1f5"
GRID = "#d9dfe7"
# Velo blanco sobre las calles: sin él, los verdes de los parques y el azul
# del agua compiten con la ruta (Benji: «no tan colorido»). Los nombres van
# encima del velo para que se lean.
STREETS_VEIL_OPACITY = 0.3
# El rojo del radio y del marcador de la última ubicación, y su
# borde un poco más oscuro.
LOCATED_RED = "#e5533d"
LOCATED_RED_DARK = "#b23a2a"
# El área de 1 km, sin animación (es papel) pero con profundidad: anillos
# rellenos que se apilan hacia el centro (WeasyPrint no pinta
# radialGradient), dos ondas punteadas, la orilla sólida y un resplandor
# afuera hecho de trazos anchos y tenues.
AREA_FILL_STEPS = (1.0, 0.75, 0.5, 0.25)
AREA_FILL_OPACITY = 0.07
AREA_WAVES = (0.5, 0.78)
AREA_EDGE_WIDTH = 2.2
AREA_GLOW = ((14, 0.05), (8, 0.08), (4, 0.12))
AREA_LABEL_FONT = 11
AREA_LABEL_GAP = 6
# El crédito de las calles: lo pide la licencia de OpenStreetMap (ODbL), y el
# mapa base es de Protomaps (el mismo del globo).
STREETS_CREDIT = BASEMAP_CREDIT

# Tamaños en unidades del lienzo (~0.58 pt cada una).
LABEL_FONT = 10
SCALE_FONT = 13
CREDIT_FONT = 10
ROUTE_WIDTH = 2.6
ROUTE_CASING_WIDTH = 5.2
ROUTE_CASING_OPACITY = 0.45
MARKER_HEIGHT = 16
MARKER_STROKE = 1.4
# Las marcas «A1» son rectángulos con esquinas mínimas, como en el resto
# del PDF (Benji, 03/12/2026: sin píldoras).
MARKER_CORNER = 2
# Ancho de la marca: lo que mide su etiqueta en Orbitron 700
# (``map_text.text_width``, letra por letra) más este margen, la mitad de
# cada lado. Orbitron es más ancha que Roboto (la letra de antes): «A10»
# mide 20.6 unidades contra 18 y ya no se puede estimar por carácter.
MARKER_PADDING = 8
ARROW_SIZE = 6
# El marcador de la última ubicación: una torre de antena (Benji,
# 08/12/2026, en lugar de la gota) con la base en el punto, el foco rojo
# arriba y dos ondas a cada lado. Medidas del tamaño 1 (el mapa grande); en
# el del trayecto va más chica (ROUTE_ANTENNA_SIZE).
ANTENNA_HEIGHT = 38
ANTENNA_HALF_BASE = 10
ANTENNA_BRACES = (0.3, 0.6)
ANTENNA_LAMP = 4.4
ANTENNA_WAVES = ((8.5, 1.0), (14.0, 0.6))
ANTENNA_WAVE_ANGLE = 40
ANTENNA_STROKE = 2.4
ANTENNA_HALO = 6
ROUTE_ANTENNA_SIZE = 0.65
# La barra de escala, el norte y el crédito, separados de la orilla.
SCALE_MARGIN = 22
SCALE_TICK = 6
NORTH_MARGIN = 30
NORTH_SIZE = 12
CREDIT_MARGIN = 8
# El halo blanco de los rótulos sobre las calles: grueso y casi opaco para
# que la letra se lea encima de cualquier calle.
HALO_WIDTH = 3
HALO_OPACITY = 0.85
# Lo que baja una letra de Orbitron de su línea base (sus colas, en letras;
# Orbitron casi no tiene): la orilla de abajo de la caja que se deja libre
# de nombres de calles bajo la escala y el crédito.
TEXT_DESCENT_EM = 0.25

# El mapa de calor: la rampa y el peso son los de ``geo_counts.py`` (los
# mismos del HTML y de «Casos»). El radio de una mancha en el lienzo va del
# sitio de peso casi 0 al de peso 1 (el sitio con más geos del reporte).
# Crece con la raíz del peso (el área es la que crece en proporción).
HEAT_MIN_RADIUS = 26
HEAT_MAX_RADIUS = 92
# Velo blanco más fuerte bajo el calor: las calles quedan de fondo y las
# manchas (azul acero a rojo óxido, mate) se leen sobre blanco.
HEAT_VEIL_OPACITY = 0.55
# La mancha son aros concéntricos translúcidos, del borde (frío) al centro
# (del color de sus geos). WeasyPrint no pinta ``radialGradient`` (probado
# el 02/12/2026 con su versión del uv.lock: el círculo sale vacío), y los
# aros se ven igual en cualquier visor. Con 14 aros al 13 % el centro queda
# al ~85 % y el paso entre aros no se nota a la escala del PDF.
HEAT_RINGS = 14
HEAT_RING_OPACITY = 0.13
# La leyenda «Menos geos — Más geos» con sus cifras («1 geo» … las del
# sitio más caliente), abajo a la derecha, en tantos tramos.
LEGEND_WIDTH = 220
LEGEND_HEIGHT = 8
LEGEND_STEPS = 44
LEGEND_BOX_PADDING = 12
LEGEND_BOX_HEIGHT = 56
# El recuadro empieza tanto arriba de la barra (para «Menos geos») y es
# tanto más bajo que LEGEND_BOX_HEIGHT.
LEGEND_BOX_TOP = 22
LEGEND_BOX_TRIM = 8
_HEX_BASE = 16
_RGB_MAX = 255
# Con tres o más consultas en la misma antena, la marca dice la primera y
# cuántas más («A3 +2»); con dos, las dos («A3·A5»).
_MAX_JOINED_TAGS = 2


class _Projection:
    """Grados a unidades del lienzo, centrada en el trayecto."""

    def __init__(  # noqa: PLR0913 — los seis datos de la proyección; el lienzo, por nombre
        self, lat0: float, lng0: float, scale: float, cx: float, cy: float, *, frame: Frame
    ) -> None:
        self.lat0 = lat0
        self.lng0 = lng0
        self.k_lng = math.cos(math.radians(lat0)) * METERS_PER_DEGREE
        self.scale = scale
        self.cx = cx
        self.cy = cy
        self.frame = frame

    def meters(self, lat: float, lng: float) -> tuple[float, float]:
        return (lng - self.lng0) * self.k_lng, (lat - self.lat0) * METERS_PER_DEGREE

    def point(self, lat: float, lng: float) -> tuple[float, float]:
        mx, my = self.meters(lat, lng)
        return self.frame.width / 2 + (mx - self.cx) * self.scale, self.frame.height / 2 - (
            my - self.cy
        ) * self.scale

    def lat_lng(self, x: float, y: float) -> tuple[float, float]:
        mx = (x - self.frame.width / 2) / self.scale + self.cx
        my = (self.frame.height / 2 - y) / self.scale + self.cy
        return self.lat0 + my / METERS_PER_DEGREE, self.lng0 + mx / self.k_lng


def nice_step(span_m: float, lines: int = TARGET_GRID_LINES) -> int:
    """La escala redonda más cercana para ``lines`` líneas en ``span_m`` metros.

    Example:
        >>> nice_step(3500)
        500
    """
    wanted = span_m / lines
    return min(NICE_STEPS_M, key=lambda step: abs(math.log(step / wanted)))


_Coord = tuple[float, float, float | None]


def _fit(coords: Sequence[_Coord], frame: Frame) -> _Projection | None:
    if not coords:
        return None
    lat0 = sum(lat for lat, _, _ in coords) / len(coords)
    lng0 = sum(lng for _, lng, _ in coords) / len(coords)
    probe = _Projection(lat0, lng0, 1.0, 0.0, 0.0, frame=frame)
    meters = [probe.meters(lat, lng) for lat, lng, _ in coords]
    spread = max(
        max(x for x, _ in meters) - min(x for x, _ in meters),
        max(y for _, y in meters) - min(y for _, y in meters),
        MIN_SPAN_M,
    )
    reach = [min(radius or 0.0, spread * MAX_RADIUS_FOR_FIT) for _, _, radius in coords]
    min_x = min(x - r for (x, _), r in zip(meters, reach, strict=True))
    max_x = max(x + r for (x, _), r in zip(meters, reach, strict=True))
    min_y = min(y - r for (_, y), r in zip(meters, reach, strict=True))
    max_y = max(y + r for (_, y), r in zip(meters, reach, strict=True))
    width = max(max_x - min_x, MIN_SPAN_M)
    height = max(max_y - min_y, MIN_SPAN_M)
    scale = min(
        (frame.width - 2 * frame.padding) / width, (frame.height - 2 * frame.padding) / height
    )
    return _Projection(lat0, lng0, scale, (min_x + max_x) / 2, (min_y + max_y) / 2, frame=frame)


def _coords(stops: Sequence[StopView]) -> list[_Coord]:
    return [
        (stop.point.lat, stop.point.lng, stop.point.radius_m)
        for stop in stops
        if stop.point.lat is not None and stop.point.lng is not None
    ]


def _grid(projection: _Projection) -> list[str]:
    frame = projection.frame
    span_m = frame.width / projection.scale
    step = nice_step(span_m)
    left_m = projection.cx - (frame.width / 2) / projection.scale
    bottom_m = projection.cy - (frame.height / 2) / projection.scale
    parts: list[str] = []
    x_m = math.floor(left_m / step) * step
    while x_m <= left_m + span_m:
        x = frame.width / 2 + (x_m - projection.cx) * projection.scale
        parts.append(
            f'<line x1="{x:.1f}" y1="0" x2="{x:.1f}" y2="{frame.height}" stroke="{GRID}" '
            'stroke-width="1"/>'
        )
        x_m += step
    span_y = frame.height / projection.scale
    y_m = math.floor(bottom_m / step) * step
    while y_m <= bottom_m + span_y:
        y = frame.height / 2 - (y_m - projection.cy) * projection.scale
        parts.append(
            f'<line x1="0" y1="{y:.1f}" x2="{frame.width}" y2="{y:.1f}" stroke="{GRID}" '
            'stroke-width="1"/>'
        )
        y_m += step
    return parts


def _halo_text(  # noqa: PLR0913 — posición y texto; el estilo del rótulo, por nombre
    x: float, y: float, text: str, *, size: float, fill: str, anchor: str = "middle"
) -> str:
    """Un rótulo con un halo blanco que lo separa de las calles (escala y crédito).

    Va en Orbitron 400, como los nombres de las calles. Son dos ``<text>``
    (primero el halo, encima la letra): WeasyPrint no entiende
    ``paint-order`` y con un solo texto el borde tapaba la letra.
    """
    common = (
        f'x="{x:.1f}" y="{y:.1f}" text-anchor="{anchor}" font-size="{size}" '
        f'font-weight="{Weight.REGULAR:d}"'
    )
    return (
        f'<text {common} fill="#ffffff" stroke="#ffffff" stroke-width="{HALO_WIDTH}" '
        f'stroke-opacity="{HALO_OPACITY}" fill-opacity="{HALO_OPACITY}">{text}</text>'
        f'<text {common} fill="{fill}">{text}</text>'
    )


def _text_box(x: float, baseline: float, text: str, size: float, anchor: str) -> Box:
    """La caja de un rótulo de una línea, con su halo, para dejarla libre de nombres."""
    width = text_width(text, size)
    left = {"start": x, "middle": x - width / 2, "end": x - width}[anchor]
    return Box(
        left - HALO_WIDTH,
        baseline - size - HALO_WIDTH,
        left + width + HALO_WIDTH,
        baseline + size * TEXT_DESCENT_EM + HALO_WIDTH,
    )


def _scale_bar(projection: _Projection) -> tuple[str, Box]:
    """La barra de escala abajo a la izquierda y la caja que ocupa (barra y «500 m»)."""
    # Un tramo redondo de ~1/7 del ancho, abajo a la izquierda.
    frame = projection.frame
    step = nice_step(frame.width / projection.scale)
    bar = step * projection.scale
    x0 = SCALE_MARGIN
    base_y = frame.height - SCALE_MARGIN
    label_x, label_y, label = x0 + bar / 2, base_y - SCALE_TICK - 4, distance_text(step)
    shape = f"M{x0} {base_y - SCALE_TICK} V{base_y} H{x0 + bar:.1f} V{base_y - SCALE_TICK}"
    text = _text_box(label_x, label_y, label, SCALE_FONT, "middle")
    box = Box(
        min(x0 - HALO_WIDTH, text.left),
        text.top,
        max(x0 + bar + HALO_WIDTH, text.right),
        base_y + HALO_WIDTH,
    )
    return (
        f'<path d="{shape}" fill="none" stroke="#ffffff" stroke-width="{HALO_WIDTH + 1}" '
        f'stroke-opacity="{HALO_OPACITY}"/>'
        f'<path d="{shape}" fill="none" stroke="{INK}" stroke-width="1.6"/>'
        + _halo_text(label_x, label_y, label, size=SCALE_FONT, fill=INK)
    ), box


def _north(frame: Frame) -> tuple[str, Box]:
    """La rosa del norte arriba a la derecha y la caja que ocupa (círculo y «N»)."""
    x, y = frame.width - NORTH_MARGIN, NORTH_MARGIN
    size = NORTH_SIZE
    radius = size + 4
    letter_y = y + size + 16
    box = Box(x - radius, y - radius, x + radius, letter_y + LABEL_FONT * TEXT_DESCENT_EM)
    return (
        f'<g><circle cx="{x}" cy="{y}" r="{radius}" fill="#ffffff" fill-opacity="0.85" '
        f'stroke="{INK}" stroke-opacity="0.35"/>'
        f'<path d="M{x} {y - size} L{x + size * 0.45:.1f} {y + size * 0.35:.1f} L{x} {y} '
        f'L{x - size * 0.45:.1f} {y + size * 0.35:.1f} Z" fill="{INK}"/>'
        f'<text x="{x}" y="{letter_y}" text-anchor="middle" font-size="{LABEL_FONT}" '
        f'font-weight="{Weight.BOLD:d}" fill="{INK}">N</text></g>'
    ), box


def _arrow(x1: float, y1: float, x2: float, y2: float) -> str:
    length = math.hypot(x2 - x1, y2 - y1)
    if length < ARROW_SIZE * 5:
        # Tramo muy corto: la flecha taparía las marcas.
        return ""
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    angle = math.degrees(math.atan2(y2 - y1, x2 - x1))
    size = ARROW_SIZE
    return (
        f'<path d="M{size} 0 L{-size} {-size * 0.7:.1f} L{-size * 0.4:.1f} 0 '
        f'L{-size} {size * 0.7:.1f} Z" fill="{INK}" '
        f'transform="translate({mx:.1f} {my:.1f}) rotate({angle:.1f})"/>'
    )


def _canvas(projection: _Projection, keep_clear: tuple[Box, ...]) -> Canvas:
    frame = projection.frame
    north, west = projection.lat_lng(0, 0)
    south, east = projection.lat_lng(frame.width, frame.height)
    return Canvas(frame.width, frame.height, projection.point, north, south, west, east, keep_clear)


@dataclass(frozen=True, slots=True)
class _Base:
    """Lo que comparten todos los mapas."""

    # Fondo, calles (o cuadrícula), velo y nombres de calles (abajo de todo).
    under: list[str]
    # Escala, norte y crédito de las calles (arriba de todo).
    over: list[str]


def _base(
    projection: _Projection,
    basemap: Basemap | None,
    veil: float,
    keep_clear: tuple[Box, ...] = (),
) -> _Base:
    """El fondo y lo de encima que comparten los mapas.

    Args:
        projection: La proyección del mapa.
        basemap: El mapa base para las calles; sin él, el plano gris.
        veil: La opacidad del velo blanco sobre las calles.
        keep_clear: Más cajas que el mapa pinta encima (la leyenda del
            calor), donde no se escriben nombres de calles ni colonias.

    Returns:
        Lo de abajo (fondo, calles y nombres) y lo de arriba (escala, norte
        y crédito).
    """
    frame = projection.frame
    under = [f'<rect width="{frame.width}" height="{frame.height}" fill="{PAPER}"/>']
    scale, scale_box = _scale_bar(projection)
    north, north_box = _north(frame)
    over = [scale, north]
    credit_x, credit_y = frame.width - CREDIT_MARGIN, frame.height - CREDIT_MARGIN
    credit_box = _text_box(credit_x, credit_y, STREETS_CREDIT, CREDIT_FONT, "end")
    canvas = _canvas(projection, (scale_box, north_box, credit_box, *keep_clear))
    streets = street_svg(canvas, basemap) if basemap else None
    if streets and streets.shapes:
        # El suelo del mapa claro del globo, en lugar del gris del plano.
        under[0] = f'<rect width="{frame.width}" height="{frame.height}" fill="{street_ground()}"/>'
        under.extend(streets.shapes)
        under.append(
            f'<rect width="{frame.width}" height="{frame.height}" fill="#ffffff" '
            f'fill-opacity="{veil}"/>'
        )
        under.extend(streets.labels)
        over.append(
            _halo_text(
                credit_x,
                credit_y,
                STREETS_CREDIT,
                size=CREDIT_FONT,
                fill=MUTED,
                anchor="end",
            )
        )
    else:
        under.extend(_grid(projection))
    return _Base(under=under, over=over)


def _svg(body: Sequence[str], frame: Frame, css_class: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {frame.width} {frame.height}" '
        f'width="{frame.width}" height="{frame.height}" class="{css_class}" '
        f'font-family="{MAP_FONT_FAMILY}">'
        f"{''.join(body)}</svg>"
    )


def _tag_label(tags: Sequence[str]) -> str:
    if len(tags) <= _MAX_JOINED_TAGS:
        return "·".join(tags)
    return f"{tags[0]} +{len(tags) - 1}"


def _marker(x: float, y: float, label: str, fill: str) -> str:
    """Una marca con la etiqueta de la consulta, del color de su número y borde oscuro."""
    width = max(MARKER_HEIGHT, MARKER_PADDING + text_width(label, LABEL_FONT, Weight.BOLD))
    half_w, half_h = width / 2, MARKER_HEIGHT / 2
    return (
        f'<g><rect x="{x - half_w:.1f}" y="{y - half_h:.1f}" width="{width:.1f}" '
        f'height="{MARKER_HEIGHT}" rx="{MARKER_CORNER}" fill="{fill}" stroke="{INK}" '
        f'stroke-width="{MARKER_STROKE}"/>'
        f'<text x="{x:.1f}" y="{y + 3.5:.1f}" text-anchor="middle" font-size="{LABEL_FONT}" '
        f'font-weight="{Weight.BOLD:d}" fill="{INK}">{label}</text></g>'
    )


def _tower(x: float, y: float, height: float, half: float) -> str:
    """Las patas y los travesaños en equis de la torre, como un solo trazo."""
    lines = [f"M{x - half:.1f} {y:.1f} L{x:.1f} {y - height:.1f} L{x + half:.1f} {y:.1f}"]
    low_left, low_right = (x - half, y), (x + half, y)
    for share in ANTENNA_BRACES:
        level, reach = y - height * share, half * (1 - share)
        left, right = (x - reach, level), (x + reach, level)
        lines.extend(
            (
                f"M{low_left[0]:.1f} {low_left[1]:.1f} L{right[0]:.1f} {right[1]:.1f}",
                f"M{low_right[0]:.1f} {low_right[1]:.1f} L{left[0]:.1f} {left[1]:.1f}",
                f"M{left[0]:.1f} {left[1]:.1f} L{right[0]:.1f} {right[1]:.1f}",
            )
        )
        low_left, low_right = left, right
    return " ".join(lines)


def _waves(x: float, top: float, size: float) -> list[tuple[str, float]]:
    """Los arcos de señal a cada lado del foco, con su opacidad."""
    angle = math.radians(ANTENNA_WAVE_ANGLE)
    waves = []
    for radius, opacity in ANTENNA_WAVES:
        r = radius * size
        dx, dy = r * math.cos(angle), r * math.sin(angle)
        right = f"M{x + dx:.1f} {top - dy:.1f} A{r:.1f} {r:.1f} 0 0 1 {x + dx:.1f} {top + dy:.1f}"
        left = f"M{x - dx:.1f} {top - dy:.1f} A{r:.1f} {r:.1f} 0 0 0 {x - dx:.1f} {top + dy:.1f}"
        waves.append((f"{right} {left}", opacity))
    return waves


def _antenna(x: float, y: float, size: float = 1.0) -> str:
    """La antena con la base en (x, y): torre azul marino, foco rojo y ondas de señal.

    Primero va todo en blanco y más grueso (el halo que la separa de las
    calles) y encima los colores. Sin degradados ni filtros, que WeasyPrint
    no pinta.
    """
    height, half = ANTENNA_HEIGHT * size, ANTENNA_HALF_BASE * size
    top = y - height
    tower = _tower(x, y, height, half)
    waves = _waves(x, top, size)
    stroke, lamp = ANTENNA_STROKE * size, ANTENNA_LAMP * size
    shadow = (
        f'<ellipse cx="{x:.1f}" cy="{y:.1f}" rx="{half + 2 * size:.1f}" ry="{2.6 * size:.1f}" '
        f'fill="{INK}" fill-opacity="0.28"/>'
    )
    halos = "".join(
        f'<path d="{path}" fill="none" stroke="#ffffff" stroke-opacity="0.9" '
        f'stroke-width="{ANTENNA_HALO * size:.1f}" stroke-linecap="round" '
        'stroke-linejoin="round"/>'
        for path in (tower, *(wave for wave, _ in waves))
    )
    ink = (
        f'<path d="{tower}" fill="none" stroke="{INK}" stroke-width="{stroke:.1f}" '
        'stroke-linecap="round" stroke-linejoin="round"/>'
    )
    signal = "".join(
        f'<path d="{path}" fill="none" stroke="{LOCATED_RED}" stroke-opacity="{opacity}" '
        f'stroke-width="{stroke:.1f}" stroke-linecap="round"/>'
        for path, opacity in waves
    )
    focus = (
        f'<circle cx="{x:.1f}" cy="{top:.1f}" r="{lamp + 1.6 * size:.1f}" fill="#ffffff"/>'
        f'<circle cx="{x:.1f}" cy="{top:.1f}" r="{lamp:.1f}" fill="{LOCATED_RED}" '
        f'stroke="{LOCATED_RED_DARK}" stroke-width="{0.8 * size:.1f}"/>'
    )
    return f'<g class="antenna">{shadow}{halos}{ink}{signal}{focus}</g>'


def _area(x: float, y: float, radius: float) -> list[str]:
    """El radio de 1 km de la antena: resplandor, relleno que se aviva al centro y orilla."""
    parts = [
        f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{radius:.1f}" fill="none" '
        f'stroke="{LOCATED_RED}" stroke-opacity="{opacity}" stroke-width="{width}"/>'
        for width, opacity in AREA_GLOW
    ]
    parts.extend(
        f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{radius * share:.1f}" fill="{LOCATED_RED}" '
        f'fill-opacity="{AREA_FILL_OPACITY}"/>'
        for share in AREA_FILL_STEPS
    )
    parts.extend(
        f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{radius * share:.1f}" fill="none" '
        f'stroke="{LOCATED_RED}" stroke-opacity="0.45" stroke-width="1" '
        'stroke-dasharray="3 5" stroke-linecap="round"/>'
        for share in AREA_WAVES
    )
    parts.append(
        f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{radius:.1f}" fill="none" '
        f'stroke="{LOCATED_RED}" stroke-width="{AREA_EDGE_WIDTH}"/>'
    )
    return parts


def _route(points: Sequence[tuple[float, float]], color: str) -> list[str]:
    if len(points) < 2:  # noqa: PLR2004 — una ruta necesita dos puntos
        return []
    path = " ".join(
        f"{'M' if index == 0 else 'L'}{x:.1f} {y:.1f}" for index, (x, y) in enumerate(points)
    )
    parts = [
        f'<path d="{path}" fill="none" stroke="{INK}" stroke-opacity="{ROUTE_CASING_OPACITY}" '
        f'stroke-width="{ROUTE_CASING_WIDTH}" stroke-linejoin="round" stroke-linecap="round"/>'
        f'<path d="{path}" fill="none" stroke="{color}" stroke-width="{ROUTE_WIDTH}" '
        'stroke-linejoin="round" stroke-linecap="round"/>'
    ]
    parts.extend(_arrow(*a, *b) for a, b in itertools.pairwise(points))
    return parts


def _site(lat: float, lng: float) -> str:
    return f"{lat:.{SITE_DECIMALS}f},{lng:.{SITE_DECIMALS}f}"


def _markers(
    projection: _Projection, stops: Sequence[StopView], color: str, skip: StopView | None = None
) -> list[str]:
    """Una marca por antena (las consultas del mismo sitio comparten marca)."""
    grouped: dict[str, list[StopView]] = {}
    for stop in stops:
        lat, lng = stop.point.lat, stop.point.lng
        if lat is None or lng is None or stop is skip:
            continue
        grouped.setdefault(_site(lat, lng), []).append(stop)
    marks = []
    for group in grouped.values():
        lat, lng = group[0].point.lat, group[0].point.lng
        if lat is None or lng is None:  # pragma: no cover — se filtró arriba
            continue
        x, y = projection.point(lat, lng)
        marks.append(_marker(x, y, _tag_label([stop.tag for stop in group]), color))
    return marks


def _rings(projection: _Projection, stops: Sequence[StopView], color: str) -> list[str]:
    rings = []
    for stop in stops:
        lat, lng, radius = stop.point.lat, stop.point.lng, stop.point.radius_m
        if lat is None or lng is None or not radius:
            continue
        x, y = projection.point(lat, lng)
        rings.append(
            f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{radius * projection.scale:.1f}" '
            f'fill="{color}" fill-opacity="0.06" stroke="{INK}" stroke-opacity="0.35" '
            'stroke-dasharray="4 4" stroke-width="1"/>'
        )
    return rings


def _path_points(projection: _Projection, stops: Sequence[StopView]) -> list[tuple[float, float]]:
    return [
        projection.point(stop.point.lat, stop.point.lng)
        for stop in stops
        if stop.point.lat is not None and stop.point.lng is not None
    ]


def track_svg(views: Sequence[NumberView], basemap: Basemap | None = None) -> str | None:
    """El mapa del trayecto de todos los números.

    Args:
        views: Los números con su color y sus consultas (``number_views``).
        basemap: El mapa base propio para las calles de fondo; sin él (o
            fuera de su zona), el plano gris con su cuadrícula.

    Returns:
        Un ``<svg>`` completo, o ``None`` si ninguna consulta trae
        coordenadas (la plantilla lo dice con palabras).
    """
    projection = _fit([c for view in views for c in _coords(view.located)], WIDE_FRAME)
    if projection is None:
        return None
    rings: list[str] = []
    routes: list[str] = []
    marks: list[str] = []
    for view in views:
        rings.extend(_rings(projection, view.located, view.color))
        routes.extend(_route(_path_points(projection, view.located), view.color))
        marks.extend(_markers(projection, view.located, view.color))
    base = _base(projection, basemap, STREETS_VEIL_OPACITY)
    return _svg([*base.under, *rings, *routes, *marks, *base.over], WIDE_FRAME, "map track-map")


def location_svg(stop: StopView, basemap: Basemap | None = None) -> str | None:
    """La última ubicación de un número: la antena y su radio de 1 km.

    El encuadre se centra en la antena y deja ver todo el radio, con su
    rótulo («Radio 1 km») arriba de la orilla.

    Args:
        stop: La consulta con coordenadas que se muestra.
        basemap: El mapa base para las calles.

    Returns:
        Un ``<svg>``, o ``None`` si la consulta no trae coordenadas.
    """
    lat, lng = stop.point.lat, stop.point.lng
    if lat is None or lng is None:
        return None
    frame = LOCATION_FRAME
    half_span = AREA_RADIUS_M * LOCATION_RADIUS_MARGIN
    scale = min(
        (frame.width - 2 * frame.padding) / (2 * half_span),
        (frame.height - 2 * frame.padding) / (2 * half_span),
    )
    projection = _Projection(lat, lng, scale, 0.0, 0.0, frame=frame)
    x, y = projection.point(lat, lng)
    label_y = y - AREA_RADIUS_M * scale - AREA_LABEL_GAP
    label_box = _text_box(x, label_y, AREA_RADIUS_LABEL, AREA_LABEL_FONT, "middle")
    # Sin nombres de colonias ni calles encima de la antena y sus ondas.
    reach = ANTENNA_WAVES[-1][0] + ANTENNA_HALO
    antenna_box = Box(x - reach, y - ANTENNA_HEIGHT - reach, x + reach, y + ANTENNA_HALO)
    body = [
        *_area(x, y, AREA_RADIUS_M * scale),
        _halo_text(x, label_y, AREA_RADIUS_LABEL, size=AREA_LABEL_FONT, fill=LOCATED_RED_DARK),
        _antenna(x, y),
    ]
    base = _base(projection, basemap, STREETS_VEIL_OPACITY, keep_clear=(label_box, antenna_box))
    return _svg([*base.under, *body, *base.over], frame, "map location-map")


def route_svg(
    view: NumberView, latest: StopView | None, basemap: Basemap | None = None
) -> str | None:
    """Las otras ubicaciones de un número y su ruta; la última, con la antena y su 1 km.

    Args:
        view: El número con sus consultas.
        latest: La consulta que ya está en el mapa grande (lleva la antena
            y su radio de 1 km en lugar de su etiqueta).
        basemap: El mapa base para las calles.

    Returns:
        Un ``<svg>``, o ``None`` si el número no tiene más consultas con
        coordenadas que la última.
    """
    located = view.located
    others = [stop for stop in located if stop is not latest]
    if not others:
        return None
    projection = _fit(_coords(located), ROUTE_FRAME)
    if projection is None:  # pragma: no cover — hay consultas con coordenadas
        return None
    area: list[str] = []
    antenna: list[str] = []
    if latest is not None and latest.point.lat is not None and latest.point.lng is not None:
        x, y = projection.point(latest.point.lat, latest.point.lng)
        area = _area(x, y, AREA_RADIUS_M * projection.scale)
        antenna = [_antenna(x, y, ROUTE_ANTENNA_SIZE)]
    body = [
        *_rings(projection, others, view.color),
        *area,
        *_route(_path_points(projection, located), view.color),
        *_markers(projection, located, view.color, skip=latest),
        *antenna,
    ]
    base = _base(projection, basemap, STREETS_VEIL_OPACITY)
    return _svg([*base.under, *body, *base.over], ROUTE_FRAME, "map route-map")


def _hex_rgb(color: str) -> tuple[int, int, int]:
    value = color.lstrip("#")
    return (
        int(value[0:2], _HEX_BASE),
        int(value[2:4], _HEX_BASE),
        int(value[4:6], _HEX_BASE),
    )


def _ramp_at(weight: float) -> tuple[str, float]:
    value = min(max(weight, 0.0), 1.0)
    for (low, low_color, low_alpha), (high, high_color, high_alpha) in itertools.pairwise(
        HEAT_RAMP
    ):
        if value <= high:
            mix = 0.0 if high == low else (value - low) / (high - low)
            a, b = _hex_rgb(low_color), _hex_rgb(high_color)
            rgb = (round(x + (y - x) * mix) for x, y in zip(a, b, strict=True))
            color = "#" + "".join(f"{min(max(c, 0), _RGB_MAX):02x}" for c in rgb)
            return color, low_alpha + (high_alpha - low_alpha) * mix
    return HEAT_RAMP[-1][1], HEAT_RAMP[-1][2]


def heat_color(weight: float) -> str:
    """El color de la rampa ``geo_counts.HEAT_RAMP`` para un peso.

    Args:
        weight: El peso del sitio (``geo_counts.heat_weight``): de 0 a 1 (el
            sitio con más geos del reporte); fuera de ese rango se recorta.

    Returns:
        El color en ``#rrggbb``, mezclado entre los dos pasos de la rampa
        que lo rodean.

    Example:
        >>> heat_color(1.0)
        '#a8473a'
    """
    return _ramp_at(weight)[0]


def heat_opacity(weight: float) -> float:
    """La opacidad de la rampa para un peso: casi nada con pocas geos, casi toda con el tope.

    Args:
        weight: El peso del sitio, de 0 a 1.

    Returns:
        La opacidad mezclada entre los dos pasos que lo rodean.
    """
    return _ramp_at(weight)[1]


def _legend_origin(frame: Frame) -> tuple[float, float]:
    """Dónde empieza la barra de la leyenda del calor (arriba a la izquierda)."""
    return (
        frame.width - LEGEND_WIDTH - 2 * LEGEND_BOX_PADDING - NORTH_MARGIN,
        frame.height - LEGEND_BOX_HEIGHT,
    )


def _legend_box(frame: Frame) -> Box:
    """El recuadro blanco de la leyenda del calor, con sus textos."""
    x, y = _legend_origin(frame)
    pad = LEGEND_BOX_PADDING
    top = y - LEGEND_BOX_TOP
    return Box(x - pad, top, x + LEGEND_WIDTH + pad, top + LEGEND_BOX_HEIGHT - LEGEND_BOX_TRIM)


def _tick_anchor(offset: float, label: str) -> str:
    """Cómo se alinea una marca de la leyenda para no salirse de la barra.

    Centrada en su peso; la del tope, a la derecha; y una tan cerca del
    inicio que centrada se saldría (la de «1 geo» con muchas geos en el
    tope), a la izquierda.

    Args:
        offset: Dónde cae en la barra, en unidades desde su inicio.
        label: Su texto, para medirlo.

    Returns:
        El ``text-anchor`` del SVG.
    """
    if offset >= LEGEND_WIDTH:
        return "end"
    if offset < text_width(label, LABEL_FONT) / 2:
        return "start"
    return "middle"


def _legend(frame: Frame, hottest: int) -> str:
    """La leyenda del calor: la rampa, sus extremos y las geos de verdad.

    Args:
        frame: El lienzo (la leyenda va abajo a la derecha).
        hottest: Las geos del sitio más caliente del reporte (la marca final).

    Returns:
        Los elementos del SVG de la leyenda.
    """
    x, y = _legend_origin(frame)
    box = _legend_box(frame)
    step = LEGEND_WIDTH / LEGEND_STEPS
    # Tramos de color sólido (sin linearGradient, que WeasyPrint no pinta),
    # con la opacidad de la rampa: el principio casi no se ve, como en el mapa.
    bar = "".join(
        f'<rect x="{x + i * step:.2f}" y="{y}" width="{step + 0.4:.2f}" '
        f'height="{LEGEND_HEIGHT}" fill="{heat_color(i / (LEGEND_STEPS - 1))}" '
        f'fill-opacity="{heat_opacity(i / (LEGEND_STEPS - 1)):.2f}"/>'
        for i in range(LEGEND_STEPS)
    )
    ticks = "".join(
        f'<text x="{x + weight * LEGEND_WIDTH:.1f}" y="{y + LEGEND_HEIGHT + 13}" '
        f'text-anchor="{_tick_anchor(weight * LEGEND_WIDTH, label)}" font-size="{LABEL_FONT}" '
        f'fill="{MUTED}">{label}</text>'
        for weight, label in heat_legend(hottest)
    )
    return (
        f'<rect x="{box.left}" y="{box.top}" width="{box.right - box.left}" '
        f'height="{box.bottom - box.top}" rx="3" fill="#ffffff" fill-opacity="0.92" '
        f'stroke="{INK}" stroke-opacity="0.25"/>'
        f"{bar}{ticks}"
        f'<text x="{x}" y="{y - 7}" font-size="{LABEL_FONT + 1}" '
        f'fill="{MUTED}">{HEAT_LEGEND_LOW}</text>'
        f'<text x="{x + LEGEND_WIDTH}" y="{y - 7}" text-anchor="end" font-size="{LABEL_FONT + 1}" '
        f'fill="{MUTED}">{HEAT_LEGEND_HIGH}</text>'
    )


def heat_svg(
    views: Sequence[NumberView],
    ranked: Sequence[Place],
    basemap: Basemap | None = None,
) -> str | None:
    """El mapa de calor: dónde se registraron más geos (``geo_counts.py``).

    Mismo encuadre y mismas calles que ``track_svg``. Cada sitio es una
    mancha de aros que se calientan hacia el centro: su tamaño, su color y
    su opacidad dicen cuántas geos (consultas con ubicación) se registraron
    ahí, comparadas con las del sitio con más geos del reporte
    (``geo_counts.heat_weight``: ese es el rojo óxido). Donde se enciman dos
    manchas, se suman. Los primeros ``TOP_PLACES`` llevan su lugar (1, 2,
    3…) con el borde del color de su número, igual que en la tabla de abajo
    de la figura. La leyenda lleva las geos de verdad («1 geo» … el tope).

    Args:
        views: Los números (para el encuadre).
        ranked: Los sitios, del de más geos al de menos (``geo_counts.places``).
        basemap: El mapa base para las calles; sin él, el plano gris.

    Returns:
        Un ``<svg>`` completo, o ``None`` si no hay sitios con coordenadas.
    """
    projection = _fit([c for view in views for c in _coords(view.located)], WIDE_FRAME)
    if projection is None or not ranked:
        return None
    hottest = max_geos(ranked)
    blobs: list[str] = []
    # De la de menos geos a la de más: la más caliente queda encima.
    for place in sorted(ranked, key=lambda item: item.geos):
        weight = heat_weight(place.geos, hottest)
        x, y = projection.point(place.lat, place.lng)
        radius = HEAT_MIN_RADIUS + (HEAT_MAX_RADIUS - HEAT_MIN_RADIUS) * math.sqrt(weight)
        parts = []
        for ring in range(HEAT_RINGS):
            # Raíz: los aros de adentro son chicos y el marcador del lugar
            # tapa el centro; así el color cálido alcanza a verse alrededor.
            ring_weight = weight * math.sqrt((ring + 1) / HEAT_RINGS)
            # Cada aro lleva la opacidad de la rampa (relativa a la final):
            # un sitio de pocas geos queda tenue, el de más geos encendido.
            alpha = HEAT_RING_OPACITY * heat_opacity(ring_weight) / HEAT_RAMP[-1][2]
            parts.append(
                f'<circle cx="{x:.1f}" cy="{y:.1f}" '
                f'r="{radius * (1 - ring / HEAT_RINGS):.1f}" '
                f'fill="{heat_color(ring_weight)}" fill-opacity="{alpha:.3f}"/>'
            )
        blobs.append(f"<g>{''.join(parts)}</g>")
    marks: list[str] = []
    for rank, place in enumerate(ranked[:TOP_PLACES], start=1):
        x, y = projection.point(place.lat, place.lng)
        marks.append(
            f'<g><circle cx="{x:.1f}" cy="{y:.1f}" r="{MARKER_HEIGHT / 2 + 1}" fill="#ffffff" '
            f'stroke="{place.color}" stroke-width="3"/>'
            f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{MARKER_HEIGHT / 2 + 2.5}" fill="none" '
            f'stroke="{INK}" stroke-width="1"/>'
            f'<text x="{x:.1f}" y="{y + 4:.1f}" text-anchor="middle" font-size="{LABEL_FONT + 1}" '
            f'font-weight="{Weight.BOLD:d}" fill="{INK}">{rank}</text></g>'
        )
    base = _base(projection, basemap, HEAT_VEIL_OPACITY, (_legend_box(WIDE_FRAME),))
    body = [*base.under, *blobs, *marks, _legend(WIDE_FRAME, hottest), *base.over]
    return _svg(body, WIDE_FRAME, "map heat-map")
