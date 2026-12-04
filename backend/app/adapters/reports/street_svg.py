"""Las calles de los mapas del PDF, dibujadas en SVG desde el mapa base propio (ADR-0005).

Hasta el 03/12/2026 el PDF bajaba teselas raster de OpenStreetMap al armarse
(su política no lo permite para este uso). Ahora lee las teselas vectoriales
del mapa base del sistema (``basemap.py``, las mismas del globo) y las dibuja
como trazos SVG, igual que ``track_map.py`` dibuja la ruta:

- agua, parques, hospitales, escuelas y zonas industriales como rellenos;
- las calles por jerarquía (autopista, avenida, calle, andador) con su borde,
  con los anchos del estilo de Protomaps según la escala del mapa;
- los nombres de colonias y de calles en Orbitron 400 (la letra de todo el
  PDF, ``map_text.py``), con un halo blanco, sin encimarse entre sí y
  medidos con el ancho real de cada letra;
- los colores de la variante **clara** del globo (``flavors.light`` de
  ``templates/basemap-style.json``): el PDF es blanco.

Los edificios no van (ver ``DRAWN_LAYERS``). WeasyPrint no sale a internet
ni lee las teselas: le llega el SVG ya armado. Medido el 03/12/2026 con la
carpeta Demo (seis mapas): 1.2 s de Python para leer y dibujar las calles y
unos 4 s más de WeasyPrint por los trazos; el PDF pasa de 0.2 a 1 MB. Las
teselas leídas se guardan en memoria (``Basemap.layers``) porque los mapas de
un reporte se enciman.

No hace: no proyecta la ruta ni dibuja nada más que el fondo
(``track_map.py``), y nunca escribe coordenadas en un log.
"""

import math
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from html import escape
from itertools import pairwise
from typing import Any

from app.adapters.reports.basemap import (
    Basemap,
    basemap_style,
    tile_fx,
    tile_fy,
    tile_lat,
    tile_lng,
)
from app.adapters.reports.map_text import Weight, text_width
from app.adapters.reports.vector_tile import Feature, GeometryType, Layer

