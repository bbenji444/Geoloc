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

También dibuja el **mapa de calor** del PDF (``heat_svg``, «¿Dónde pasó más
tiempo?»): sobre las mismas calles y con el mismo encuadre, una mancha por
sitio (``dwell.py``) que se calienta hacia el centro con la rampa
``HEAT_RAMP`` (la misma del HTML), más grande y más caliente mientras más
tiempo pasó ahí.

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
from app.adapters.reports.dwell import HEAT_LEGEND, HEAT_RAMP, TOP_PLACES, Place, heat_weight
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
# Colores del plano: los del trayecto de «Casos» (frontend/src/styles/
# casos.css y hud.css). Fondo de la escena (#02070b), la línea cian del HUD
# (--hud-cyan-line, cian al 14 % sobre el fondo), el gris de los rótulos
# (--hud-muted) y el cian de Oráculo en el marco, la escala y el norte (antes
# dorado; Benji, 02/12/2026: «el dorado no me gusta»).
BACKGROUND = "#02070b"
GRID = "#02232d"
GRID_LABEL = "#809699"
FRAME = "#00d2ff"
# Sobre las calles, la cuadrícula se atenúa (si no, se confunde con ellas).
GRID_OVER_STREETS_OPACITY = 0.35
# El crédito de las calles: lo pide la licencia de OpenStreetMap (ODbL).
STREETS_CREDIT = "© OpenStreetMap"

# El mapa de calor: la rampa y el peso son los de ``dwell.py`` (los mismos
# del HTML y de «Casos»). El radio de una mancha en el lienzo va del sitio
# de peso casi 0 al de peso 1 (3 h o más). Crece con la raíz del peso (el
# área es la que crece en proporción).
HEAT_MIN_RADIUS = 26
HEAT_MAX_RADIUS = 92
# Velo oscuro sobre las calles claras de OSM: sin él, el cian y el ámbar de
# las manchas se pierden en el fondo blanco de la tesela.
HEAT_VEIL_OPACITY = 0.55
# La mancha son aros concéntricos translúcidos, del borde (frío) al centro
# (del color de su tiempo). WeasyPrint no pinta ``radialGradient`` (probado
# el 02/12/2026 con su versión del uv.lock: el círculo sale vacío), y los
# aros se ven igual en cualquier visor. Con 14 aros al 13 % el centro queda
# al ~85 % y el paso entre aros no se nota a la escala del PDF.
HEAT_RINGS = 14
HEAT_RING_OPACITY = 0.13
# La leyenda «menos — más tiempo» con sus horas, abajo a la derecha, en
# tantos tramos.
LEGEND_WIDTH = 220
LEGEND_HEIGHT = 8
LEGEND_STEPS = 44
_HEX_BASE = 16
_RGB_MAX = 255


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


@dataclass(frozen=True, slots=True)
class _Base:
    """Lo que comparten el mapa del trayecto y el de calor."""

    # Fondo y calles (abajo de todo).
    under: list[str]
    # Cuadrícula, escala y crédito de las calles.
    grid: list[str]
    # Coordenadas de las esquinas, norte y marco (arriba de todo).
    over: list[str]
    has_streets: bool


def _base(projection: _Projection, tiles: TileFetcher | None) -> _Base:
    streets = _streets(projection, tiles)
    grid = _grid(projection)
    if streets:
        grid = [f'<g opacity="{GRID_OVER_STREETS_OPACITY}">', *grid[:-1], "</g>", grid[-1]]
        grid.append(
            f'<text x="{SVG_WIDTH - 10}" y="{SVG_HEIGHT - 24}" text-anchor="end" '
            f'font-size="10" fill="{GRID_LABEL}">{STREETS_CREDIT}</text>'
        )
    return _Base(
        under=[f'<rect width="{SVG_WIDTH}" height="{SVG_HEIGHT}" fill="{BACKGROUND}"/>', *streets],
        grid=grid,
        over=[
            *_corners(projection),
            _north(),
            f'<rect x="1" y="1" width="{SVG_WIDTH - 2}" height="{SVG_HEIGHT - 2}" fill="none" '
            f'stroke="{FRAME}" stroke-opacity="0.55" stroke-width="2"/>',
        ],
        has_streets=bool(streets),
    )


def _svg(body: list[str], css_class: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SVG_WIDTH} {SVG_HEIGHT}" '
        f'width="{SVG_WIDTH}" height="{SVG_HEIGHT}" class="{css_class}" '
        'font-family="Barlow Reporte, Noto Sans Reporte, sans-serif">'
        f"{''.join(body)}</svg>"
    )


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
    base = _base(projection, tiles)
    return _svg([*base.under, *base.grid, *rings, *routes, *dots, *base.over], "track-map")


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
    """El color de la rampa ``dwell.HEAT_RAMP`` para un peso.

    Args:
        weight: El peso del sitio (``dwell.heat_weight``): de 0 a 1 (3 h o
            más); fuera de ese rango se recorta.

    Returns:
        El color en ``#rrggbb``, mezclado entre los dos pasos de la rampa
        que lo rodean.

    Example:
        >>> heat_color(1.0)
        '#ff3333'
    """
    return _ramp_at(weight)[0]


