"""Lector mínimo de archivos PMTiles v3 (el mapa base propio, ADR-0005).

El mapa base del sistema (``geodata/output/basemap_mexico.pmtiles``, copiado
del monitor con ``make geo-copiar``, ADR-0001) es un solo archivo con todas
las teselas vectoriales de México. El globo lo lee desde el navegador con la
librería ``pmtiles`` de JavaScript; los reportes lo leen aquí, en Python, para
recortar las teselas de la zona de un caso sin instalar nada nuevo.

El formato (especificación v3, <https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md>):

- un **encabezado** de 127 bytes al inicio: dónde está cada sección, la
  compresión, el tipo de tesela, los zooms y las orillas;
- **directorios** comprimidos (gzip en el nuestro): renglones ordenados por
  el número de tesela (``tile_id``, sobre la curva de Hilbert de cada zoom)
  que dicen dónde están los bytes de cada tesela o de un directorio hoja;
- los **datos** de cada tesela, tal cual se guardaron (gzip en el nuestro).

Este lector solo hace lo que necesitan los reportes: leer el encabezado y los
metadatos, y devolver los bytes de una tesela ``z/x/y``. Guarda en memoria los
directorios hoja que ya leyó (pocos KB cada uno).

No hace: no descomprime las teselas (``vector_tile.py`` las lee) ni escribe
archivos PMTiles.
"""

import gzip
import json
import struct
import threading
from collections import OrderedDict
from dataclasses import dataclass
from enum import IntEnum
from pathlib import Path
from typing import Any, BinaryIO

# Tamaño fijo del encabezado y las 7 letras con que abre todo PMTiles (spec v3).
HEADER_BYTES = 127
MAGIC = b"PMTiles"
SUPPORTED_VERSION = 3
# La especificación limita los directorios anidados a tres niveles (raíz y
# dos de hojas); uno más ya es un archivo dañado.
MAX_DIRECTORY_DEPTH = 3
# Zoom más alto que cabe en un ``tile_id`` de 64 bits.
MAX_ZOOM = 31
# Las coordenadas de las orillas vienen en diezmillonésimas de grado.
E7 = 10_000_000.0
# Directorios hoja que se guardan en memoria (cada uno pesa unos KB).
CACHED_DIRECTORIES = 64
# Un byte de un varint lleva 7 bits de dato; el octavo dice si sigue otro.
_VARINT_DATA_BITS = 7
_VARINT_DATA_MASK = 0x7F
_VARINT_MORE = 0x80
# Formato del encabezado después de las 8 primeras letras (little-endian):
# 11 enteros de 64 bits, 6 bytes, 4 enteros de 32 bits con signo, 1 byte y
# 2 enteros de 32 bits con signo.
_HEADER_LAYOUT = struct.Struct("<11Q6B4iB2i")


class Compression(IntEnum):
    """Cómo vienen comprimidos los directorios o las teselas (spec v3)."""

    UNKNOWN = 0
    NONE = 1
    GZIP = 2
    BROTLI = 3
    ZSTD = 4


class TileType(IntEnum):
    """Qué hay dentro de cada tesela (spec v3)."""

    UNKNOWN = 0
    MVT = 1
    PNG = 2
    JPEG = 3
    WEBP = 4
    AVIF = 5


class PMTilesError(ValueError):
    """El archivo no es un PMTiles v3 que este lector entienda."""