# Pixeles de tesela por unidad del lienzo: un poco más de uno para que el
# detalle alcance al imprimir (el mismo criterio que tenían las raster).
PRINT_DENSITY = 1.5
# Las teselas vectoriales se diseñan para verse a 512 px (como en MapLibre).
VECTOR_TILE_PX = 512
# Tope de teselas por mapa: un lienzo de 1000 × 560 pide 4 a 9.
MAX_TILES = 36
# Las capas que se dibujan. Ni los íconos de lugares ni las fronteras, ni los
# edificios: bajo el velo blanco casi no se ven y eran la mitad del SVG de la
# carpeta Demo (3 de 6 MB), lo que más tardaba WeasyPrint (medido el
# 03/12/2026).
DRAWN_LAYERS = frozenset({"landuse", "water", "roads", "places"})
# Las coordenadas van en unidades enteras del lienzo (una unidad es ~0.2 mm
# impresa) y dos puntos a menos de una unidad se juntan: no se nota al
# imprimir y el SVG pesa menos.
MIN_STEP = 1.0
# Lo que se puede salir un trazo del lienzo y aún dibujarse (un borde de
# calle o un relleno grande que entra por la orilla).
CULL_MARGIN = 40.0
# La base de la interpolación exponencial de los anchos de Protomaps.
WIDTH_BASE = 1.6
# El ancho del borde de una calle, por lado, en unidades del lienzo.
CASING = 0.9
# Abajo de este ancho la calle no lleva borde (sería una raya gris gruesa).
MIN_CASED_WIDTH = 1.0
# Las letras, en Orbitron 400 (``map_text.py``): tamaño en unidades del
# lienzo (~0.58 pt cada una). El ancho de cada nombre se mide letra por
# letra (``map_text.text_width``): Orbitron es ~30 % más ancha que Roboto,
# la letra de antes, y con un promedio por letra se salían de las cuadras.
STREET_FONT = 9.0
PLACE_FONT = 9.5
# Las colonias van en mayúsculas espaciadas; Orbitron ya es ancha, así que
# llevan la mitad del espacio extra que llevaban en Roboto (0.8).
PLACE_LETTER_SPACING = 0.4
HALO_COLOR = "#ffffff"
HALO_WIDTH = 2.6
HALO_OPACITY = 0.9
# La caja de un nombre: su alto en letras (con el halo) y, en las colonias,
# cuánto baja de la línea base (las mayúsculas no tienen colas).
LABEL_LINE_EM = 1.2
PLACE_DESCENT_EM = 0.3
# La línea base de un nombre de calle baja esto (en letras) del centro del
# trazo: así el texto queda centrado sobre la calle.
STREET_BASELINE_EM = 0.35
# Vías del tren y ríos: nunca más delgados que esto (si no, no se imprimen);
# las vías van punteadas como en el globo.
MIN_LINE_WIDTH = 0.8
RAIL_DASH = "3 2"
# La vuelta completa en grados (longitud y giros) y un ancho mínimo en grados
# para no dividir entre cero con un lienzo sin ancho.
FULL_TURN_DEGREES = 360.0
MIN_SPAN_DEGREES = 1e-9
# Holgura alrededor de cada nombre al revisar que no se encimen, y su
# distancia mínima a la orilla del lienzo.
LABEL_GAP = 4.0
LABEL_EDGE = 12.0
# Un nombre de calle cabe en un tramo casi recto si el tramo mide su largo
# más este margen; los tramos seguidos se juntan mientras no giren más de
# esto (grados).
LABEL_SLACK = 1.15
MAX_BEND_DEGREES = 12.0
# Dónde se prueba poner el nombre a lo largo de un tramo (parte del largo):
# al centro y, si ahí se encima con otro, hacia las puntas.
LABEL_POSITIONS = (0.5, 0.3, 0.7, 0.15, 0.85)
STRAIGHT_ANGLE = 180.0
RIGHT_ANGLE = 90.0
# Cuántos nombres como máximo por cada 100 000 unidades² de lienzo (un mapa
# ancho de 1000 × 560 lleva hasta ~34): más se vuelve ruido.
LABELS_PER_AREA = 6.0
LABEL_AREA_UNIT = 100_000.0
# Las colonias van primero pero no se acaban los nombres: en el mapa de todo
# el trayecto llenaban el cupo y no quedaba ni una avenida (revisado en el
# PDF de la carpeta Demo el 03/12/2026).
PLACE_LABEL_SHARE = 0.6
# Las colonias se escriben a partir de este zoom del estilo (antes, solo
# ciudades y pueblos).
SUBPLACE_MIN_ZOOM = 12.5
# Tipos de lugar que se escriben, del más al menos importante.
PLACE_KINDS = ("locality", "macrohood", "neighbourhood")
# Jerarquía de las calles (abajo hacia arriba) y sus anchos en el estilo de
# Protomaps (``roads_*`` de basemap-style.json): zoom → pixeles.
ROAD_ORDER = ("other", "minor_road", "link", "major_road", "highway")
ROAD_WIDTHS: dict[str, tuple[tuple[float, float], ...]] = {
    "other": ((14, 0.5), (20, 12)),
    "minor_road": ((11, 0), (12.5, 0.5), (15, 2), (18, 11)),
    "link": ((13, 0), (13.5, 1), (18, 11)),
    "major_road": ((6, 0), (12, 1.6), (15, 3), (18, 13)),
    "highway": ((3, 0), (6, 1.1), (12, 1.6), (15, 5), (18, 15)),
}
ROAD_COLORS = {
    "other": "other",
    "minor_road": "minor_a",
    "link": "link",
    "major_road": "major",
    "highway": "highway",
}
RAIL_WIDTHS = ((3, 0), (6, 0.15), (18, 9))
RIVER_WIDTHS = ((9, 0), (9.5, 1), (18, 12))
# Rellenos del suelo (kind → color de la variante clara), en el orden del
# estilo: parques y bosques, verde urbano, y luego el resto.
LANDUSE_COLORS = {
    **dict.fromkeys(
        (
            "national_park",
            "park",
            "cemetery",
            "protected_area",
            "nature_reserve",
            "golf_course",
            "allotments",
            "village_green",
            "playground",
        ),
        "park_b",
    ),
    **dict.fromkeys(("forest", "wood"), "wood_b"),
    **dict.fromkeys(("scrub", "grassland", "grass"), "scrub_a"),
    "sand": "sand",
    "glacier": "glacier",
    **dict.fromkeys(("military", "naval_base", "airfield"), "military"),
    "hospital": "hospital",
    "industrial": "industrial",
    **dict.fromkeys(("school", "university", "college"), "school"),
    "beach": "beach",
    "zoo": "zoo",
    "aerodrome": "aerodrome",
    **dict.fromkeys(("pedestrian", "dam"), "pedestrian"),
    **dict.fromkeys(("runway", "taxiway"), "runway"),
    "pier": "pier",
}
# Los nombres de las propiedades con el nombre, en el orden que usa el globo
# (español primero).
NAME_KEYS = ("name:es", "name")

