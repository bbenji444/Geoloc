"""Un mapa base de prueba para los reportes: teselas MVT y un PMTiles v3 escritos aquí.

Las pruebas no dependen de ``geodata/output`` (no está en el repositorio):
arman en una carpeta temporal un ``basemap_mexico.pmtiles`` chico, con las
mismas reglas de la especificación (encabezado de 127 bytes, directorios en
gzip con varints, ``tile_id`` sobre la curva de Hilbert, directorios hoja si
se piden), más unas letras y unos íconos de mentira.

Las calles y colonias son inventadas alrededor de un punto cualquiera de la
Ciudad de México; ningún dato sale de una consulta real.

No hace: no comprueba nada (eso lo hacen las pruebas). Quien escribe y quien
lee son distintos: el lector de ``app`` se contrasta además con los ejemplos
de la especificación (``test_report_pmtiles.py``).
"""

import gzip
import json
import struct
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from app.adapters.reports.basemap import (
    BASEMAP_FILE,
    GLYPH_BLOCK,
    GLYPHS_DIR,
    SPRITES_DIR,
    tile_fx,
    tile_fy,
)
from app.adapters.reports.embedded_tiles import wanted_tiles
from app.adapters.reports.pmtiles_file import E7, MAGIC, zxy_to_tile_id

# Lo que mide una tesela en sus coordenadas (MVT 2.1, el del mapa base).
EXTENT = 4096
# Tipos de figura (MVT 2.1).
POINT, LINESTRING, POLYGON = 1, 2, 3
# Las letras que pide el estilo del mapa base (Protomaps v4).
FONTS = ("Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic")
# Formato del encabezado después de «PMTiles» y la versión (spec v3).
_HEADER = struct.Struct("<11Q6B4iB2i")
_VERSION = 3
_GZIP = 2
_NONE = 1
_MVT = 1
_VARINT_MORE = 0x80
_VARINT_MASK = 0x7F
_VARINT_BITS = 7

Property = str | int | float | bool


@dataclass(frozen=True)
class FakeFeature:
    """Una figura para ``encode_tile``.

    Attributes:
        kind: ``POINT``, ``LINESTRING`` o ``POLYGON``.
        properties: Sus propiedades (``kind``, ``name``…).
        parts: Sus partes en coordenadas de la tesela; un anillo de polígono
            sin repetir el primer punto al final.
    """

    kind: int
    properties: Mapping[str, Property]
    parts: Sequence[Sequence[tuple[int, int]]] = field(default_factory=list)


def varint(value: int) -> bytes:
    """Un entero sin signo como varint de Protocol Buffers."""
    out = bytearray()
    while True:
        byte = value & _VARINT_MASK
        value >>= _VARINT_BITS
        if value:
            out.append(byte | _VARINT_MORE)
        else:
            out.append(byte)
            return bytes(out)


def _zigzag(value: int) -> int:
    return (value << 1) ^ (value >> 63)


def _field(number: int, payload: bytes) -> bytes:
    return varint(number << 3 | 2) + varint(len(payload)) + payload


def _int_field(number: int, value: int) -> bytes:
    return varint(number << 3) + varint(value)


def _packed(values: Sequence[int]) -> bytes:
    return b"".join(varint(value) for value in values)


def _command(command_id: int, count: int) -> int:
    return (command_id & 0x7) | (count << 3)


def _geometry(kind: int, parts: Sequence[Sequence[tuple[int, int]]]) -> list[int]:
    commands: list[int] = []
    cx = cy = 0
    for part in parts:
        x, y = part[0]
        commands += [_command(1, 1), _zigzag(x - cx), _zigzag(y - cy)]
        cx, cy = x, y
        if len(part) > 1:
            commands.append(_command(2, len(part) - 1))
            for x, y in part[1:]:
                commands += [_zigzag(x - cx), _zigzag(y - cy)]
                cx, cy = x, y
        if kind == POLYGON:
            commands.append(_command(7, 1))
    return commands


def _value(value: Property) -> bytes:
    if isinstance(value, bool):
        return _int_field(7, int(value))
    if isinstance(value, int):
        return _int_field(6, _zigzag(value))
    if isinstance(value, float):
        return varint(3 << 3 | 1) + struct.pack("<d", value)
    return _field(1, value.encode("utf-8"))


def encode_layer(name: str, features: Sequence[FakeFeature], extent: int = EXTENT) -> bytes:
    """Una capa MVT 2.1 con sus llaves y valores sin repetir."""
    keys: list[str] = []
    # Con su tipo: 1 y True son iguales en Python pero no en la tesela.
    values: list[tuple[type, Property]] = []
    body = bytearray(_int_field(15, 2) + _field(1, name.encode("utf-8")))
    for feature in features:
        tags: list[int] = []
        for key, value in feature.properties.items():
            if key not in keys:
                keys.append(key)
            typed = (type(value), value)
            if typed not in values:
                values.append(typed)
            tags += [keys.index(key), values.index(typed)]
        encoded = (
            _field(2, _packed(tags))
            + _int_field(3, feature.kind)
            + _field(4, _packed(_geometry(feature.kind, feature.parts)))
        )
        body += _field(2, encoded)
    for key in keys:
        body += _field(3, key.encode("utf-8"))
    for _, value in values:
        body += _field(4, _value(value))
    body += _int_field(5, extent)
    return bytes(body)


