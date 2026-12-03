"""El mapa fijo del trayecto para el PDF, en SVG y sin servidor (ADR-0005).

El monitor dibuja su mapa con PostGIS (``static_map.py``); este módulo no
tiene PostGIS ni puede pedir teselas desde WeasyPrint. Así que el mapa es un
**plano táctico** en el estilo del HUD:

- fondo oscuro con una cuadrícula en metros y su escala («500 m»);
- el norte arriba a la derecha y las coordenadas de las esquinas;
- el radio de cobertura de cada antena (relleno tenue y borde punteado);
- la ruta de cada número en su color, con una flecha a la mitad de cada
  tramo que dice hacia dónde fue;
- cada consulta con su etiqueta («A3»);
- abajo de todo, las calles (``basemap.py``) si hay de dónde bajarlas
  (Benji, 02/12/2026: «no se les ve el mapa»); sin internet, el plano solo.

La proyección es equirectangular local (metros alrededor del centro): en las
distancias de un caso (calles, una ciudad, un estado) la deformación no se
nota. Todo el texto que entra al SVG son etiquetas y cifras armadas aquí.

No hace: no decide qué puntos van (``view.py``) ni baja las calles
(``basemap.py``).
"""

import itertools
import math
from collections.abc import Sequence
from dataclasses import dataclass

from app.adapters.reports.basemap import Canvas, TileFetcher, basemap_images
from app.adapters.reports.labels import distance_text
from app.adapters.reports.view import NumberView

# Lienzo de referencia; el PDF lo escala al ancho de la página.
SVG_WIDTH = 1000
SVG_HEIGHT = 560
# Margen para que las etiquetas y los radios de la orilla no se corten.
PADDING = 56
# Metros por grado de latitud (promedio; suficiente para una escala visual).
METERS_PER_DEGREE = 111_320.0
# Un caso con un solo punto o con puntos encimados se ve con este ancho
# mínimo: el barrio alrededor de la antena.
MIN_SPAN_M = 1200.0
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
# Tamaño de los puntos y de la flecha del tramo, en unidades del lienzo.
POINT_RADIUS = 9
ARROW_SIZE = 7
# Un radio de cobertura más grande que esto veces el tamaño del trayecto no
# se usa para encuadrar: una antena rural de 20 km encogería todo el caso.
MAX_RADIUS_FOR_FIT = 1.5
# Colores del plano (los del HUD del proyecto).
BACKGROUND = "#06121c"
GRID = "#0f2a3a"
GRID_LABEL = "#4b7184"
FRAME = "#e3c779"
# Sobre las calles, la cuadrícula se atenúa (si no, se confunde con ellas).
GRID_OVER_STREETS_OPACITY = 0.35
# El crédito de las calles: lo pide la licencia de OpenStreetMap (ODbL).
STREETS_CREDIT = "© OpenStreetMap"


@dataclass(frozen=True, slots=True)
class _Projected:
    x: float
    y: float
    radius: float | None


class _Projection:
    """Grados a unidades del lienzo, centrada en el trayecto."""

    def __init__(self, lat0: float, lng0: float, scale: float, cx: float, cy: float) -> None:
        self.lat0 = lat0
        self.lng0 = lng0
        self.k_lng = math.cos(math.radians(lat0)) * METERS_PER_DEGREE
        self.scale = scale
        self.cx = cx
        self.cy = cy

    def meters(self, lat: float, lng: float) -> tuple[float, float]:
        return (lng - self.lng0) * self.k_lng, (lat - self.lat0) * METERS_PER_DEGREE

    def point(self, lat: float, lng: float) -> tuple[float, float]:
        mx, my = self.meters(lat, lng)
        return SVG_WIDTH / 2 + (mx - self.cx) * self.scale, SVG_HEIGHT / 2 - (
            my - self.cy
        ) * self.scale

    def lat_lng(self, x: float, y: float) -> tuple[float, float]:
        mx = (x - SVG_WIDTH / 2) / self.scale + self.cx
        my = (SVG_HEIGHT / 2 - y) / self.scale + self.cy
        return self.lat0 + my / METERS_PER_DEGREE, self.lng0 + mx / self.k_lng


def nice_step(span_m: float, lines: int = TARGET_GRID_LINES) -> int:
    """La escala redonda más cercana para ``lines`` líneas en ``span_m`` metros.

    Example:
        >>> nice_step(3500)
        500
    """
    wanted = span_m / lines
    return min(NICE_STEPS_M, key=lambda step: abs(math.log(step / wanted)))