Point = tuple[float, float]


@dataclass(frozen=True, slots=True)
class Box:
    """Un rectángulo del lienzo que ocupa un nombre (o que se deja libre).

    Attributes:
        left: Orilla izquierda, en unidades del lienzo.
        top: Orilla de arriba.
        right: Orilla derecha.
        bottom: Orilla de abajo.
    """

    left: float
    top: float
    right: float
    bottom: float

    def hits(self, other: "Box") -> bool:
        """Si los dos rectángulos se tocan, contando la holgura ``LABEL_GAP``."""
        return not (
            self.right + LABEL_GAP < other.left
            or other.right + LABEL_GAP < self.left
            or self.bottom + LABEL_GAP < other.top
            or other.bottom + LABEL_GAP < self.top
        )


@dataclass(frozen=True, slots=True)
class Canvas:
    """El lienzo de un mapa y cómo se pasa de grados a sus unidades.

    Attributes:
        width: Ancho en unidades del SVG.
        height: Alto.
        to_canvas: ``(lat, lng)`` → ``(x, y)`` en el lienzo.
        north: Orilla de arriba, en grados.
        south: Orilla de abajo.
        west: Orilla izquierda.
        east: Orilla derecha.
        keep_clear: Lo que el mapa pinta encima de los nombres (escala,
            norte, crédito, leyenda): ahí no se escribe ninguna calle ni
            colonia. Con Orbitron, más ancha, los nombres alcanzaban a
            meterse debajo de «500 m» y del norte.
    """

    width: float
    height: float
    to_canvas: Callable[[float, float], tuple[float, float]]
    north: float
    south: float
    west: float
    east: float
    keep_clear: tuple[Box, ...] = ()


@dataclass(frozen=True, slots=True)
class Streets:
    """Las calles de un mapa, en dos capas de SVG.

    Attributes:
        shapes: Rellenos y trazos (van debajo del velo blanco).
        labels: Los nombres (van encima del velo, para leerse).
    """

    shapes: list[str]
    labels: list[str]


def tile_zoom(canvas: Canvas, max_zoom: int, min_zoom: int = 0) -> int:
    """El zoom de teselas que da ``PRINT_DENSITY`` pixeles por unidad del lienzo.

    Args:
        canvas: El lienzo con sus orillas.
        max_zoom: El zoom más cerrado del mapa base (14).
        min_zoom: El más abierto.

    Returns:
        El zoom de las teselas a leer.

    Example:
        Un lienzo de 1000 de ancho sobre 0.05° de longitud pide el 14.
    """
    span = max(canvas.east - canvas.west, MIN_SPAN_DEGREES)
    wanted = canvas.width * PRINT_DENSITY * FULL_TURN_DEGREES / (span * VECTOR_TILE_PX)
    return max(min_zoom, min(max_zoom, round(math.log2(wanted))))


