"""Las calles que viajan dentro del reporte HTML (ADR-0005, punto 7).

Benji, 02/12/2026: el HTML descargado «no me está cargando el mapa» en
Chrome. Antes la página pedía las calles a OpenFreeMap al abrirse: sin
internet, en una red que bloquea ese dominio o detrás de una CSP, no había
calles. Ahora la API las baja **al armar el reporte** y las mete en el
archivo, así que el mapa se ve igual con doble clic (``file://``), en la
pestaña que abre la app y sin red.

- Se bajan con el mismo ``basemap.HttpTiles`` del PDF (``REPORT_TILES_URL``,
  OpenStreetMap por omisión, con el User-Agent de la API y su memoria). Desde
  el servidor OSM las sirve; desde el navegador, sin Referer (``file://`` o la
  página con ``no-referrer``), responde la imagen «Access blocked»
  (comprobado el 02/12/2026): por eso la página nunca las pide en vivo.
- Qué teselas, por prioridad, hasta ``MAX_EMBEDDED_TILES`` y
  ``MAX_EMBEDDED_BYTES``:

  1. **contexto**: toda la zona con margen, desde ``CONTEXT_LEVELS`` zooms
     antes del encuadre hasta el encuadre (la bajada de entrada y la vista
     general);
  2. **detalle**: alrededor de cada sitio, en los zooms del encuadre a
     ``DETAIL_MAX_ZOOM`` (la cámara que sigue al marcador), hasta
     ``DETAIL_RADIUS_TILES`` teselas de distancia. La distancia se mide en
     teselas de cada zoom, que es lo que se ve en pantalla: si el tope corta,
     lo nítido llega igual de lejos del sitio en cualquier zoom (antes se
     medía en metros y, al acercarse a un lugar, media pantalla salía
     borrosa).

  Lo que no cupo lo rellena la página ampliando la tesela más cercana de un
  zoom menor (``interactive.js``): se ve borroso, nunca vacío.
- Si el servicio no responde, el reporte sale igual sin calles: el mapa
  queda en el fondo oscuro con los puntos, la ruta y el calor.
- A internet solo sale la zona (qué teselas), sin número ni nombre del caso,
  como ya pasaba con el PDF; quien abre el archivo no se conecta a nadie.
- Riesgo abierto (ADR-0005, punto 7): la política de teselas de OSM no
  permite usarlas sin conexión. Con ``REPORT_TILES_URL`` en otra fuente (o
  un ``TileFetcher`` que lea teselas propias) este módulo no cambia.

No hace: no decide cómo se ven las calles (``interactive.js``) ni escribe
coordenadas en un log.
"""

import base64
import logging
import math
import time
from collections.abc import Callable, Iterable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from app.adapters.reports.basemap import MIN_ZOOM, WORKERS, TileFetcher

logger = logging.getLogger(__name__)

