"""Lector mínimo de teselas vectoriales Mapbox Vector Tile 2.1 (ADR-0005).

Las teselas del mapa base propio (``pmtiles_file.py``) son MVT: un mensaje de
Protocol Buffers con capas (``roads``, ``water``, ``places``…), y en cada capa
figuras con su tipo, sus propiedades y su geometría en coordenadas de la
tesela (de 0 a ``extent``, 4096 en el nuestro). Especificación:
<https://github.com/mapbox/vector-tile-spec/tree/master/2.1>.

Lo usan:

- el PDF (``street_svg.py``), que dibuja calles, agua, parques y nombres
  como trazos SVG;
- el HTML (``embedded_tiles.py``), que solo necesita los nombres para saber
  qué letras (glifos) llevar.

Se escribió a mano para no instalar una librería de Protocol Buffers: solo
hacen falta varints, campos con largo y dos tipos de número flotante.

No hace: no proyecta ni dibuja (``street_svg.py``) y no descomprime gzip
(eso lo hace quien lee la tesela del archivo).
"""

import struct
from collections.abc import Callable, Collection, Iterator
from dataclasses import dataclass, field
from enum import IntEnum

# Tipos de cable de Protocol Buffers que trae una MVT.
_WIRE_VARINT = 0
_WIRE_FIXED64 = 1
_WIRE_LENGTH = 2
_WIRE_FIXED32 = 5
# Un byte de un varint lleva 7 bits de dato; el octavo dice si sigue otro.
_VARINT_DATA_BITS = 7
_VARINT_DATA_MASK = 0x7F
_VARINT_MORE = 0x80
# La llave de un campo: número de campo arriba, tipo de cable en 3 bits.
_FIELD_SHIFT = 3
_WIRE_MASK = 0x7
# Campos de la especificación MVT 2.1 (vector_tile.proto).
_TILE_LAYER = 3
_LAYER_NAME = 1
_LAYER_FEATURE = 2
_LAYER_KEY = 3
_LAYER_VALUE = 4
_LAYER_EXTENT = 5
_FEATURE_TAGS = 2
_FEATURE_TYPE = 3
_FEATURE_GEOMETRY = 4
_VALUE_STRING = 1
_VALUE_FLOAT = 2
_VALUE_DOUBLE = 3
_VALUE_INT = 4
_VALUE_UINT = 5
_VALUE_SINT = 6
_VALUE_BOOL = 7
# Comandos de la geometría: el id en 3 bits y cuántas veces se repite arriba.
_COMMAND_MOVE_TO = 1
_COMMAND_LINE_TO = 2
_COMMAND_CLOSE_PATH = 7
_COMMAND_MASK = 0x7
_COUNT_SHIFT = 3
# Lo que mide la tesela si la capa no lo dice (MVT 2.1).
DEFAULT_EXTENT = 4096
# Un entero de 64 bits con signo viene en complemento a dos.
_INT64_SIGN = 1 << 63
_UINT64 = 1 << 64

PropertyValue = str | float | int | bool


class GeometryType(IntEnum):
    """El tipo de figura (MVT 2.1)."""

    UNKNOWN = 0
    POINT = 1
    LINESTRING = 2
    POLYGON = 3


@dataclass(frozen=True, slots=True)
class Feature:
    """Una figura de una capa.

    Attributes:
        type: Punto, línea o polígono.
        properties: Sus propiedades (``kind``, ``name``, ``name:es``…).
        geometry: Sus partes: cada una es una lista de ``(x, y)`` en
            coordenadas de la tesela. En un polígono cada parte es un anillo
            (el exterior y sus huecos); en puntos, una parte por punto.
    """

    type: GeometryType
    properties: dict[str, PropertyValue]
    geometry: list[list[tuple[int, int]]]


@dataclass(frozen=True, slots=True)
class Layer:
    """Una capa de la tesela.

    Attributes:
        name: Su nombre (``roads``, ``water``…).
        extent: Cuánto mide la tesela en sus coordenadas.
        features: Sus figuras.
    """

    name: str
    extent: int
    features: list[Feature] = field(default_factory=list)


class VectorTileError(ValueError):
    """La tesela no es una MVT bien formada."""


def _varint(buffer: bytes, position: int) -> tuple[int, int]:
    result = 0
    shift = 0
    while True:
        if position >= len(buffer):
            msg = "Tesela vectorial cortada a la mitad."
            raise VectorTileError(msg)
        byte = buffer[position]
        position += 1
        result |= (byte & _VARINT_DATA_MASK) << shift
        if not byte & _VARINT_MORE:
            return result, position
        shift += _VARINT_DATA_BITS


def _zigzag(value: int) -> int:
    return (value >> 1) ^ -(value & 1)


