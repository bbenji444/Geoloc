"""El mapa base propio de los reportes: el mismo del globo (ADR-0001 y ADR-0005, punto 7).

Antes las calles de los reportes se bajaban de ``tile.openstreetmap.org`` al
armar cada PDF y cada HTML (hasta 200 teselas por HTML). La política de
OpenStreetMap no permite el uso sin conexión ni bajar teselas que nadie mira
(<https://operations.osmfoundation.org/policies/tiles/>). Desde el 03/12/2026
(Benji: «¿Con el mapa base ya se podría ver bien sin internet? Si sí, con ese
se puede poner mixto») los reportes usan el mapa base que ya tiene el sistema:

- ``basemap_mexico.pmtiles``: teselas vectoriales de Protomaps (datos de
  OpenStreetMap, ODbL) de México, zooms 0 a 14, en la carpeta
  ``REPORT_BASEMAP_DIR`` (por omisión ``geodata/output``, la misma que sirve
  nginx en ``/tiles/`` y que llena ``make geo-copiar``). El zoom 14 trae todas
  las calles con su nombre, colonias, agua y parques; MapLibre lo amplía sin
  perder nitidez hasta el zoom de calle (es vectorial).
- ``basemap-assets/fonts``: las letras (glifos Noto Sans en PBF, OFL) de los
  nombres, por bloques de 256 caracteres.
- ``basemap-assets/sprites/v4``: los íconos del mapa (oscuro y claro).
- ``templates/basemap-style.json``: las capas y colores del globo ya
  resueltos (``scripts/dev/estilo_mapa_reporte.mjs`` los saca de
  ``@protomaps/basemaps``, la misma versión que el frontend).

Leer el archivo no sale a internet: nadie se entera de qué zona se mira.

Lo usan ``embedded_tiles.py`` (las teselas que van dentro del HTML) y
``street_svg.py`` (las calles del PDF).

No hace: no elige qué teselas van (``embedded_tiles.py``) ni dibuja nada.
"""

import base64
import gzip
import json
import logging
import math
import re
import threading
from collections import OrderedDict
from collections.abc import Iterator
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.adapters.reports.pmtiles_file import (
    Compression,
    PMTilesError,
    PMTilesFile,
    TileType,
)
from app.adapters.reports.vector_tile import Layer, VectorTileError, decode

logger = logging.getLogger(__name__)

# Los archivos dentro de REPORT_BASEMAP_DIR (los mismos nombres del monitor y
# de map/style.ts del frontend).
BASEMAP_FILE = "basemap_mexico.pmtiles"
GLYPHS_DIR = Path("basemap-assets") / "fonts"
SPRITES_DIR = Path("basemap-assets") / "sprites" / "v4"
# Las capas y los colores del globo, resueltos a JSON (ver el docstring).
STYLE_FILE = Path(__file__).parent / "templates" / "basemap-style.json"
# El crédito que piden los datos (ODbL) y el mapa base, como en el globo
# (ATTRIBUTION_OSM de map/style.ts, sin enlaces: el reporte no navega).
BASEMAP_CREDIT = "© colaboradores de OpenStreetMap · Protomaps"
# Los glifos de MapLibre vienen en bloques de 256 caracteres («0-255.pbf»).
GLYPH_BLOCK = 256
# El último carácter que puede pedir MapLibre (plano básico de Unicode).
MAX_GLYPH_CODEPOINT = 0xFFFF
# Teselas ya leídas y sin gzip que se guardan en memoria: un PDF dibuja
# varios mapas de la misma zona y reusa las mismas teselas (una del centro
# de la Ciudad de México pesa ~80 KB sin gzip; 96 son ~8 MB de tope).
CACHED_TILES = 96
# Proporciones de pixel de los íconos que trae el mapa base (1× y 2×).
SPRITE_RATIOS = (1, 2)
# Latitud máxima de la proyección de las teselas (Web Mercator).
MAX_MERCATOR_LAT = 85.0511
# Los operadores de las expresiones de MapLibre van en minúsculas y signos
# («get», «case», «<=»); un nombre de letra lleva mayúsculas y espacios.
_OPERATOR = re.compile(r"[a-z0-9_:!<>=+\-*/%^]+")


def tile_fx(lng: float, zoom: int) -> float:
    """La columna de teselas (con fracción) de una longitud."""
    return (lng + 180.0) / 360.0 * (1 << zoom)


def tile_fy(lat: float, zoom: int) -> float:
    """El renglón de teselas (con fracción) de una latitud (Web Mercator)."""
    rad = math.radians(max(-MAX_MERCATOR_LAT, min(MAX_MERCATOR_LAT, lat)))
    return (1.0 - math.asinh(math.tan(rad)) / math.pi) / 2.0 * (1 << zoom)