def _fit(views: Sequence[NumberView]) -> _Projection | None:
    coords = [
        (stop.point.lat, stop.point.lng, stop.point.radius_m)
        for view in views
        for stop in view.located
        if stop.point.lat is not None and stop.point.lng is not None
    ]
    if not coords:
        return None
    lat0 = sum(lat for lat, _, _ in coords) / len(coords)
    lng0 = sum(lng for _, lng, _ in coords) / len(coords)
    probe = _Projection(lat0, lng0, 1.0, 0.0, 0.0)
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
    scale = min((SVG_WIDTH - 2 * PADDING) / width, (SVG_HEIGHT - 2 * PADDING) / height)
    return _Projection(lat0, lng0, scale, (min_x + max_x) / 2, (min_y + max_y) / 2)


def _grid(projection: _Projection) -> list[str]:
    span_m = SVG_WIDTH / projection.scale
    step = nice_step(span_m)
    left_m = projection.cx - (SVG_WIDTH / 2) / projection.scale
    bottom_m = projection.cy - (SVG_HEIGHT / 2) / projection.scale
    parts: list[str] = []
    start_x = math.floor(left_m / step) * step
    x_m = start_x
    while x_m <= left_m + span_m:
        x = SVG_WIDTH / 2 + (x_m - projection.cx) * projection.scale
        parts.append(
            f'<line x1="{x:.1f}" y1="0" x2="{x:.1f}" y2="{SVG_HEIGHT}" stroke="{GRID}" '
            'stroke-width="1"/>'
        )
        x_m += step
    span_y = SVG_HEIGHT / projection.scale
    y_m = math.floor(bottom_m / step) * step
    while y_m <= bottom_m + span_y:
        y = SVG_HEIGHT / 2 - (y_m - projection.cy) * projection.scale
        parts.append(
            f'<line x1="0" y1="{y:.1f}" x2="{SVG_WIDTH}" y2="{y:.1f}" stroke="{GRID}" '
            'stroke-width="1"/>'
        )
        y_m += step
    # La barra de escala abajo a la izquierda: un tramo de la cuadrícula.
    bar = step * projection.scale
    base_y = SVG_HEIGHT - 22
    parts.append(
        f'<path d="M24 {base_y - 6} V{base_y} H{24 + bar:.1f} V{base_y - 6}" fill="none" '
        f'stroke="{FRAME}" stroke-width="2"/>'
        f'<text x="{24 + bar / 2:.1f}" y="{base_y - 10}" text-anchor="middle" font-size="13" '
        f'fill="{FRAME}">{distance_text(step)}</text>'
    )
    return parts


def _corners(projection: _Projection) -> list[str]:
    top_lat, left_lng = projection.lat_lng(0, 0)
    bottom_lat, right_lng = projection.lat_lng(SVG_WIDTH, SVG_HEIGHT)
    style = f'font-size="11" fill="{GRID_LABEL}"'
    return [
        f'<text x="10" y="18" {style}>{top_lat:.4f}, {left_lng:.4f}</text>',
        f'<text x="{SVG_WIDTH - 10}" y="{SVG_HEIGHT - 8}" text-anchor="end" {style}>'
        f"{bottom_lat:.4f}, {right_lng:.4f}</text>",
    ]


def _north() -> str:
    x, y = SVG_WIDTH - 36, 44
    return (
        f'<g><circle cx="{x}" cy="{y}" r="18" fill="none" stroke="{FRAME}" stroke-opacity="0.5"/>'
        f'<path d="M{x} {y - 14} L{x + 6} {y + 4} L{x} {y} L{x - 6} {y + 4} Z" fill="{FRAME}"/>'
        f'<text x="{x}" y="{y + 32}" text-anchor="middle" font-size="12" font-weight="700" '
        f'fill="{FRAME}">N</text></g>'
    )


def _arrow(x1: float, y1: float, x2: float, y2: float, color: str) -> str:
    length = math.hypot(x2 - x1, y2 - y1)
    if length < ARROW_SIZE * 3:
        # Tramo muy corto: la flecha taparía los puntos.
        return ""
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    angle = math.degrees(math.atan2(y2 - y1, x2 - x1))
    size = ARROW_SIZE
    return (
        f'<path d="M{size} 0 L{-size} {-size * 0.7:.1f} L{-size * 0.4:.1f} 0 '
        f'L{-size} {size * 0.7:.1f} Z" fill="{color}" '
        f'transform="translate({mx:.1f} {my:.1f}) rotate({angle:.1f})"/>'
    )