def _fields(buffer: bytes) -> Iterator[tuple[int, int, int | bytes]]:
    """Los campos de un mensaje, uno a uno: ``(número, tipo de cable, valor)``.

    Los de largo variable dan sus bytes; los numéricos, el entero crudo. Es un
    generador: quien solo busca el nombre de una capa se detiene ahí.
    """
    position = 0
    size = len(buffer)
    while position < size:
        key, position = _varint(buffer, position)
        number, wire = key >> _FIELD_SHIFT, key & _WIRE_MASK
        if wire == _WIRE_VARINT:
            value, position = _varint(buffer, position)
            yield number, wire, value
        elif wire == _WIRE_LENGTH:
            length, position = _varint(buffer, position)
            end = position + length
            if end > size:
                msg = "Un campo de la tesela vectorial se sale del mensaje."
                raise VectorTileError(msg)
            yield number, wire, buffer[position:end]
            position = end
        elif wire == _WIRE_FIXED64:
            yield number, wire, buffer[position : position + 8]
            position += 8
        elif wire == _WIRE_FIXED32:
            yield number, wire, buffer[position : position + 4]
            position += 4
        else:
            msg = f"Tipo de campo {wire} desconocido en la tesela vectorial."
            raise VectorTileError(msg)


def _layer_name(buffer: bytes) -> str:
    for number, _wire, raw in _fields(buffer):
        if number == _LAYER_NAME and isinstance(raw, bytes):
            return raw.decode("utf-8", errors="replace")
    return ""


def _packed(buffer: bytes) -> list[int]:
    # Un solo recorrido por los bytes, sin una llamada por número: es lo que
    # más tarda al leer una tesela (miles de geometrías).
    values: list[int] = []
    value = shift = 0
    for byte in buffer:
        value |= (byte & _VARINT_DATA_MASK) << shift
        if byte & _VARINT_MORE:
            shift += _VARINT_DATA_BITS
        else:
            values.append(value)
            value = shift = 0
    if shift:
        msg = "Tesela vectorial cortada a la mitad."
        raise VectorTileError(msg)
    return values


# Cómo se lee cada tipo de valor de una propiedad (campo de ``Value``).
_BYTES_VALUES: dict[int, Callable[[bytes], PropertyValue]] = {
    _VALUE_STRING: lambda raw: raw.decode("utf-8", errors="replace"),
    _VALUE_FLOAT: lambda raw: float(struct.unpack("<f", raw)[0]),
    _VALUE_DOUBLE: lambda raw: float(struct.unpack("<d", raw)[0]),
}
_INT_VALUES: dict[int, Callable[[int], PropertyValue]] = {
    _VALUE_INT: lambda raw: raw - _UINT64 if raw >= _INT64_SIGN else raw,
    _VALUE_UINT: lambda raw: raw,
    _VALUE_SINT: _zigzag,
    _VALUE_BOOL: bool,
}


def _value(buffer: bytes) -> PropertyValue | None:
    for number, _wire, raw in _fields(buffer):
        if isinstance(raw, bytes) and number in _BYTES_VALUES:
            return _BYTES_VALUES[number](raw)
        if isinstance(raw, int) and number in _INT_VALUES:
            return _INT_VALUES[number](raw)
    return None


def decode_geometry(commands: list[int], kind: GeometryType) -> list[list[tuple[int, int]]]:
    """Convierte los comandos de una figura en sus partes (MVT 2.1, sección 4.3).

    Args:
        commands: Los enteros del campo ``geometry``.
        kind: El tipo de figura (en un polígono, ``ClosePath`` cierra el anillo).

    Returns:
        Las partes de la figura con coordenadas absolutas de la tesela.

    Raises:
        VectorTileError: Si un comando no existe o le faltan números.
    """
    parts: list[list[tuple[int, int]]] = []
    current: list[tuple[int, int]] = []
    x = y = 0
    position = 0
    while position < len(commands):
        command = commands[position]
        position += 1
        command_id, count = command & _COMMAND_MASK, command >> _COUNT_SHIFT
        if command_id == _COMMAND_CLOSE_PATH:
            if current and kind is GeometryType.POLYGON:
                current.append(current[0])
            continue
        if command_id not in (_COMMAND_MOVE_TO, _COMMAND_LINE_TO):
            msg = f"Comando de geometría {command_id} desconocido."
            raise VectorTileError(msg)
        if position + 2 * count > len(commands):
            msg = "A la geometría le faltan coordenadas."
            raise VectorTileError(msg)
        for _ in range(count):
            x += _zigzag(commands[position])
            y += _zigzag(commands[position + 1])
            position += 2
            if command_id == _COMMAND_MOVE_TO:
                # Un MoveTo abre otra parte (o, en puntos, cada punto es una).
                if current:
                    parts.append(current)
                current = [(x, y)]
            else:
                current.append((x, y))
    if current:
        parts.append(current)
    return parts