def style_zoom(canvas: Canvas) -> float:
    """El zoom de MapLibre al que se parece el lienzo (una unidad, un pixel).

    Sirve para tomar los anchos de calle y qué nombres se escriben del
    estilo del globo, que están por zoom.
    """
    span = max(canvas.east - canvas.west, MIN_SPAN_DEGREES)
    return math.log2(canvas.width * FULL_TURN_DEGREES / (span * VECTOR_TILE_PX))


def _interpolate(stops: Sequence[tuple[float, float]], zoom: float) -> float:
    """Como ``["interpolate", ["exponential", 1.6], ["zoom"], …]`` de MapLibre."""
    if zoom <= stops[0][0]:
        return stops[0][1]
    for (z0, v0), (z1, v1) in pairwise(stops):
        if zoom <= z1:
            span = WIDTH_BASE ** (z1 - z0) - 1
            share = (WIDTH_BASE ** (zoom - z0) - 1) / span if span else 1.0
            return v0 + (v1 - v0) * share
    return stops[-1][1]


def _name(feature: Feature) -> str | None:
    for key in NAME_KEYS:
        value = feature.properties.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


class _Projector:
    """Coordenadas de una tesela → unidades del lienzo, con una regla de tres.

    El lienzo de ``track_map`` es lineal en grados y, dentro de una sola
    tesela, la latitud de Web Mercator casi lo es en su renglón: el error es
    una diezmilésima del tamaño de la tesela (en el zoom 12 de la Ciudad de
    México, menos de un metro). Así se ahorran la trigonometría y una llamada
    por punto (medido el 03/12/2026: proyectar los seis mapas de la carpeta
    Demo bajó de 3 s a 0.7 s).
    """

    def __init__(self, canvas: Canvas, z: int, x: int, y: int, extent: int) -> None:
        left, top = canvas.to_canvas(tile_lat(y, z), tile_lng(x, z))
        right, bottom = canvas.to_canvas(tile_lat(y + 1, z), tile_lng(x + 1, z))
        self.left = left
        self.top = top
        self.scale_x = (right - left) / extent
        self.scale_y = (bottom - top) / extent

    def __call__(self, tx: int, ty: int) -> Point:
        return self.left + tx * self.scale_x, self.top + ty * self.scale_y


def _project(part: Sequence[tuple[int, int]], projector: _Projector) -> list[Point]:
    left, top = projector.left, projector.top
    scale_x, scale_y = projector.scale_x, projector.scale_y
    min_step = MIN_STEP * MIN_STEP
    points: list[Point] = []
    last_x = last_y = math.inf
    for tx, ty in part:
        px, py = left + tx * scale_x, top + ty * scale_y
        # Dos puntos casi encimados no se notan al imprimir (distancia al
        # cuadrado: sin raíz por cada punto).
        if (px - last_x) ** 2 + (py - last_y) ** 2 < min_step:
            continue
        points.append((px, py))
        last_x, last_y = px, py
    if len(points) == 1 and len(part) > 1:
        points.append(projector(*part[-1]))
    return points


def _visible(parts: Sequence[Sequence[Point]], canvas: Canvas) -> bool:
    xs = [x for part in parts for x, _ in part]
    ys = [y for part in parts for _, y in part]
    if not xs:
        return False
    return not (
        max(xs) < -CULL_MARGIN
        or min(xs) > canvas.width + CULL_MARGIN
        or max(ys) < -CULL_MARGIN
        or min(ys) > canvas.height + CULL_MARGIN
    )


