"""Las calles de fondo del mapa del PDF: teselas de internet (ADR-0005).

Benji, 02/12/2026: en el PDF «no se les ve el mapa». El plano táctico
(``track_map.py``) solo tenía la cuadrícula en metros; ahora, debajo de la
ruta, van las calles de un servicio público de teselas raster (por omisión
las de OpenStreetMap), igual que el HTML interactivo usa las de OpenFreeMap.

- La API baja las teselas al armar el PDF (WeasyPrint no sale a internet: le
  llegan ya como ``data:``). Se piden en paralelo, con tiempo de espera, y
  se guardan en memoria para no repetirlas.
- Si no hay internet o el servicio no responde, el PDF sale igual con el
  plano táctico de siempre: nunca falla por las calles.
- A internet sale solo qué teselas (zona del mapa) se piden, sin número ni
  nombre del caso; es lo mismo que ya sale desde el HTML interactivo.

No hace: no proyecta la ruta ni dibuja nada más que las teselas
(``track_map.py``), y nunca escribe coordenadas en un log.
"""

import base64
import logging
import math
import threading
from collections import OrderedDict
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import httpx2

logger = logging.getLogger(__name__)

# Las teselas del estándar «slippy map» miden 256 px.
TILE_SIZE_PX = 256
# Pixeles de tesela por unidad del lienzo: un poco más de uno para que las
# calles se lean nítidas al imprimir el PDF.
PRINT_DENSITY = 1.5
# Zooms que tiene cualquier servicio de teselas (OSM llega a 19).
MIN_ZOOM = 1
MAX_ZOOM = 18
# Tope de teselas por mapa (un lienzo de 1000 × 560 a 1.5 pide unas 40).
MAX_TILES = 64
# Teselas en paralelo y en memoria (unas 25 KB cada una: ~12 MB de tope).
WORKERS = 8
CACHE_TILES = 512


@dataclass(frozen=True, slots=True)
class Canvas:
    """El lienzo y cómo se pasa de grados a sus unidades."""

    width: float
    height: float
    # (lat, lng) → (x, y) en el lienzo.
    to_canvas: Callable[[float, float], tuple[float, float]]
    # Las orillas del lienzo en grados.
    north: float
    south: float
    west: float
    east: float


class HttpTiles:
    """Baja teselas raster de una plantilla ``{z}/{x}/{y}`` y las recuerda."""

    def __init__(self, url_template: str, user_agent: str, timeout_seconds: float) -> None:
        """Prepara el cliente HTTP (uno para todos los PDF).

        Args:
            url_template: Dirección con ``{z}``, ``{x}`` y ``{y}``.
            user_agent: Cómo se presenta la API (lo pide la política de OSM).
            timeout_seconds: Espera máxima por tesela.
        """
        self._template = url_template
        self._client = httpx2.Client(
            timeout=httpx2.Timeout(timeout_seconds),
            headers={"User-Agent": user_agent},
            follow_redirects=True,
        )
        self._cache: OrderedDict[tuple[int, int, int], bytes] = OrderedDict()
        self._lock = threading.Lock()

    def __call__(self, z: int, x: int, y: int) -> bytes | None:
        """La tesela en PNG, o ``None`` si no se pudo bajar."""
        key = (z, x, y)
        with self._lock:
            cached = self._cache.get(key)
            if cached is not None:
                self._cache.move_to_end(key)
                return cached
        try:
            response = self._client.get(self._template.format(z=z, x=x, y=y))
        except (httpx2.TimeoutException, httpx2.TransportError):
            return None
        if response.status_code != httpx2.codes.OK or not response.content:
            return None
        with self._lock:
            self._cache[key] = response.content
            while len(self._cache) > CACHE_TILES:
                self._cache.popitem(last=False)
        return response.content


TileFetcher = Callable[[int, int, int], bytes | None]


def _tile_x(lng: float, zoom: int) -> float:
    return (lng + 180.0) / 360.0 * (1 << zoom)


def _tile_y(lat: float, zoom: int) -> float:
    rad = math.radians(lat)
    return (1.0 - math.asinh(math.tan(rad)) / math.pi) / 2.0 * (1 << zoom)


def _tile_lng(x: float, zoom: int) -> float:
    return x / (1 << zoom) * 360.0 - 180.0


def _tile_lat(y: float, zoom: int) -> float:
    return math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / (1 << zoom)))))


def zoom_for(canvas: Canvas) -> int:
    """El zoom de teselas que da ``PRINT_DENSITY`` pixeles por unidad del lienzo.

    Example:
        Un lienzo de 1000 de ancho sobre 0.05° de longitud: zoom 15.
    """
    span = max(canvas.east - canvas.west, 1e-9)
    wanted = canvas.width * PRINT_DENSITY * 360.0 / (span * TILE_SIZE_PX)
    zoom = round(math.log2(wanted))
    return max(MIN_ZOOM, min(MAX_ZOOM, zoom))


def basemap_images(canvas: Canvas, fetch: TileFetcher) -> list[str]:
    """Las teselas que cubren el lienzo, como ``<image>`` de SVG.

    Args:
        canvas: El lienzo con sus orillas en grados.
        fetch: Quién baja cada tesela (``HttpTiles`` o un falso en pruebas).

    Returns:
        Un ``<image>`` por tesela bajada; vacío si no llegó ninguna (el mapa
        queda como plano táctico).
    """
    zoom = zoom_for(canvas)
    x0, x1 = math.floor(_tile_x(canvas.west, zoom)), math.floor(_tile_x(canvas.east, zoom))
    y0, y1 = math.floor(_tile_y(canvas.north, zoom)), math.floor(_tile_y(canvas.south, zoom))
    # Con un zoom muy cerrado (casi nunca), uno más abierto cabe en el tope.
    while (x1 - x0 + 1) * (y1 - y0 + 1) > MAX_TILES and zoom > MIN_ZOOM:
        zoom -= 1
        x0, x1 = math.floor(_tile_x(canvas.west, zoom)), math.floor(_tile_x(canvas.east, zoom))
        y0, y1 = math.floor(_tile_y(canvas.north, zoom)), math.floor(_tile_y(canvas.south, zoom))
    last = (1 << zoom) - 1
    keys = [
        (zoom, x, y)
        for x in range(max(x0, 0), min(x1, last) + 1)
        for y in range(max(y0, 0), min(y1, last) + 1)
    ]
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        tiles = list(pool.map(lambda key: fetch(*key), keys))
    images: list[str] = []
    for (z, x, y), png in zip(keys, tiles, strict=True):
        if png is None:
            continue
        left, top = canvas.to_canvas(_tile_lat(y, z), _tile_lng(x, z))
        right, bottom = canvas.to_canvas(_tile_lat(y + 1, z), _tile_lng(x + 1, z))
        href = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
        # Medio pixel de más por lado: sin él, entre teselas se ve una raya.
        images.append(
            f'<image href="{href}" x="{left - 0.5:.2f}" y="{top - 0.5:.2f}" '
            f'width="{right - left + 1:.2f}" height="{bottom - top + 1:.2f}" '
            'preserveAspectRatio="none"/>'
        )
    missing = len(keys) - len(images)
    if missing:
        logger.warning("report.basemap_incomplete", extra={"tiles": len(keys), "missing": missing})
    return images