# Tope de teselas y de bytes (antes del base64, que suma un tercio): con 4 MB
# el HTML queda abajo de 8 MB (MapLibre y su worker ya son 1.6 MB). Una tesela
# de OpenStreetMap del Centro de la CDMX pesa 35-45 KB en zoom 8-13 y baja a
# 19 KB en zoom 17 (medido el 02/12/2026 con la carpeta de ejemplo).
MAX_EMBEDDED_TILES = 200
MAX_EMBEDDED_BYTES = 4_000_000
# El encuadre: el zoom más cerrado en el que la zona con margen cabe en 4 × 4
# teselas de 256 px (unos 1000 px, el ancho de la escena en escritorio).
FIT_TILES = 16
# Zooms de contexto antes del encuadre: la bajada de entrada arranca 3.5
# zooms más lejos (interactive.js, INTRO_ZOOM_OUT); uno más de holgura y otro
# para la vista general en el celular, que es más angosto.
CONTEXT_LEVELS = 5
# Hasta dónde llega el detalle: la cámara que sigue al marcador se acerca
# hasta el zoom 15.5 de MapLibre (CHASE_MAX_ZOOM) y una capa raster redondea
# el zoom para elegir teselas, así que ahí pide las del 16. Más cerca (a mano)
# la página amplía las del 16: un poco más suave, pero parejo. Llevar el 17
# costaba la mitad del tope en cuatro calles alrededor de cada sitio.
DETAIL_MAX_ZOOM = 16
# Hasta cuántas teselas (de 256 px, de su zoom) alrededor de un sitio llega
# el detalle: 512 px, más de media escena de escritorio hacia cada lado.
# Normalmente el tope corta antes (ver wanted_tiles).
DETAIL_RADIUS_TILES = 2.0
# Margen de la zona para medir el encuadre: una cuarta parte de su ancho por
# lado, y al menos 1 km (una sola consulta también lleva calles alrededor).
PAD_SHARE = 0.25
MIN_PAD_M = 1000.0
# El contexto cubre más: la vista general (fitBounds con margen y el HUD
# encima) enseña cerca del doble de ancho que los puntos; con 0.75 por lado
# las orillas de esa vista no quedan borrosas (revisado en Chrome el
# 02/12/2026 con la carpeta de ejemplo).
CONTEXT_PAD_SHARE = 0.75
CONTEXT_MIN_PAD_M = 2000.0
METERS_PER_DEGREE_LAT = 111_320.0
# Cerca de los polos la longitud se estira sin fin: este piso del coseno
# (latitud ~89.4°) evita dividir entre cero.
MIN_COS_LAT = 0.01
# Si la API no llega al servicio, no se espera tesela por tesela: se deja de
# pedir al primer bloque vacío o pasado este tiempo en total.
EMBED_DEADLINE_SECONDS = 12.0
# Latitud máxima de la proyección de las teselas (Web Mercator).
MAX_MERCATOR_LAT = 85.0511
# El crédito que pide la licencia de los datos (ODbL), el mismo del PDF.
STREETS_CREDIT = "© colaboradores de OpenStreetMap"


@dataclass(frozen=True, slots=True)
class EmbeddedTiles:
    """Las teselas que van dentro del HTML.

    Attributes:
        tiles: ``"z/x/y"`` → la imagen en base64.
        min_zoom: El zoom más abierto que trae.
        max_zoom: El más cerrado.
        bounds: Las orillas de lo que cubre, ``(oeste, sur, este, norte)``.
        size_bytes: Lo que pesan las imágenes, antes del base64.
    """

    tiles: dict[str, str]
    min_zoom: int
    max_zoom: int
    bounds: tuple[float, float, float, float]
    size_bytes: int


def _tile_fx(lng: float, zoom: int) -> float:
    """La columna de teselas (con fracción) de una longitud."""
    return (lng + 180.0) / 360.0 * (1 << zoom)


def _tile_fy(lat: float, zoom: int) -> float:
    """El renglón de teselas (con fracción) de una latitud (Web Mercator)."""
    rad = math.radians(max(-MAX_MERCATOR_LAT, min(MAX_MERCATOR_LAT, lat)))
    return (1.0 - math.asinh(math.tan(rad)) / math.pi) / 2.0 * (1 << zoom)


def _tile_x(lng: float, zoom: int) -> int:
    return math.floor(_tile_fx(lng, zoom))


def _tile_y(lat: float, zoom: int) -> int:
    return math.floor(_tile_fy(lat, zoom))


def _tile_lng(x: int, zoom: int) -> float:
    return x / (1 << zoom) * 360.0 - 180.0


def _tile_lat(y: int, zoom: int) -> float:
    return math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / (1 << zoom)))))


def _clamp(value: int, zoom: int) -> int:
    return max(0, min((1 << zoom) - 1, value))


def _degrees(meters: float, lat: float) -> tuple[float, float]:
    """Cuántos grados de latitud y de longitud son ``meters`` a esa latitud."""
    cos = max(math.cos(math.radians(lat)), MIN_COS_LAT)
    return meters / METERS_PER_DEGREE_LAT, meters / (METERS_PER_DEGREE_LAT * cos)