def encode_tile(layers: Mapping[str, Sequence[FakeFeature]]) -> bytes:
    """Una tesela MVT 2.1 sin comprimir."""
    return b"".join(_field(3, encode_layer(name, features)) for name, features in layers.items())


def _directory(entries: Sequence[tuple[int, int, int, int]]) -> bytes:
    """Un directorio PMTiles v3 sin comprimir: ``(tile_id, offset, length, run_length)``."""
    out = bytearray(varint(len(entries)))
    last = 0
    for tile_id, _, _, _ in entries:
        out += varint(tile_id - last)
        last = tile_id
    for _, _, _, run_length in entries:
        out += varint(run_length)
    for _, _, length, _ in entries:
        out += varint(length)
    for index, (_, offset, _, _) in enumerate(entries):
        previous = entries[index - 1] if index else None
        # 0 = justo después del anterior; si no, el desplazamiento más uno.
        contiguous = previous is not None and offset == previous[1] + previous[2]
        out += varint(0 if contiguous else offset + 1)
    return bytes(out)


def write_pmtiles(
    path: Path,
    tiles: Mapping[tuple[int, int, int], bytes],
    *,
    compress: bool = True,
    leaf_size: int | None = None,
    bounds: tuple[float, float, float, float] = (-118.5, 14.5, -86.7, 32.8),
    metadata: Mapping[str, object] | None = None,
) -> None:
    """Escribe un PMTiles v3 con teselas MVT.

    Args:
        path: El archivo a escribir.
        tiles: ``(z, x, y)`` → la tesela sin comprimir.
        compress: Si las teselas se guardan en gzip (como el mapa base).
        leaf_size: Si se da, los renglones van en directorios hoja de este
            tamaño y el raíz solo apunta a ellos.
        bounds: Las orillas del encabezado.
        metadata: El JSON de metadatos.
    """
    ordered = sorted(tiles.items(), key=lambda item: zxy_to_tile_id(*item[0]))
    data = bytearray()
    entries: list[tuple[int, int, int, int]] = []
    for (z, x, y), content in ordered:
        stored = gzip.compress(content) if compress else content
        entries.append((zxy_to_tile_id(z, x, y), len(data), len(stored), 1))
        data += stored
    leaves = bytearray()
    if leaf_size:
        root_entries = []
        for start in range(0, len(entries), leaf_size):
            chunk = entries[start : start + leaf_size]
            leaf = gzip.compress(_directory(chunk))
            root_entries.append((chunk[0][0], len(leaves), len(leaf), 0))
            leaves += leaf
        root = gzip.compress(_directory(root_entries))
    else:
        root = gzip.compress(_directory(entries))
    meta = gzip.compress(json.dumps(metadata or {"vector_layers": []}).encode("utf-8"))
    header_size = len(MAGIC) + 1 + _HEADER.size
    root_offset = header_size
    meta_offset = root_offset + len(root)
    leaf_offset = meta_offset + len(meta)
    data_offset = leaf_offset + len(leaves)
    zooms = [z for z, _, _ in tiles] or [0]
    west, south, east, north = bounds
    header = _HEADER.pack(
        root_offset,
        len(root),
        meta_offset,
        len(meta),
        leaf_offset,
        len(leaves),
        data_offset,
        len(data),
        len(entries),
        len(entries),
        len(entries),
        1,
        _GZIP,
        _GZIP if compress else _NONE,
        _MVT,
        min(zooms),
        max(zooms),
        round(west * E7),
        round(south * E7),
        round(east * E7),
        round(north * E7),
        max(zooms),
        round((west + east) / 2 * E7),
        round((south + north) / 2 * E7),
    )
    path.write_bytes(MAGIC + bytes([_VERSION]) + header + root + meta + bytes(leaves) + data)


# Los nombres del pueblo de prueba: con Ñ y acentos (bloque 0-255) y uno
# con una letra del bloque 256-511 («ő», húngaro), para las letras del HTML.
AVENUE = "Avenida Ñandú"
STREET = "Calle Kőrösi"
NEIGHBOURHOOD = "Colonia Ejemplo"
ROAD_LAYERS = ("roads", "places", "water", "landuse", "earth")