@dataclass(frozen=True, slots=True)
class Header:
    """El encabezado de 127 bytes de un PMTiles v3.

    Attributes:
        root_offset: Dónde empieza el directorio raíz.
        root_length: Cuánto mide (comprimido).
        metadata_offset: Dónde empiezan los metadatos (JSON comprimido).
        metadata_length: Cuánto miden.
        leaf_offset: Dónde empiezan los directorios hoja.
        leaf_length: Cuánto miden todos juntos.
        data_offset: Dónde empiezan los datos de las teselas.
        data_length: Cuánto miden.
        addressed_tiles: Teselas a las que se puede llegar.
        tile_entries: Renglones de directorio que apuntan a teselas.
        tile_contents: Teselas distintas guardadas (las repetidas se guardan una vez).
        clustered: Si los datos van en el orden de los ``tile_id``.
        internal_compression: Compresión de los directorios y los metadatos.
        tile_compression: Compresión de cada tesela.
        tile_type: Qué es cada tesela (MVT, PNG…).
        min_zoom: Zoom más abierto.
        max_zoom: Zoom más cerrado.
        bounds: Orillas ``(oeste, sur, este, norte)`` en grados.
        center_zoom: Zoom sugerido al abrir.
        center: Centro sugerido ``(lng, lat)``.
    """

    root_offset: int
    root_length: int
    metadata_offset: int
    metadata_length: int
    leaf_offset: int
    leaf_length: int
    data_offset: int
    data_length: int
    addressed_tiles: int
    tile_entries: int
    tile_contents: int
    clustered: bool
    internal_compression: Compression
    tile_compression: Compression
    tile_type: TileType
    min_zoom: int
    max_zoom: int
    bounds: tuple[float, float, float, float]
    center_zoom: int
    center: tuple[float, float]


@dataclass(frozen=True, slots=True)
class Entry:
    """Un renglón de directorio.

    Attributes:
        tile_id: La primera tesela del renglón.
        offset: Dónde están sus bytes (relativo a los datos o a las hojas).
        length: Cuántos bytes.
        run_length: Cuántas teselas seguidas comparten esos bytes; 0 quiere
            decir que el renglón apunta a un directorio hoja.
    """

    tile_id: int
    offset: int
    length: int
    run_length: int


def parse_header(raw: bytes) -> Header:
    """Lee los 127 bytes del encabezado.

    Args:
        raw: Al menos los primeros ``HEADER_BYTES`` del archivo.

    Returns:
        El encabezado.

    Raises:
        PMTilesError: Si no es un PMTiles o no es la versión 3.
    """
    if len(raw) < HEADER_BYTES or raw[: len(MAGIC)] != MAGIC:
        msg = "No es un archivo PMTiles."
        raise PMTilesError(msg)
    version = raw[len(MAGIC)]
    if version != SUPPORTED_VERSION:
        msg = f"PMTiles versión {version}: este lector solo entiende la {SUPPORTED_VERSION}."
        raise PMTilesError(msg)
    values = _HEADER_LAYOUT.unpack_from(raw, len(MAGIC) + 1)
    (
        root_offset,
        root_length,
        metadata_offset,
        metadata_length,
        leaf_offset,
        leaf_length,
        data_offset,
        data_length,
        addressed,
        entries,
        contents,
        clustered,
        internal,
        compression,
        tile_type,
        min_zoom,
        max_zoom,
        min_lon,
        min_lat,
        max_lon,
        max_lat,
        center_zoom,
        center_lon,
        center_lat,
    ) = values
    try:
        internal_compression = Compression(internal)
        tile_compression = Compression(compression)
        kind = TileType(tile_type)
    except ValueError as error:
        msg = f"Encabezado PMTiles con un código desconocido: {error}"
        raise PMTilesError(msg) from error
    return Header(
        root_offset=root_offset,
        root_length=root_length,
        metadata_offset=metadata_offset,
        metadata_length=metadata_length,
        leaf_offset=leaf_offset,
        leaf_length=leaf_length,
        data_offset=data_offset,
        data_length=data_length,
        addressed_tiles=addressed,
        tile_entries=entries,
        tile_contents=contents,
        clustered=bool(clustered),
        internal_compression=internal_compression,
        tile_compression=tile_compression,
        tile_type=kind,
        min_zoom=min_zoom,
        max_zoom=max_zoom,
        bounds=(min_lon / E7, min_lat / E7, max_lon / E7, max_lat / E7),
        center_zoom=center_zoom,
        center=(center_lon / E7, center_lat / E7),
    )