def padded_bounds(
    points: Sequence[tuple[float, float]],
    share: float = PAD_SHARE,
    min_pad_m: float = MIN_PAD_M,
) -> tuple[float, float, float, float]:
    """La zona de los puntos con su margen, ``(oeste, sur, este, norte)``.

    Args:
        points: ``(lat, lng)`` de cada consulta con ubicación.
        share: Margen por lado, como parte del ancho (o del alto) de la zona.
        min_pad_m: Margen mínimo por lado, en metros.

    Returns:
        Las orillas en grados.
    """
    lats = [lat for lat, _ in points]
    lngs = [lng for _, lng in points]
    south, north, west, east = min(lats), max(lats), min(lngs), max(lngs)
    min_lat, min_lng = _degrees(min_pad_m, (south + north) / 2.0)
    pad_lat = max((north - south) * share, min_lat)
    pad_lng = max((east - west) * share, min_lng)
    return (west - pad_lng, south - pad_lat, east + pad_lng, north + pad_lat)


def _area(bounds: tuple[float, float, float, float], zoom: int) -> list[tuple[int, int, int]]:
    west, south, east, north = bounds
    x0, x1 = _clamp(_tile_x(west, zoom), zoom), _clamp(_tile_x(east, zoom), zoom)
    y0, y1 = _clamp(_tile_y(north, zoom), zoom), _clamp(_tile_y(south, zoom), zoom)
    return [(zoom, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]


def fit_zoom(bounds: tuple[float, float, float, float]) -> int:
    """El zoom más cerrado en que la zona cabe en ``FIT_TILES`` teselas.

    Args:
        bounds: ``(oeste, sur, este, norte)`` en grados.

    Returns:
        El zoom, entre ``MIN_ZOOM`` y ``DETAIL_MAX_ZOOM``.

    Example:
        Una zona de 3 km de lado en la Ciudad de México ocupa 3 × 3 o 3 × 4
        teselas del zoom 15 (de 1.15 km) y unas 6 × 6 del 16: devuelve 15.
    """
    zoom = MIN_ZOOM
    while zoom < DETAIL_MAX_ZOOM and len(_area(bounds, zoom + 1)) <= FIT_TILES:
        zoom += 1
    return zoom


def wanted_tiles(points: Sequence[tuple[float, float]]) -> list[tuple[int, int, int]]:
    """Las teselas que convendría llevar, de la más a la menos importante.

    Args:
        points: ``(lat, lng)`` de cada consulta con ubicación (al menos una).

    Returns:
        ``(z, x, y)`` sin repetir: primero el contexto (zona completa, del
        zoom más abierto al encuadre) y luego el detalle de todos los zooms
        revuelto, de lo más cercano a un sitio a lo más lejano (en teselas de
        su zoom, o sea en pantalla); a la misma distancia, el zoom menor
        primero porque cubre más calle.
    """
    fit = fit_zoom(padded_bounds(points))
    context = padded_bounds(points, CONTEXT_PAD_SHARE, CONTEXT_MIN_PAD_M)
    ordered: list[tuple[int, int, int]] = []
    seen: set[tuple[int, int, int]] = set()

    def add(keys: Iterable[tuple[int, int, int]]) -> None:
        for key in keys:
            if key not in seen:
                seen.add(key)
                ordered.append(key)

    for zoom in range(max(MIN_ZOOM, fit - CONTEXT_LEVELS), fit + 1):
        add(_area(context, zoom))
    sites = sorted(set(points))
    detail: list[tuple[float, int, int, int]] = []
    for zoom in range(fit + 1, DETAIL_MAX_ZOOM + 1):
        for (x, y), distance in _near_sites(sites, zoom).items():
            detail.append((distance, zoom, x, y))
    detail.sort()
    add((zoom, x, y) for _, zoom, x, y in detail)
    return ordered


def _near_sites(sites: Sequence[tuple[float, float]], zoom: int) -> dict[tuple[int, int], float]:
    """Las teselas de un zoom a ``DETAIL_RADIUS_TILES`` o menos de algún sitio.

    Args:
        sites: ``(lat, lng)`` sin repetir.
        zoom: El zoom de las teselas.

    Returns:
        ``(x, y)`` → distancia, en teselas, del sitio más cercano a la orilla
        más cercana de la tesela (0 si el sitio cae adentro).
    """
    last = (1 << zoom) - 1
    near: dict[tuple[int, int], float] = {}
    for lat, lng in sites:
        fx, fy = _tile_fx(lng, zoom), _tile_fy(lat, zoom)
        reach = math.ceil(DETAIL_RADIUS_TILES)
        for x in range(max(0, math.floor(fx) - reach), min(last, math.floor(fx) + reach) + 1):
            for y in range(max(0, math.floor(fy) - reach), min(last, math.floor(fy) + reach) + 1):
                # Del sitio a la orilla más cercana de la tesela, no a su centro:
                # la tesela se necesita en cuanto su orilla entra en pantalla.
                gap_x = max(x - fx, 0.0, fx - x - 1)
                gap_y = max(y - fy, 0.0, fy - y - 1)
                distance = math.hypot(gap_x, gap_y)
                if distance <= DETAIL_RADIUS_TILES and distance < near.get((x, y), math.inf):
                    near[(x, y)] = distance
    return near


def embed_tiles(
    points: Sequence[tuple[float, float]],
    fetch: TileFetcher,
    clock: Callable[[], float] | None = None,
) -> EmbeddedTiles | None:
    """Baja las teselas de la zona del reporte para meterlas en el HTML.

    Args:
        points: ``(lat, lng)`` de cada consulta con ubicación.
        fetch: Quién baja cada tesela (``HttpTiles`` o un falso en pruebas).
        clock: Segundos que van (``time.monotonic`` si no se da), para el
            tiempo máximo ``EMBED_DEADLINE_SECONDS``.

    Returns:
        Las teselas, o ``None`` si no hay puntos o no llegó ninguna (el mapa
        queda en el fondo oscuro).
    """
    if not points:
        return None
    now = clock or time.monotonic
    started = now()
    wanted = wanted_tiles(points)
    kept: dict[tuple[int, int, int], bytes] = {}
    total = 0
    full = False
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        for start in range(0, len(wanted), WORKERS):
            if full or now() - started > EMBED_DEADLINE_SECONDS:
                break
            block = wanted[start : start + WORKERS]
            images = list(pool.map(lambda key: fetch(*key), block))
            if not any(images) and not kept:
                # El primer bloque no llegó: sin conexión al servicio.
                break
            for key, image in zip(block, images, strict=True):
                if image is None:
                    continue
                if len(kept) >= MAX_EMBEDDED_TILES or total + len(image) > MAX_EMBEDDED_BYTES:
                    full = True
                    break
                kept[key] = image
                total += len(image)
    if not kept:
        logger.warning("report.embedded_tiles_empty", extra={"wanted": len(wanted)})
        return None
    if len(kept) < len(wanted):
        logger.info(
            "report.embedded_tiles_partial", extra={"wanted": len(wanted), "kept": len(kept)}
        )
    zooms = [z for z, _, _ in kept]
    low = min(zooms)
    area = [(x, y) for z, x, y in kept if z == low]
    bounds = (
        _tile_lng(min(x for x, _ in area), low),
        _tile_lat(max(y for _, y in area) + 1, low),
        _tile_lng(max(x for x, _ in area) + 1, low),
        _tile_lat(min(y for _, y in area), low),
    )
    return EmbeddedTiles(
        tiles={
            f"{z}/{x}/{y}": base64.b64encode(image).decode("ascii")
            for (z, x, y), image in kept.items()
        },
        min_zoom=low,
        max_zoom=max(zooms),
        bounds=bounds,
        size_bytes=total,
    )