def town_tile(fx: float, fy: float) -> bytes:
    """Una tesela con calles, una colonia, agua, un parque y el suelo.

    Args:
        fx: Dónde cae el sitio dentro de la tesela, de 0 a 1 (izquierda a derecha).
        fy: Lo mismo de arriba abajo.

    Returns:
        La MVT sin comprimir: una avenida horizontal y una calle vertical que
        se cruzan en el sitio, la colonia en el sitio, un lago y un parque en
        las esquinas y el suelo completo.
    """
    cx, cy = round(fx * EXTENT), round(fy * EXTENT)
    full = [(0, 0), (0, EXTENT), (EXTENT, EXTENT), (EXTENT, 0)]
    corner = [(0, 0), (0, 600), (600, 600), (600, 0)]
    far = [
        (EXTENT - 600, EXTENT - 600),
        (EXTENT - 600, EXTENT),
        (EXTENT, EXTENT),
        (EXTENT, EXTENT - 600),
    ]
    return encode_tile(
        {
            "earth": [FakeFeature(POLYGON, {"kind": "earth"}, [full])],
            "landuse": [FakeFeature(POLYGON, {"kind": "park"}, [corner])],
            "water": [FakeFeature(POLYGON, {"kind": "lake", "name": "Lago Prueba"}, [far])],
            "roads": [
                FakeFeature(
                    LINESTRING,
                    {"kind": "major_road", "name": AVENUE, "name:es": AVENUE},
                    [[(0, cy), (cx, cy), (EXTENT, cy)]],
                ),
                FakeFeature(
                    LINESTRING, {"kind": "minor_road", "name": STREET}, [[(cx, 0), (cx, EXTENT)]]
                ),
            ],
            "places": [
                FakeFeature(POINT, {"kind": "neighbourhood", "name": NEIGHBOURHOOD}, [[(cx, cy)]]),
            ],
        }
    )


def town_tiles(
    points: Sequence[tuple[float, float]], max_zoom: int = 14
) -> dict[tuple[int, int, int], bytes]:
    """Las teselas que pediría el HTML para unos puntos, todas con el pueblo de prueba.

    Args:
        points: ``(lat, lng)`` de las consultas.
        max_zoom: El zoom más cerrado del mapa base.

    Returns:
        ``(z, x, y)`` → ``town_tile`` con el cruce en el primer punto (o en
        el centro, si el punto cae en otra tesela).
    """
    lat, lng = points[0]
    tiles: dict[tuple[int, int, int], bytes] = {}
    for z, x, y in wanted_tiles(points, max_zoom):
        fx, fy = tile_fx(lng, z) - x, tile_fy(lat, z) - y
        inside = 0 <= fx < 1 and 0 <= fy < 1
        tiles[(z, x, y)] = town_tile(fx, fy) if inside else town_tile(0.5, 0.5)
    return tiles


def glyph_bytes(font: str, start: int) -> bytes:
    """El contenido de mentira de un bloque de glifos (para reconocerlo después)."""
    return f"glifos {font} {start}".encode()


def make_basemap_dir(
    directory: Path,
    tiles: Mapping[tuple[int, int, int], bytes],
    *,
    blocks: Sequence[int] = (0, GLYPH_BLOCK),
    leaf_size: int | None = None,
    compress: bool = True,
    asset_padding: int = 0,
) -> Path:
    """Arma una carpeta como ``geodata/output``: PMTiles, letras e íconos.

    Args:
        directory: La carpeta (temporal) donde escribir.
        tiles: ``(z, x, y)`` → la tesela MVT sin comprimir.
        blocks: Los bloques de glifos que trae cada letra.
        leaf_size: Directorios hoja (ver ``write_pmtiles``).
        compress: Teselas en gzip (como el mapa base) o sin comprimir.
        asset_padding: Bytes de relleno de cada bloque de letras y de cada
            imagen de íconos, para que pesen como los de verdad.

    Returns:
        La misma carpeta.
    """
    write_pmtiles(directory / BASEMAP_FILE, tiles, leaf_size=leaf_size, compress=compress)
    padding = bytes(asset_padding)
    for font in FONTS:
        fonts = directory / GLYPHS_DIR / font
        fonts.mkdir(parents=True, exist_ok=True)
        for start in blocks:
            content = glyph_bytes(font, start) + padding
            (fonts / f"{start}-{start + GLYPH_BLOCK - 1}.pbf").write_bytes(content)
    sprites = directory / SPRITES_DIR
    sprites.mkdir(parents=True, exist_ok=True)
    for flavor in ("dark", "light"):
        for suffix in ("", "@2x"):
            index = {"pin": {"x": 0, "y": 0, "width": 1, "height": 1, "pixelRatio": 1}}
            (sprites / f"{flavor}{suffix}.json").write_text(json.dumps(index), encoding="utf-8")
            image = b"\x89PNG-" + flavor.encode() + padding
            (sprites / f"{flavor}{suffix}.png").write_bytes(image)
    return directory