def _rotate(size: int, x: int, y: int, rx: int, ry: int) -> tuple[int, int]:
    """Gira el cuadrante de la curva de Hilbert (spec v3, ``rotate``)."""
    if ry == 0:
        if rx != 0:
            x = size - 1 - x
            y = size - 1 - y
        x, y = y, x
    return x, y


def zxy_to_tile_id(z: int, x: int, y: int) -> int:
    """El número de una tesela en el archivo: las de zooms menores y su lugar en Hilbert.

    Args:
        z: Zoom.
        x: Columna.
        y: Renglón (desde arriba, como en el estándar «slippy map»).

    Returns:
        El ``tile_id`` de la especificación v3.

    Raises:
        ValueError: Si el zoom pasa de ``MAX_ZOOM`` o ``x``/``y`` no existen en ese zoom.

    Example:
        >>> [zxy_to_tile_id(1, x, y) for x, y in ((0, 0), (0, 1), (1, 1), (1, 0))]
        [1, 2, 3, 4]
    """
    if not 0 <= z <= MAX_ZOOM:
        msg = f"Zoom fuera de rango: {z}"
        raise ValueError(msg)
    side = 1 << z
    if not (0 <= x < side and 0 <= y < side):
        msg = f"La tesela {z}/{x}/{y} no existe."
        raise ValueError(msg)
    # Las teselas de todos los zooms anteriores: 4^0 + 4^1 + … + 4^(z-1).
    tile_id = ((1 << (2 * z)) - 1) // 3
    level = z - 1
    while level >= 0:
        size = 1 << level
        rx = size & x
        ry = size & y
        tile_id += ((3 * rx) ^ ry) << level
        x, y = _rotate(size, x, y, rx, ry)
        level -= 1
    return tile_id


def _read_varint(buffer: bytes, position: int) -> tuple[int, int]:
    result = 0
    shift = 0
    while True:
        if position >= len(buffer):
            msg = "Directorio PMTiles cortado a la mitad."
            raise PMTilesError(msg)
        byte = buffer[position]
        position += 1
        result |= (byte & _VARINT_DATA_MASK) << shift
        if not byte & _VARINT_MORE:
            return result, position
        shift += _VARINT_DATA_BITS


def parse_directory(raw: bytes) -> list[Entry]:
    """Lee un directorio ya descomprimido (spec v3, «Directories»).

    Son cinco columnas de varints: cuántos renglones, la diferencia entre
    ``tile_id`` seguidos, ``run_length``, ``length`` y ``offset`` (0 quiere
    decir «justo después del renglón anterior»; si no, el valor menos uno).

    Args:
        raw: El directorio sin comprimir.

    Returns:
        Los renglones en orden de ``tile_id``.

    Raises:
        PMTilesError: Si el directorio viene cortado.
    """
    count, position = _read_varint(raw, 0)
    tile_ids: list[int] = []
    last = 0
    for _ in range(count):
        delta, position = _read_varint(raw, position)
        last += delta
        tile_ids.append(last)
    run_lengths = []
    for _ in range(count):
        value, position = _read_varint(raw, position)
        run_lengths.append(value)
    lengths = []
    for _ in range(count):
        value, position = _read_varint(raw, position)
        lengths.append(value)
    entries: list[Entry] = []
    for index in range(count):
        value, position = _read_varint(raw, position)
        if value == 0 and index > 0:
            previous = entries[index - 1]
            offset = previous.offset + previous.length
        else:
            offset = value - 1
        entries.append(Entry(tile_ids[index], offset, lengths[index], run_lengths[index]))
    return entries


def find_entry(entries: list[Entry], tile_id: int) -> Entry | None:
    """El renglón que cubre un ``tile_id`` (búsqueda binaria, spec v3 ``findTile``).

    Args:
        entries: Un directorio en orden.
        tile_id: La tesela buscada.

    Returns:
        El renglón de la tesela, el del directorio hoja donde seguir
        buscando (``run_length`` 0), o ``None`` si el archivo no la trae.
    """
    low, high = 0, len(entries) - 1
    while low <= high:
        middle = (low + high) // 2
        found = entries[middle].tile_id
        if tile_id > found:
            low = middle + 1
        elif tile_id < found:
            high = middle - 1
        else:
            return entries[middle]
    # ``high`` quedó en el último renglón que empieza antes de la tesela.
    if high >= 0:
        entry = entries[high]
        if entry.run_length == 0 or tile_id - entry.tile_id < entry.run_length:
            return entry
    return None