def tile_lng(x: float, zoom: int) -> float:
    """La longitud de una columna de teselas (con fracción)."""
    return x / (1 << zoom) * 360.0 - 180.0


def tile_lat(y: float, zoom: int) -> float:
    """La latitud de un renglón de teselas (con fracción, Web Mercator)."""
    return math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / (1 << zoom)))))


@lru_cache(maxsize=1)
def basemap_style() -> dict[str, Any]:
    """Las capas y los colores del globo (``templates/basemap-style.json``).

    Returns:
        ``{"package", "lang", "source", "flavors": {"dark", "light"},
        "layers"}``; las capas apuntan a la fuente ``source``.
    """
    data: dict[str, Any] = json.loads(STYLE_FILE.read_text(encoding="utf-8"))
    return data


def _walk(expression: Any) -> Iterator[Any]:
    yield expression
    if isinstance(expression, list):
        for item in expression:
            yield from _walk(item)
    elif isinstance(expression, dict):
        for item in expression.values():
            yield from _walk(item)


def label_keys(style: dict[str, Any]) -> frozenset[str]:
    """Las propiedades de las teselas que se escriben como texto en el mapa.

    Args:
        style: El estilo (``basemap_style``).

    Returns:
        Los nombres de propiedad que aparecen como ``["get", …]`` dentro de
        algún ``text-field`` (``name``, ``name:es``, ``ref``…).
    """
    keys: set[str] = set()
    for layer in style["layers"]:
        field = layer.get("layout", {}).get("text-field")
        for node in _walk(field):
            if (
                isinstance(node, list)
                and len(node) == 2  # noqa: PLR2004 — ["get", "nombre"]
                and node[0] == "get"
                and isinstance(node[1], str)
            ):
                keys.add(node[1])
    return frozenset(keys)


def fontstacks(style: dict[str, Any]) -> frozenset[str]:
    """Las letras que piden las etiquetas del estilo («Noto Sans Regular»…).

    Args:
        style: El estilo (``basemap_style``).

    Returns:
        Cada familia, tal como la pide MapLibre en la dirección de los glifos.
    """
    stacks: set[str] = set()
    for layer in style["layers"]:
        font = layer.get("layout", {}).get("text-font")
        for node in _walk(font):
            # Una lista de nombres de letra: ["Noto Sans Regular"], suelta o
            # dentro de ["literal", [...]] en una expresión. Una lista de
            # puros textos que empieza con un operador (["get", "x"]) no lo es.
            if (
                isinstance(node, list)
                and node
                and all(isinstance(item, str) for item in node)
                and not _OPERATOR.fullmatch(node[0])
            ):
                stacks.add(",".join(node))
    return frozenset(stacks)


def glyph_blocks(texts: set[str]) -> list[int]:
    """Los bloques de glifos (inicio de cada uno) que hacen falta para unos textos.

    Args:
        texts: Los nombres que se pueden ver en el mapa.

    Returns:
        El inicio de cada bloque de ``GLYPH_BLOCK`` caracteres, en orden; el
        primero (0-255, el español completo) siempre va.
    """
    blocks = {0}
    for text in texts:
        for char in text:
            codepoint = ord(char)
            if codepoint <= MAX_GLYPH_CODEPOINT:
                blocks.add(codepoint - codepoint % GLYPH_BLOCK)
    return sorted(blocks)


@dataclass(frozen=True, slots=True)
class Sprite:
    """Los íconos del mapa en una proporción de pixel.

    Attributes:
        index: El JSON con el lugar de cada ícono en la imagen.
        image: La imagen PNG.
    """

    index: dict[str, Any]
    image: bytes


