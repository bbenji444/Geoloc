"""Las calles que viajan dentro del reporte HTML: un recorte del mapa base (ADR-0005, punto 7).

Benji, 02/12/2026: el HTML descargado «no me está cargando el mapa». Desde
entonces las calles van dentro del archivo, para que se vean con doble clic
(``file://``), en la pestaña que abre la app y sin red. Hasta el 03/12/2026
eran teselas raster bajadas de OpenStreetMap, cuya política no permite
usarlas sin conexión. Ahora son las **teselas vectoriales del mapa base del
sistema** (``basemap.py``): se leen del archivo ``.pmtiles`` en el servidor,
no se baja nada de internet, y MapLibre las dibuja con el mismo estilo,
colores y letras que el globo.

- Qué teselas, por prioridad, hasta ``MAX_EMBEDDED_BYTES`` (gzip, como vienen
  en el archivo) y ``MAX_EMBEDDED_TILES``:

  1. **contexto**: toda la zona con margen, desde ``CONTEXT_LEVELS`` zooms
     antes del encuadre hasta el encuadre (la bajada de entrada y la vista
     general);
  2. **detalle**: alrededor de cada sitio, del encuadre al zoom 14 (el más
     cerrado del mapa base), hasta ``DETAIL_RADIUS_TILES`` teselas de
     distancia medidas en teselas de cada zoom (lo mismo en pantalla), de lo
     más cercano a lo más lejano.

  MapLibre amplía las del zoom 14 hasta el zoom de calle (la cámara que sigue
  al marcador llega a 15.5): al ser vectoriales, las calles y sus nombres se
  ven nítidos.
- Las **letras**: de cada tesela se leen los nombres que el estilo escribe
  en el mapa (``basemap.label_keys``) y solo van los bloques de glifos que
  hacen falta (0-255 siempre: todo el español). Los **íconos** del mapa
  oscuro van completos (unos 50 KB).
- Fuera de lo que trae el archivo el mapa queda en el fondo oscuro de la
  escena; con internet, la capa en vivo (``REPORT_LIVE_TILES_URL``) lo
  rellena desde abajo (``interactive.js``).

No hace: no decide cómo se ven las calles (``interactive.js`` con
``templates/basemap-style.json``) ni escribe coordenadas en un log.
"""

import logging
import math
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.adapters.reports.basemap import (
    GLYPH_BLOCK,
    SPRITE_RATIOS,
    Basemap,
    b64,
    basemap_style,
    fontstacks,
    glyph_blocks,
    label_keys,
    tile_fx,
    tile_fy,
    tile_lat,
    tile_lng,
)
from app.adapters.reports.vector_tile import VectorTileError, texts

logger = logging.getLogger(__name__)

# Tope de bytes de teselas (gzip, antes del base64, que suma un tercio): con
# 3.2 MB el HTML no pasa de 8 MB y le quedan ~130 KB a la página (era 3.3;
# el 05/12/2026 los mandos de «Casos» ya no cabían) (MapLibre y su worker ya son 1.6 MB; las
# letras y los íconos, de 0.4 a 1.3 MB en base64 según cuántos bloques de
# letras pidan los nombres; lo revisa test_report_render.py). Una tesela del
# zoom 14 del Centro de la CDMX pesa ~50 KB y una del 12 ~100 KB (medido el
# 03/12/2026): caben unas 50 del zoom 14, más de 100 km² de calle con nombre.
MAX_EMBEDDED_BYTES = 3_200_000
# Tope de teselas: cada una la lee el worker de MapLibre en el navegador.
MAX_EMBEDDED_TILES = 300
# MapLibre dibuja las teselas vectoriales a 512 px: en el zoom z de la
# cámara pide las teselas del zoom z (las raster de 256 px eran z + 1).
VECTOR_TILE_PX = 512
# El encuadre: el zoom más cerrado en el que la zona con margen cabe en este
# ancho y alto (unos 1000 px, la escena en escritorio).
FIT_PX = 1024
# Zooms de contexto antes del encuadre: la bajada de entrada arranca 3.5
# zooms más lejos (interactive.js, INTRO_ZOOM_OUT); uno más de holgura y otro
# para la vista general en el celular, que es más angosto.
CONTEXT_LEVELS = 5
# Hasta cuántas teselas (de 512 px, de su zoom) alrededor de un sitio llega
# el detalle: 1.5 son 768 px hacia cada lado, más que media escena de
# escritorio. Normalmente el tope de bytes corta antes.
DETAIL_RADIUS_TILES = 1.5
# Margen de la zona para medir el encuadre: una cuarta parte de su ancho por
# lado, y al menos 1 km (una sola consulta también lleva calles alrededor).
PAD_SHARE = 0.25
MIN_PAD_M = 1000.0
# El contexto cubre más: la vista general (fitBounds con margen y el HUD
# encima) enseña cerca del doble de ancho que los puntos; con 0.75 por lado
# las orillas de esa vista no quedan vacías (revisado en Chrome el
# 02/12/2026 con la carpeta de ejemplo).
CONTEXT_PAD_SHARE = 0.75
CONTEXT_MIN_PAD_M = 2000.0
METERS_PER_DEGREE_LAT = 111_320.0
# Cerca de los polos la longitud se estira sin fin: este piso del coseno
# (latitud ~89.4°) evita dividir entre cero.
MIN_COS_LAT = 0.01
# Capas cuyos nombres se escriben en el mapa (para elegir los glifos).
LABEL_LAYERS = frozenset({"roads", "places", "pois", "water", "earth", "buildings"})
# La variante del mapa base del reporte: la del globo de noche.
FLAVOR = "dark"


