"""``vector_tile``: el lector mínimo de Mapbox Vector Tile 2.1.

Las geometrías se contrastan con los ejemplos de la especificación (sección
4.3); las teselas completas las escribe ``fake_basemap``.
"""

import pytest

from app.adapters.reports.vector_tile import (
    GeometryType,
    VectorTileError,
    decode,
    decode_geometry,
    layer_names,
    texts,
)
from tests.unit.fake_basemap import (
    AVENUE,
    NEIGHBOURHOOD,
    POINT,
    STREET,
    FakeFeature,
    encode_tile,
    town_tile,
)


def test_geometrias_de_los_ejemplos_de_la_especificacion() -> None:
    assert decode_geometry([9, 50, 34], GeometryType.POINT) == [[(25, 17)]]
    assert decode_geometry([17, 10, 14, 3, 9], GeometryType.POINT) == [[(5, 7)], [(3, 2)]]
    assert decode_geometry([9, 4, 4, 18, 0, 16, 16, 0], GeometryType.LINESTRING) == [
        [(2, 2), (2, 10), (10, 10)]
    ]
    assert decode_geometry([9, 6, 12, 18, 10, 12, 24, 44, 15], GeometryType.POLYGON) == [
        [(3, 6), (8, 12), (20, 34), (3, 6)]
    ]


def test_geometria_danada() -> None:
    with pytest.raises(VectorTileError, match="faltan"):
        decode_geometry([9, 4], GeometryType.POINT)
    with pytest.raises(VectorTileError, match="Comando"):
        decode_geometry([12, 0, 0], GeometryType.POINT)


def test_lee_capas_figuras_y_propiedades() -> None:
    tile = town_tile(0.5, 0.25)

    layers = {layer.name: layer for layer in decode(tile)}

    assert set(layers) == {"earth", "landuse", "water", "roads", "places"}
    roads = layers["roads"].features
    assert layers["roads"].extent == 4096
    assert roads[0].type is GeometryType.LINESTRING
    assert roads[0].properties == {"kind": "major_road", "name": AVENUE, "name:es": AVENUE}
    assert roads[0].geometry == [[(0, 1024), (2048, 1024), (4096, 1024)]]
    place = layers["places"].features[0]
    assert place.type is GeometryType.POINT
    assert place.geometry == [[(2048, 1024)]]
    # El anillo de un polígono se cierra con su primer punto.
    ring = layers["landuse"].features[0].geometry[0]
    assert ring[0] == ring[-1]


def test_solo_las_capas_pedidas() -> None:
    tile = town_tile(0.5, 0.5)

    assert [layer.name for layer in decode(tile, only={"roads"})] == ["roads"]
    assert layer_names(tile) == ["earth", "landuse", "water", "roads", "places"]


def test_los_textos_de_las_etiquetas_sin_leer_geometrias() -> None:
    tile = town_tile(0.5, 0.5)

    assert texts(tile, {"name", "name:es"}) == {AVENUE, STREET, NEIGHBOURHOOD, "Lago Prueba"}
    assert texts(tile, {"ref"}) == set()


def test_valores_de_todos_los_tipos() -> None:
    tile = encode_tile(
        {"pois": [FakeFeature(POINT, {"min_zoom": -3, "rank": 2.5, "open": True}, [[(1, 1)]])]}
    )

    feature = decode(tile)[0].features[0]

    assert feature.properties == {"min_zoom": -3, "rank": 2.5, "open": True}
    assert isinstance(feature.properties["open"], bool)


def test_tesela_cortada() -> None:
    tile = town_tile(0.5, 0.5)

    with pytest.raises(VectorTileError):
        decode(tile[: len(tile) // 2])