class Basemap:
    """El mapa base propio en disco: teselas vectoriales, letras e íconos."""

    def __init__(self, directory: Path) -> None:
        """Abre el archivo de teselas.

        Args:
            directory: La carpeta con ``basemap_mexico.pmtiles`` y
                ``basemap-assets/`` (``REPORT_BASEMAP_DIR``).

        Raises:
            OSError: Si no se puede abrir el archivo.
            PMTilesError: Si no es un PMTiles v3 de teselas vectoriales.
        """
        self.directory = directory
        self._file = PMTilesFile(directory / BASEMAP_FILE)
        header = self._file.header
        if header.tile_type is not TileType.MVT:
            self._file.close()
            msg = f"El mapa base trae teselas {header.tile_type.name}, no vectoriales."
            raise PMTilesError(msg)
        if header.tile_compression not in (Compression.GZIP, Compression.NONE):
            self._file.close()
            msg = f"Teselas en {header.tile_compression.name}: solo se entiende gzip."
            raise PMTilesError(msg)
        self._decoded: OrderedDict[tuple[int, int, int, frozenset[str]], list[Layer]] = (
            OrderedDict()
        )
        self._lock = threading.Lock()

    @classmethod
    def open(cls, directory: Path | None) -> "Basemap | None":
        """Abre el mapa base si está; si no, avisa en el log y sigue sin él.

        Args:
            directory: ``REPORT_BASEMAP_DIR``, o ``None`` para no usarlo.

        Returns:
            El mapa base, o ``None`` si falta o está dañado: los reportes
            salen igual, sin calles (el HTML todavía puede usar la capa en
            vivo si hay internet).
        """
        if directory is None:
            return None
        try:
            return cls(directory)
        except (OSError, PMTilesError) as error:
            logger.warning(
                "report.basemap_unavailable",
                extra={"path": str(directory / BASEMAP_FILE), "error": str(error)},
            )
            return None

    def close(self) -> None:
        """Cierra el archivo de teselas."""
        self._file.close()

    @property
    def gzip(self) -> bool:
        """Si las teselas vienen en gzip (así las guarda el mapa base)."""
        return self._file.header.tile_compression is Compression.GZIP

    @property
    def min_zoom(self) -> int:
        """El zoom más abierto que trae."""
        return self._file.header.min_zoom

    @property
    def max_zoom(self) -> int:
        """El zoom más cerrado que trae (14 en el de México)."""
        return self._file.header.max_zoom

    @property
    def bounds(self) -> tuple[float, float, float, float]:
        """Lo que cubre: ``(oeste, sur, este, norte)``."""
        return self._file.header.bounds

    def tile(self, z: int, x: int, y: int) -> bytes | None:
        """Los bytes de una tesela tal cual vienen en el archivo (gzip).

        Args:
            z: Zoom.
            x: Columna.
            y: Renglón.

        Returns:
            Los bytes, o ``None`` si el archivo no la trae o no se pudo leer.
        """
        try:
            return self._file.tile(z, x, y)
        except (OSError, PMTilesError) as error:
            logger.warning("report.basemap_tile_error", extra={"error": str(error)})
            return None

    def raw_tile(self, z: int, x: int, y: int) -> bytes | None:
        """La tesela sin gzip, lista para ``vector_tile``.

        Returns:
            Los bytes de la MVT, o ``None`` si no hay o vino dañada.
        """
        stored = self.tile(z, x, y)
        if stored is None:
            return None
        if not self.gzip:
            return stored
        try:
            return gzip.decompress(stored)
        except (OSError, EOFError) as error:
            logger.warning("report.basemap_tile_error", extra={"error": str(error)})
            return None

    def layers(self, z: int, x: int, y: int, only: frozenset[str]) -> list[Layer]:
        """Las capas de una tesela ya leídas (se guardan en memoria).

        Args:
            z: Zoom.
            x: Columna.
            y: Renglón.
            only: Qué capas leer (``roads``, ``water``…).

        Returns:
            Las capas pedidas que trae la tesela; vacío si no hay tesela.
        """
        key = (z, x, y, only)
        with self._lock:
            cached = self._decoded.get(key)
            if cached is not None:
                self._decoded.move_to_end(key)
                return cached
        raw = self.raw_tile(z, x, y)
        try:
            layers = decode(raw, only) if raw else []
        except VectorTileError as error:
            logger.warning("report.basemap_tile_error", extra={"error": str(error)})
            layers = []
        with self._lock:
            self._decoded[key] = layers
            while len(self._decoded) > CACHED_TILES:
                self._decoded.popitem(last=False)
        return layers

    def glyphs(self, fontstack: str, start: int) -> bytes | None:
        """Un bloque de glifos de una letra («Noto Sans Regular», 0 → ``0-255.pbf``).

        Args:
            fontstack: La letra como la pide el estilo.
            start: El primer carácter del bloque (múltiplo de ``GLYPH_BLOCK``).

        Returns:
            El PBF, o ``None`` si el mapa base no lo trae.
        """
        path = self.directory / GLYPHS_DIR / fontstack / f"{start}-{start + GLYPH_BLOCK - 1}.pbf"
        try:
            return path.read_bytes()
        except OSError:
            return None

    def sprite(self, flavor: str, ratio: int) -> Sprite | None:
        """Los íconos de una variante («dark» o «light») en una proporción.

        Args:
            flavor: La variante del mapa.
            ratio: 1 o 2 (pantallas de alta densidad).

        Returns:
            Los íconos, o ``None`` si faltan sus archivos.
        """
        suffix = "" if ratio == 1 else f"@{ratio}x"
        base = self.directory / SPRITES_DIR / f"{flavor}{suffix}"
        try:
            index = json.loads(base.with_suffix(".json").read_text(encoding="utf-8"))
            image = base.with_suffix(".png").read_bytes()
        except (OSError, ValueError):
            return None
        return Sprite(index if isinstance(index, dict) else {}, image)


def b64(content: bytes) -> str:
    """Bytes en base64 (texto ASCII), para el JSON del HTML."""
    return base64.b64encode(content).decode("ascii")