@dataclass(frozen=True, slots=True)
class EmbeddedBasemap:
    """El recorte del mapa base que va dentro del HTML.

    Attributes:
        tiles: ``"z/x/y"`` → la tesela vectorial en base64 (gzip si ``gzip``).
        gzip: Si las teselas van en gzip (la página las abre con
            ``DecompressionStream``).
        min_zoom: El zoom más abierto que trae.
        max_zoom: El más cerrado (14).
        bounds: Las orillas de lo que cubre, ``(oeste, sur, este, norte)``.
        size_bytes: Lo que pesan las teselas, antes del base64.
        glyphs: ``"letra/inicio-fin"`` → el bloque de glifos en base64.
        sprites: Proporción («1», «2») → ``{"index": …, "image": base64}``.
    """

    tiles: dict[str, str]
    gzip: bool
    min_zoom: int
    max_zoom: int
    bounds: tuple[float, float, float, float]
    size_bytes: int
    glyphs: dict[str, str] = field(default_factory=dict)
    sprites: dict[str, dict[str, Any]] = field(default_factory=dict)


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


def _clamp(value: int, zoom: int) -> int:
    return max(0, min((1 << zoom) - 1, value))


def _area(bounds: tuple[float, float, float, float], zoom: int) -> list[tuple[int, int, int]]:
    west, south, east, north = bounds
    x0 = _clamp(math.floor(tile_fx(west, zoom)), zoom)
    x1 = _clamp(math.floor(tile_fx(east, zoom)), zoom)
    y0 = _clamp(math.floor(tile_fy(north, zoom)), zoom)
    y1 = _clamp(math.floor(tile_fy(south, zoom)), zoom)
    return [(zoom, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]


def fit_zoom(bounds: tuple[float, float, float, float], max_zoom: int, min_zoom: int = 0) -> int:
    """El zoom más cerrado en que la zona cabe en ``FIT_PX`` de ancho y de alto.

    Args:
        bounds: ``(oeste, sur, este, norte)`` en grados.
        max_zoom: El zoom más cerrado del mapa base.
        min_zoom: El más abierto.

    Returns:
        El zoom de cámara (y de teselas vectoriales) del encuadre.

    Example:
        En la Ciudad de México una tesela de 512 px del zoom 14 mide 2.3 km:
        una zona de 3 km mide ~670 px y devuelve 14; una de 6 km mide
        ~1330 px en el 14 y ~670 en el 13: devuelve 13.
    """
    west, south, east, north = bounds
    zoom = min_zoom
    while zoom < max_zoom:
        nxt = zoom + 1
        width = (tile_fx(east, nxt) - tile_fx(west, nxt)) * VECTOR_TILE_PX
        height = (tile_fy(south, nxt) - tile_fy(north, nxt)) * VECTOR_TILE_PX
        if max(width, height) > FIT_PX:
            break
        zoom = nxt
    return zoom


def wanted_tiles(
    points: Sequence[tuple[float, float]], max_zoom: int, min_zoom: int = 0
) -> list[tuple[int, int, int]]:
    """Las teselas que convendría llevar, de la más a la menos importante.

    Args:
        points: ``(lat, lng)`` de cada consulta con ubicación (al menos una).
        max_zoom: El zoom más cerrado del mapa base.
        min_zoom: El más abierto.

    Returns:
        ``(z, x, y)`` sin repetir: primero el contexto (zona completa, del
        zoom más abierto al encuadre) y luego el detalle de todos los zooms
        revuelto, de lo más cercano a un sitio a lo más lejano (en teselas de
        su zoom, o sea en pantalla); a la misma distancia, el zoom menor
        primero porque cubre más calle.
    """
    fit = fit_zoom(padded_bounds(points), max_zoom, min_zoom)
    context = padded_bounds(points, CONTEXT_PAD_SHARE, CONTEXT_MIN_PAD_M)
    ordered: list[tuple[int, int, int]] = []
    seen: set[tuple[int, int, int]] = set()

    def add(keys: Iterable[tuple[int, int, int]]) -> None:
        for key in keys:
            if key not in seen:
                seen.add(key)
                ordered.append(key)

    for zoom in range(max(min_zoom, fit - CONTEXT_LEVELS), fit + 1):
        add(_area(context, zoom))
    sites = sorted(set(points))
    detail: list[tuple[float, int, int, int]] = []
    for zoom in range(fit + 1, max_zoom + 1):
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
    reach = math.ceil(DETAIL_RADIUS_TILES)
    near: dict[tuple[int, int], float] = {}
    for lat, lng in sites:
        fx, fy = tile_fx(lng, zoom), tile_fy(lat, zoom)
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


def _glyphs(basemap: Basemap, names: set[str]) -> dict[str, str]:
    style = basemap_style()
    found: dict[str, str] = {}
    for stack in sorted(fontstacks(style)):
        for start in glyph_blocks(names):
            content = basemap.glyphs(stack, start)
            if content is not None:
                found[f"{stack}/{start}-{start + GLYPH_BLOCK - 1}"] = b64(content)
    return found


def _sprites(basemap: Basemap) -> dict[str, dict[str, Any]]:
    sprites: dict[str, dict[str, Any]] = {}
    for ratio in SPRITE_RATIOS:
        sprite = basemap.sprite(FLAVOR, ratio)
        if sprite is not None:
            sprites[str(ratio)] = {"index": sprite.index, "image": b64(sprite.image)}
    return sprites


def embed_basemap(points: Sequence[tuple[float, float]], basemap: Basemap) -> EmbeddedBasemap:
    """Recorta del mapa base lo que necesita el HTML: teselas, letras e íconos.

    Args:
        points: ``(lat, lng)`` de cada consulta con ubicación; sin puntos no
            van teselas, pero sí las letras y los íconos (la capa en vivo
            también los usa).
        basemap: El mapa base abierto.

    Returns:
        El recorte. ``tiles`` vacío si no hay puntos o la zona cae fuera del
        mapa base (el mapa queda en el fondo oscuro, o con la capa en vivo).
    """
    keys = label_keys(basemap_style())
    wanted = wanted_tiles(points, basemap.max_zoom, basemap.min_zoom) if points else []
    kept: dict[tuple[int, int, int], bytes] = {}
    names: set[str] = set()
    total = 0
    for z, x, y in wanted:
        stored = basemap.tile(z, x, y)
        if stored is None:
            continue
        if len(kept) >= MAX_EMBEDDED_TILES or total + len(stored) > MAX_EMBEDDED_BYTES:
            break
        kept[(z, x, y)] = stored
        total += len(stored)
        raw = basemap.raw_tile(z, x, y)
        if raw is not None:
            try:
                names |= texts(raw, keys)
            except VectorTileError as error:
                logger.warning("report.basemap_tile_error", extra={"error": str(error)})
    if wanted and len(kept) < len(wanted):
        logger.info(
            "report.embedded_tiles_partial", extra={"wanted": len(wanted), "kept": len(kept)}
        )
    bounds = basemap.bounds
    min_zoom = max_zoom = basemap.min_zoom
    if kept:
        zooms = [z for z, _, _ in kept]
        min_zoom, max_zoom = min(zooms), max(zooms)
        # Lo que cubren todas juntas: fuera de esto MapLibre ni las pide.
        bounds = (
            min(tile_lng(x, z) for z, x, _ in kept),
            min(tile_lat(y + 1, z) for z, _, y in kept),
            max(tile_lng(x + 1, z) for z, x, _ in kept),
            max(tile_lat(y, z) for z, _, y in kept),
        )
    return EmbeddedBasemap(
        tiles={f"{z}/{x}/{y}": b64(content) for (z, x, y), content in kept.items()},
        gzip=basemap.gzip,
        min_zoom=min_zoom,
        max_zoom=max_zoom,
        bounds=bounds,
        size_bytes=total,
        glyphs=_glyphs(basemap, names),
        sprites=_sprites(basemap),
    )