def _feature(buffer: bytes, keys: list[str], values: list[PropertyValue | None]) -> Feature:
    kind = GeometryType.UNKNOWN
    tags: list[int] = []
    commands: list[int] = []
    for number, _wire, raw in _fields(buffer):
        if number == _FEATURE_TYPE and isinstance(raw, int):
            kind = GeometryType(raw) if raw in GeometryType._value2member_map_ else kind
        elif number == _FEATURE_TAGS and isinstance(raw, bytes):
            tags = _packed(raw)
        elif number == _FEATURE_GEOMETRY and isinstance(raw, bytes):
            commands = _packed(raw)
    properties: dict[str, PropertyValue] = {}
    for index in range(0, len(tags) - 1, 2):
        key_index, value_index = tags[index], tags[index + 1]
        if key_index < len(keys) and value_index < len(values):
            value = values[value_index]
            if value is not None:
                properties[keys[key_index]] = value
    return Feature(kind, properties, decode_geometry(commands, kind))


def _layer(buffer: bytes) -> Layer:
    name = ""
    extent = DEFAULT_EXTENT
    raw_features: list[bytes] = []
    keys: list[str] = []
    values: list[PropertyValue | None] = []
    for number, _wire, raw in _fields(buffer):
        if number == _LAYER_NAME and isinstance(raw, bytes):
            name = raw.decode("utf-8", errors="replace")
        elif number == _LAYER_FEATURE and isinstance(raw, bytes):
            raw_features.append(raw)
        elif number == _LAYER_KEY and isinstance(raw, bytes):
            keys.append(raw.decode("utf-8", errors="replace"))
        elif number == _LAYER_VALUE and isinstance(raw, bytes):
            values.append(_value(raw))
        elif number == _LAYER_EXTENT and isinstance(raw, int):
            extent = raw
    return Layer(name, extent, [_feature(raw, keys, values) for raw in raw_features])


def layer_names(buffer: bytes) -> list[str]:
    """Los nombres de las capas de una tesela, sin leer sus figuras.

    Args:
        buffer: La tesela sin comprimir.

    Returns:
        Los nombres en el orden en que vienen.
    """
    return [
        _layer_name(raw)
        for number, _wire, raw in _fields(buffer)
        if number == _TILE_LAYER and isinstance(raw, bytes)
    ]


def texts(buffer: bytes, keys: Collection[str]) -> set[str]:
    """Los textos de unas propiedades en toda la tesela, sin leer geometrías.

    Sirve para saber qué letras pueden salir en el mapa (``name``,
    ``name:es``…): solo recorre las propiedades de cada figura, que es mucho
    más rápido que ``decode``.

    Args:
        buffer: La tesela sin comprimir.
        keys: Las propiedades que se escriben en el mapa.

    Returns:
        Los valores de texto de esas propiedades.

    Raises:
        VectorTileError: Si la tesela está dañada.
    """
    found: set[str] = set()
    for number, _wire, raw in _fields(buffer):
        if number == _TILE_LAYER and isinstance(raw, bytes):
            found |= _layer_texts(raw, keys)
    return found


def _layer_texts(buffer: bytes, keys: Collection[str]) -> set[str]:
    """Los textos de unas propiedades en una capa (ver ``texts``)."""
    layer_keys: list[str] = []
    values: list[PropertyValue | None] = []
    features: list[bytes] = []
    for number, _wire, raw in _fields(buffer):
        if number == _LAYER_KEY and isinstance(raw, bytes):
            layer_keys.append(raw.decode("utf-8", errors="replace"))
        elif number == _LAYER_VALUE and isinstance(raw, bytes):
            values.append(_value(raw))
        elif number == _LAYER_FEATURE and isinstance(raw, bytes):
            features.append(raw)
    wanted = {index for index, key in enumerate(layer_keys) if key in keys}
    found: set[str] = set()
    if not wanted:
        return found
    for feature in features:
        for number, _wire, raw in _fields(feature):
            if number != _FEATURE_TAGS or not isinstance(raw, bytes):
                continue
            tags = _packed(raw)
            for index in range(0, len(tags) - 1, 2):
                if tags[index] in wanted and tags[index + 1] < len(values):
                    text = values[tags[index + 1]]
                    if isinstance(text, str):
                        found.add(text)
    return found


def decode(buffer: bytes, only: Collection[str] | None = None) -> list[Layer]:
    """Lee una tesela vectorial (ya sin gzip).

    Args:
        buffer: Los bytes de la tesela.
        only: Si se da, solo se leen las figuras de esas capas (las demás
            ni se recorren: una tesela del centro de la ciudad trae miles de
            edificios que el PDF no dibuja).

    Returns:
        Sus capas, en el orden en que vienen.

    Raises:
        VectorTileError: Si la tesela está dañada.
    """
    layers: list[Layer] = []
    for number, _wire, raw in _fields(buffer):
        if number != _TILE_LAYER or not isinstance(raw, bytes):
            continue
        if only is not None and _layer_name(raw) not in only:
            continue
        layers.append(_layer(raw))
    return layers