def _decompress(raw: bytes, compression: Compression) -> bytes:
    if compression is Compression.NONE:
        return raw
    if compression is Compression.GZIP:
        return gzip.decompress(raw)
    msg = f"Compresión {compression.name} de los directorios: este lector solo entiende gzip."
    raise PMTilesError(msg)


class PMTilesFile:
    """Un archivo PMTiles v3 en disco, para leer teselas sueltas.

    Abre el archivo una vez y lee con un candado: lo usan los hilos que arman
    los reportes (``asyncio.to_thread``).
    """

    def __init__(self, path: Path) -> None:
        """Abre el archivo y lee el encabezado y el directorio raíz.

        Args:
            path: El archivo ``.pmtiles``.

        Raises:
            OSError: Si no se puede abrir.
            PMTilesError: Si no es un PMTiles v3 que se entienda.
        """
        self.path = path
        self._lock = threading.Lock()
        self._file: BinaryIO = path.open("rb")
        try:
            self.header = parse_header(self._read(0, HEADER_BYTES))
            self._root = parse_directory(
                _decompress(
                    self._read(self.header.root_offset, self.header.root_length),
                    self.header.internal_compression,
                )
            )
        except Exception:
            self._file.close()
            raise
        self._leaves: OrderedDict[tuple[int, int], list[Entry]] = OrderedDict()

    def close(self) -> None:
        """Cierra el archivo."""
        self._file.close()

    def _read(self, offset: int, length: int) -> bytes:
        with self._lock:
            self._file.seek(offset)
            data = self._file.read(length)
        if len(data) != length:
            msg = "El archivo PMTiles terminó antes de tiempo."
            raise PMTilesError(msg)
        return data

    def metadata(self) -> dict[str, Any]:
        """Los metadatos JSON del archivo (capas, atribución, versión).

        Returns:
            El diccionario de metadatos; vacío si el archivo no trae.
        """
        if not self.header.metadata_length:
            return {}
        raw = _decompress(
            self._read(self.header.metadata_offset, self.header.metadata_length),
            self.header.internal_compression,
        )
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}

    def _leaf(self, offset: int, length: int) -> list[Entry]:
        key = (offset, length)
        with self._lock:
            cached = self._leaves.get(key)
            if cached is not None:
                self._leaves.move_to_end(key)
                return cached
        entries = parse_directory(
            _decompress(
                self._read(self.header.leaf_offset + offset, length),
                self.header.internal_compression,
            )
        )
        with self._lock:
            self._leaves[key] = entries
            while len(self._leaves) > CACHED_DIRECTORIES:
                self._leaves.popitem(last=False)
        return entries

    def tile(self, z: int, x: int, y: int) -> bytes | None:
        """Los bytes de una tesela, tal cual se guardaron (con su compresión).

        Args:
            z: Zoom.
            x: Columna.
            y: Renglón.

        Returns:
            Los bytes (gzip en el mapa base), o ``None`` si el archivo no
            trae esa tesela (fuera de sus zooms o de su zona).

        Raises:
            PMTilesError: Si el archivo está dañado.
        """
        if not self.header.min_zoom <= z <= self.header.max_zoom:
            return None
        tile_id = zxy_to_tile_id(z, x, y)
        entries = self._root
        for _ in range(MAX_DIRECTORY_DEPTH + 1):
            entry = find_entry(entries, tile_id)
            if entry is None:
                return None
            if entry.run_length > 0:
                return self._read(self.header.data_offset + entry.offset, entry.length)
            entries = self._leaf(entry.offset, entry.length)
        msg = "Directorios PMTiles anidados de más."
        raise PMTilesError(msg)