def heat_opacity(weight: float) -> float:
    """La opacidad de la rampa para un peso: casi nada con minutos, casi toda con horas.

    Args:
        weight: El peso del sitio, de 0 a 1.

    Returns:
        La opacidad mezclada entre los dos pasos que lo rodean.
    """
    return _ramp_at(weight)[1]


def _legend() -> str:
    x = SVG_WIDTH - LEGEND_WIDTH - 24
    y = SVG_HEIGHT - 58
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
        f'text-anchor="{"end" if weight >= 1 else "middle"}" font-size="10" '
        f'fill="{GRID_LABEL}">{label}</text>'
        for weight, label in HEAT_LEGEND
    )
    return (
        f'<rect x="{x - 12}" y="{y - 22}" width="{LEGEND_WIDTH + 24}" height="56" rx="4" '
        f'fill="{BACKGROUND}" fill-opacity="0.82" stroke="{FRAME}" stroke-opacity="0.3"/>'
        f"{bar}{ticks}"
        f'<text x="{x}" y="{y - 7}" font-size="11" fill="{GRID_LABEL}">Menos tiempo</text>'
        f'<text x="{x + LEGEND_WIDTH}" y="{y - 7}" text-anchor="end" font-size="11" '
        f'fill="{GRID_LABEL}">Más tiempo</text>'
    )


def heat_svg(
    views: Sequence[NumberView],
    ranked: Sequence[Place],
    tiles: TileFetcher | None = None,
) -> str | None:
    """El mapa de calor: dónde pasó más tiempo cada número (``dwell.py``).

    Mismo encuadre y mismas calles que ``track_svg``. Cada sitio es una
    mancha de aros que se calientan hacia el centro: su tamaño, su color y
    su opacidad dicen cuánto tiempo pasó ahí, en horas de verdad
    (``dwell.heat_weight``: 15 min tenue, 3 h o más rojo), no comparado con
    otro sitio. Donde se enciman dos manchas, se suman. Los primeros
    ``TOP_PLACES`` llevan su lugar (1, 2, 3…) en el color de su número,
    igual que en la tabla de abajo de la figura.

    Args:
        views: Los números (para el encuadre).
        ranked: Los sitios, del de más tiempo al de menos (``dwell.places``).
        tiles: De dónde bajar las calles; sin él, el plano táctico.

    Returns:
        Un ``<svg>`` completo, o ``None`` si no hay sitios con coordenadas.
    """
    projection = _fit(views)
    if projection is None or not ranked:
        return None
    blobs: list[str] = []
    # De la de menos tiempo a la de más: la más caliente queda encima.
    for place in sorted(ranked, key=lambda item: item.hours):
        weight = heat_weight(place.hours)
        x, y = projection.point(place.lat, place.lng)
        radius = HEAT_MIN_RADIUS + (HEAT_MAX_RADIUS - HEAT_MIN_RADIUS) * math.sqrt(weight)
        parts = []
        for ring in range(HEAT_RINGS):
            # Raíz: los aros de adentro son chicos y el marcador del lugar
            # tapa el centro; así el color cálido alcanza a verse alrededor.
            ring_weight = weight * math.sqrt((ring + 1) / HEAT_RINGS)
            # Cada aro lleva la opacidad de la rampa (relativa a la final):
            # un sitio de minutos queda tenue, uno de horas encendido.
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
            f'<g><circle cx="{x:.1f}" cy="{y:.1f}" r="{POINT_RADIUS}" fill="{BACKGROUND}" '
            f'stroke="{place.color}" stroke-width="2.2"/>'
            f'<text x="{x:.1f}" y="{y + 4:.1f}" text-anchor="middle" font-size="11" '
            f'font-weight="700" fill="{place.color}">{rank}</text></g>'
        )
    base = _base(projection, tiles)
    veil = (
        [
            f'<rect width="{SVG_WIDTH}" height="{SVG_HEIGHT}" fill="{BACKGROUND}" '
            f'fill-opacity="{HEAT_VEIL_OPACITY}"/>'
        ]
        if base.has_streets
        else []
    )
    body = [
        *base.under,
        *veil,
        *base.grid,
        *blobs,
        *marks,
        _legend(),
        *base.over,
    ]
    return _svg(body, "track-map heat-map")