def _streets(projection: _Projection, tiles: TileFetcher | None) -> list[str]:
    if tiles is None:
        return []
    north, west = projection.lat_lng(0, 0)
    south, east = projection.lat_lng(SVG_WIDTH, SVG_HEIGHT)
    canvas = Canvas(SVG_WIDTH, SVG_HEIGHT, projection.point, north, south, west, east)
    return basemap_images(canvas, tiles)


def track_svg(views: Sequence[NumberView], tiles: TileFetcher | None = None) -> str | None:
    """El mapa del trayecto de todos los números.

    Args:
        views: Los números con su color y sus consultas (``number_views``).
        tiles: De dónde bajar las calles de fondo; sin él (o sin internet),
            solo el plano táctico.

    Returns:
        Un ``<svg>`` completo, o ``None`` si ninguna consulta trae
        coordenadas (la plantilla lo dice con palabras).
    """
    projection = _fit(views)
    if projection is None:
        return None
    rings: list[str] = []
    routes: list[str] = []
    dots: list[str] = []
    for view in views:
        placed: list[_Projected] = []
        for stop in view.located:
            lat, lng = stop.point.lat, stop.point.lng
            if lat is None or lng is None:
                continue
            x, y = projection.point(lat, lng)
            radius = stop.point.radius_m
            r = radius * projection.scale if radius else None
            placed.append(_Projected(x, y, r))
            if r:
                rings.append(
                    f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{view.color}" '
                    f'fill-opacity="0.07" stroke="{view.color}" stroke-opacity="0.45" '
                    'stroke-dasharray="4 4" stroke-width="1"/>'
                )
            dots.append(
                f'<g><circle cx="{x:.1f}" cy="{y:.1f}" r="{POINT_RADIUS + 4}" fill="{view.color}" '
                f'fill-opacity="0.18"/><circle cx="{x:.1f}" cy="{y:.1f}" r="{POINT_RADIUS}" '
                f'fill="{BACKGROUND}" stroke="{view.color}" stroke-width="2.2"/>'
                f'<text x="{x:.1f}" y="{y + 4:.1f}" text-anchor="middle" font-size="10" '
                f'font-weight="700" fill="{view.color}">{stop.tag}</text></g>'
            )
        if len(placed) > 1:
            path = " ".join(
                f"{'M' if index == 0 else 'L'}{item.x:.1f} {item.y:.1f}"
                for index, item in enumerate(placed)
            )
            routes.append(
                f'<path d="{path}" fill="none" stroke="{view.color}" stroke-opacity="0.25" '
                'stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>'
                f'<path d="{path}" fill="none" stroke="{view.color}" stroke-width="2.4" '
                'stroke-linejoin="round" stroke-linecap="round"/>'
            )
            routes.extend(
                _arrow(a.x, a.y, b.x, b.y, view.color) for a, b in itertools.pairwise(placed)
            )
    streets = _streets(projection, tiles)
    grid = _grid(projection)
    if streets:
        grid = [f'<g opacity="{GRID_OVER_STREETS_OPACITY}">', *grid[:-1], "</g>", grid[-1]]
        grid.append(
            f'<text x="{SVG_WIDTH - 10}" y="{SVG_HEIGHT - 24}" text-anchor="end" '
            f'font-size="10" fill="{GRID_LABEL}">{STREETS_CREDIT}</text>'
        )
    body = "".join(
        [
            f'<rect width="{SVG_WIDTH}" height="{SVG_HEIGHT}" fill="{BACKGROUND}"/>',
            *streets,
            *grid,
            *rings,
            *routes,
            *dots,
            *_corners(projection),
            _north(),
            f'<rect x="1" y="1" width="{SVG_WIDTH - 2}" height="{SVG_HEIGHT - 2}" fill="none" '
            f'stroke="{FRAME}" stroke-opacity="0.55" stroke-width="2"/>',
        ]
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SVG_WIDTH} {SVG_HEIGHT}" '
        f'width="{SVG_WIDTH}" height="{SVG_HEIGHT}" class="track-map" '
        'font-family="Barlow Reporte, Noto Sans Reporte, sans-serif">'
        f"{body}</svg>"
    )