def _path_data(parts: Iterable[Sequence[Point]], *, closed: bool) -> str:
    chunks = []
    for part in parts:
        if len(part) < 2:  # noqa: PLR2004 — un trazo necesita dos puntos
            continue
        # Unidades enteras (ver MIN_STEP).
        head = f"M{part[0][0]:.0f} {part[0][1]:.0f}"
        tail = "".join(f"L{x:.0f} {y:.0f}" for x, y in part[1:])
        chunks.append(head + tail + ("Z" if closed else ""))
    return "".join(chunks)


@dataclass
class _Collected:
    """Lo leído de las teselas, agrupado por cómo se dibuja."""

    fills: dict[str, list[list[Point]]]
    water: list[list[Point]]
    rivers: list[list[Point]]
    roads: dict[str, list[list[Point]]]
    rail: list[list[Point]]
    # Nombre de calle → (jerarquía, sus tramos).
    street_names: dict[str, tuple[int, list[list[Point]]]]
    # (jerarquía del lugar, nombre, punto).
    places: list[tuple[int, str, Point]]


def _road_class(feature: Feature) -> str | None:
    kind = feature.properties.get("kind")
    if feature.properties.get("is_link"):
        return "link"
    if kind == "path":
        return "other"
    return kind if isinstance(kind, str) and kind in ROAD_WIDTHS else None


def _collect_roads(feature: Feature, parts: list[list[Point]], found: _Collected) -> None:
    kind = feature.properties.get("kind")
    if kind == "rail":
        found.rail.extend(parts)
        return
    road = _road_class(feature)
    if road is None:
        return
    found.roads.setdefault(road, []).extend(parts)
    name = _name(feature)
    if name:
        rank, lines = found.street_names.get(name, (0, []))
        lines.extend(parts)
        found.street_names[name] = (max(rank, ROAD_ORDER.index(road)), lines)


def _collect(
    layers: Iterable[Layer], canvas: Canvas, projector: _Projector, found: _Collected
) -> None:
    for layer in layers:
        for feature in layer.features:
            parts = [_project(part, projector) for part in feature.geometry]
            if not _visible(parts, canvas):
                continue
            kind = feature.properties.get("kind")
            if layer.name == "landuse" and feature.type is GeometryType.POLYGON:
                color = LANDUSE_COLORS.get(str(kind))
                if color:
                    found.fills.setdefault(color, []).extend(parts)
            elif layer.name == "water":
                if feature.type is GeometryType.POLYGON:
                    found.water.extend(parts)
                elif feature.type is GeometryType.LINESTRING and kind in {"river", "stream"}:
                    found.rivers.extend(parts)
            elif layer.name == "roads" and feature.type is GeometryType.LINESTRING:
                _collect_roads(feature, parts, found)
            elif layer.name == "places" and feature.type is GeometryType.POINT:
                name = _name(feature)
                if name and kind in PLACE_KINDS and parts and parts[0]:
                    found.places.append((PLACE_KINDS.index(str(kind)), name, parts[0][0]))


def _tiles(canvas: Canvas, basemap: Basemap) -> list[tuple[int, int, int]]:
    zoom = tile_zoom(canvas, basemap.max_zoom, basemap.min_zoom)
    while True:
        last = (1 << zoom) - 1
        x0 = max(0, math.floor(tile_fx(canvas.west, zoom)))
        x1 = min(last, math.floor(tile_fx(canvas.east, zoom)))
        y0 = max(0, math.floor(tile_fy(canvas.north, zoom)))
        y1 = min(last, math.floor(tile_fy(canvas.south, zoom)))
        if (x1 - x0 + 1) * (y1 - y0 + 1) <= MAX_TILES or zoom <= basemap.min_zoom:
            return [(zoom, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
        # Un lienzo enorme (casi nunca): un zoom más abierto cabe en el tope.
        zoom -= 1


def _palette() -> dict[str, Any]:
    flavors: dict[str, Any] = basemap_style()["flavors"]
    light: dict[str, Any] = flavors["light"]
    return light


def street_ground() -> str:
    """El color del suelo del mapa claro (``earth``), el fondo bajo las calles."""
    return str(_palette()["earth"])


def _roads_svg(found: _Collected, zoom: float, colors: dict[str, Any]) -> list[str]:
    parts: list[str] = []
    widths = {road: _interpolate(ROAD_WIDTHS[road], zoom) for road in ROAD_ORDER}
    # Primero todos los bordes y luego los rellenos: así los cruces de calles
    # se ven limpios, como en el globo.
    for road in ROAD_ORDER:
        width = widths[road]
        lines = found.roads.get(road)
        if not lines or width < MIN_CASED_WIDTH:
            continue
        parts.append(
            f'<path d="{_path_data(lines, closed=False)}" fill="none" '
            f'stroke="{colors["minor_casing"]}" stroke-width="{width + 2 * CASING:.2f}" '
            'stroke-linecap="round" stroke-linejoin="round"/>'
        )
    for road in ROAD_ORDER:
        width = widths[road]
        lines = found.roads.get(road)
        if not lines or width <= 0:
            continue
        parts.append(
            f'<path d="{_path_data(lines, closed=False)}" fill="none" '
            f'stroke="{colors[ROAD_COLORS[road]]}" stroke-width="{width:.2f}" '
            'stroke-linecap="round" stroke-linejoin="round"/>'
        )
    rail_width = _interpolate(RAIL_WIDTHS, zoom)
    if found.rail and rail_width > 0:
        parts.append(
            f'<path d="{_path_data(found.rail, closed=False)}" fill="none" '
            f'stroke="{colors["railway"]}" stroke-width="{max(rail_width, MIN_LINE_WIDTH):.2f}" '
            f'stroke-dasharray="{RAIL_DASH}"/>'
        )
    return parts


def _shapes(found: _Collected, zoom: float) -> list[str]:
    # Un solo <path> por color, con la regla «nonzero» de SVG: los anillos
    # exteriores de una MVT giran al revés que sus huecos, así que los huecos
    # quedan vacíos y los pedazos que se enciman en la orilla de dos teselas
    # (cada tesela trae un margen de la vecina) no se vuelven rayas.
    colors = _palette()
    shapes: list[str] = []
    for color, polygons in found.fills.items():
        shapes.append(f'<path d="{_path_data(polygons, closed=True)}" fill="{colors[color]}"/>')
    if found.water:
        shapes.append(
            f'<path d="{_path_data(found.water, closed=True)}" fill="{colors["water"]}"/>'
        )
    river_width = _interpolate(RIVER_WIDTHS, zoom)
    if found.rivers and river_width > 0:
        shapes.append(
            f'<path d="{_path_data(found.rivers, closed=False)}" fill="none" '
            f'stroke="{colors["water"]}" stroke-width="{max(river_width, MIN_LINE_WIDTH):.2f}"/>'
        )
    shapes.extend(_roads_svg(found, zoom, colors))
    return shapes


def _rotated_box(cx: float, cy: float, width: float, height: float, angle: float) -> Box:
    rad = math.radians(angle)
    half_w = (abs(width * math.cos(rad)) + abs(height * math.sin(rad))) / 2
    half_h = (abs(width * math.sin(rad)) + abs(height * math.cos(rad))) / 2
    return Box(cx - half_w, cy - half_h, cx + half_w, cy + half_h)


def _upright(angle: float) -> float:
    """El ángulo de un texto que nunca queda de cabeza (entre -90° y 90°)."""
    if angle > RIGHT_ANGLE:
        return angle - STRAIGHT_ANGLE
    if angle <= -RIGHT_ANGLE:
        return angle + STRAIGHT_ANGLE
    return angle


def _clip_segment(start: Point, end: Point, canvas: Canvas) -> tuple[Point, Point] | None:
    """El pedazo de un segmento que cae dentro del lienzo, sin la orilla (Liang-Barsky)."""
    (x0, y0), (x1, y1) = start, end
    dx, dy = x1 - x0, y1 - y0
    low, high = 0.0, 1.0
    for step, room in (
        (-dx, x0 - LABEL_EDGE),
        (dx, canvas.width - LABEL_EDGE - x0),
        (-dy, y0 - LABEL_EDGE),
        (dy, canvas.height - LABEL_EDGE - y0),
    ):
        if step == 0:
            if room < 0:
                return None
            continue
        share = room / step
        if step < 0:
            low = max(low, share)
        else:
            high = min(high, share)
        if low > high:
            return None
    return (x0 + low * dx, y0 + low * dy), (x0 + high * dx, y0 + high * dy)


def _clip(line: Sequence[Point], canvas: Canvas) -> list[list[Point]]:
    """Los pedazos de una línea que caen dentro del lienzo.

    Una calle larga y recta puede salirse del mapa por los dos lados: su
    nombre se busca solo en lo que se ve.
    """
    pieces: list[list[Point]] = []
    for start, end in pairwise(line):
        clipped = _clip_segment(start, end, canvas)
        if clipped is None:
            continue
        head, tail = clipped
        if pieces and pieces[-1][-1] == head:
            pieces[-1].append(tail)
        else:
            pieces.append([head, tail])
    return pieces


def _stretches(line: Sequence[Point]) -> Iterable[tuple[float, Point, Point]]:
    """Los tramos casi rectos de una línea: ``(largo, inicio, fin)``."""
    start = 0
    while start < len(line) - 1:
        end = start + 1
        heading = math.atan2(line[end][1] - line[start][1], line[end][0] - line[start][0])
        while end < len(line) - 1:
            nxt = math.atan2(line[end + 1][1] - line[end][1], line[end + 1][0] - line[end][0])
            turn = math.degrees(nxt - heading) + STRAIGHT_ANGLE
            bend = abs(turn % FULL_TURN_DEGREES - STRAIGHT_ANGLE)
            if bend > MAX_BEND_DEGREES:
                break
            end += 1
        (x0, y0), (x1, y1) = line[start], line[end]
        yield math.hypot(x1 - x0, y1 - y0), line[start], line[end]
        start = end


def _place_street(
    width: float, lines: Iterable[Sequence[Point]], canvas: Canvas, placed: list[Box]
) -> tuple[Point, float] | None:
    """Dónde va el nombre de una calle: el centro y el ángulo, o ``None`` si no cabe.

    Prueba los tramos rectos que se ven, del más largo al más corto, y en
    cada uno varios lugares (``LABEL_POSITIONS``) hasta que el nombre no se
    encime con otro.
    """
    options = sorted(
        (
            stretch
            for line in lines
            for piece in _clip(line, canvas)
            for stretch in _stretches(piece)
        ),
        key=lambda stretch: -stretch[0],
    )
    needed = width * LABEL_SLACK
    for length, (x0, y0), (x1, y1) in options:
        if length < needed:
            break
        angle = _upright(math.degrees(math.atan2(y1 - y0, x1 - x0)))
        for share in LABEL_POSITIONS:
            # El nombre completo tiene que quedar sobre el tramo.
            if min(share, 1 - share) * length < needed / 2:
                continue
            cx, cy = x0 + (x1 - x0) * share, y0 + (y1 - y0) * share
            box = _rotated_box(cx, cy, width, STREET_FONT * LABEL_LINE_EM, angle)
            if _inside(box, canvas) and not any(box.hits(other) for other in placed):
                placed.append(box)
                return (cx, cy), angle
    return None


def _label(x: float, y: float, text: str, attrs: str, transform: str = "") -> str:
    """Un nombre con halo blanco: dos ``<text>`` (WeasyPrint no entiende ``paint-order``)."""
    shown = escape(text)
    common = f'x="{x:.1f}" y="{y:.1f}" text-anchor="middle" {attrs}{transform}'
    return (
        f'<text {common} fill="{HALO_COLOR}" stroke="{HALO_COLOR}" stroke-width="{HALO_WIDTH}" '
        f'stroke-opacity="{HALO_OPACITY}" stroke-linejoin="round">{shown}</text>'
        f"<text {common}>{shown}</text>"
    )


def _inside(box: Box, canvas: Canvas) -> bool:
    return (
        box.left >= LABEL_EDGE
        and box.top >= LABEL_EDGE
        and box.right <= canvas.width - LABEL_EDGE
        and box.bottom <= canvas.height - LABEL_EDGE
    )


def _labels(found: _Collected, canvas: Canvas, zoom: float) -> list[str]:
    colors = _palette()
    budget = max(1, round(canvas.width * canvas.height / LABEL_AREA_UNIT * LABELS_PER_AREA))
    # Lo que va encima del mapa (escala, norte…) cuenta como ya ocupado.
    placed: list[Box] = list(canvas.keep_clear)
    labels: list[str] = []
    # Primero las colonias (dicen dónde está cada punto), luego las calles,
    # de la más importante a la menos.
    if zoom >= SUBPLACE_MIN_ZOOM:
        written: set[str] = set()
        for _rank, name, (x, y) in sorted(found.places, key=lambda item: item[0]):
            # Un lugar cerca de la orilla viene en las dos teselas vecinas.
            if name in written:
                continue
            text = name.upper()
            width = text_width(text, PLACE_FONT, Weight.REGULAR, PLACE_LETTER_SPACING)
            box = Box(
                x - width / 2, y - PLACE_FONT, x + width / 2, y + PLACE_FONT * PLACE_DESCENT_EM
            )
            if len(labels) >= budget * PLACE_LABEL_SHARE or not _inside(box, canvas):
                continue
            if any(box.hits(other) for other in placed):
                continue
            placed.append(box)
            written.add(name)
            labels.append(
                _label(
                    x,
                    y,
                    text,
                    f'font-size="{PLACE_FONT}" font-weight="{Weight.REGULAR:d}" '
                    f'letter-spacing="{PLACE_LETTER_SPACING}" fill="{colors["subplace_label"]}"',
                )
            )
    streets = sorted(
        found.street_names.items(),
        key=lambda item: (-item[1][0], -max((len(line) for line in item[1][1]), default=0)),
    )
    for name, (_rank, lines) in streets:
        if len(labels) >= budget:
            break
        spot = _place_street(text_width(name, STREET_FONT), lines, canvas, placed)
        if spot is None:
            continue
        (cx, cy), angle = spot
        labels.append(
            _label(
                cx,
                cy + STREET_FONT * STREET_BASELINE_EM,
                name,
                f'font-size="{STREET_FONT}" font-weight="{Weight.REGULAR:d}" '
                f'fill="{colors["roads_label_minor"]}"',
                f' transform="rotate({angle:.1f} {cx:.1f} {cy:.1f})"',
            )
        )
    return labels


def street_svg(canvas: Canvas, basemap: Basemap) -> Streets:
    """Las calles, el agua, los parques y los nombres que caen en un lienzo.

    Args:
        canvas: El lienzo del mapa con sus orillas.
        basemap: El mapa base abierto.

    Returns:
        Las figuras y los nombres en SVG; vacíos si la zona cae fuera del
        mapa base (el mapa queda como plano con cuadrícula).
    """
    found = _Collected(fills={}, water=[], rivers=[], roads={}, rail=[], street_names={}, places=[])
    any_tile = False
    for z, x, y in _tiles(canvas, basemap):
        layers = basemap.layers(z, x, y, DRAWN_LAYERS)
        if not layers:
            continue
        any_tile = True
        for layer in layers:
            _collect([layer], canvas, _Projector(canvas, z, x, y, layer.extent), found)
    if not any_tile:
        return Streets([], [])
    zoom = style_zoom(canvas)
    return Streets(_shapes(found, zoom), _labels(found, canvas, zoom))
