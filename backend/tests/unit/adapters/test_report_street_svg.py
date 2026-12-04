"""``street_svg``: las calles del PDF, dibujadas desde el mapa base propio.

Con el mapa base de prueba de ``fake_basemap``: una avenida y una calle que
se cruzan en el sitio, una colonia, un lago y un parque. Nada sale a internet.
"""

from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path

import pytest

from app.adapters.reports.basemap import Basemap
from app.adapters.reports.street_svg import Box, Canvas, street_ground, street_svg, tile_zoom
from tests.unit.fake_basemap import AVENUE, NEIGHBOURHOOD, STREET, make_basemap_dir, town_tiles

SITE = (19.4000, -99.1500)
WIDTH, HEIGHT = 1000.0, 560.0
# Un lienzo de ~1 km de ancho alrededor del sitio: zoom de calle.
HALF_LNG, HALF_LAT = 0.005, 0.0028


def _canvas(lat: float = SITE[0], lng: float = SITE[1]) -> Canvas:
    north, south = lat + HALF_LAT, lat - HALF_LAT
    west, east = lng - HALF_LNG, lng + HALF_LNG

    def to_canvas(point_lat: float, point_lng: float) -> tuple[float, float]:
        return (
            (point_lng - west) / (east - west) * WIDTH,
            (north - point_lat) / (north - south) * HEIGHT,
        )

    return Canvas(WIDTH, HEIGHT, to_canvas, north, south, west, east)


@pytest.fixture
def basemap(tmp_path: Path) -> Iterator[Basemap]:
    opened = Basemap.open(make_basemap_dir(tmp_path, town_tiles([SITE])))
    assert opened is not None
    yield opened
    opened.close()


def test_el_zoom_de_las_teselas_no_pasa_del_mapa_base() -> None:
    assert tile_zoom(_canvas(), 14) == 14
    # Un lienzo de todo el país pide un zoom abierto.
    country = Canvas(WIDTH, HEIGHT, _canvas().to_canvas, 32.7, 14.5, -118.4, -86.7)
    assert tile_zoom(country, 14) < 8


def test_calles_agua_parque_y_nombres(basemap: Basemap) -> None:
    streets = street_svg(_canvas(), basemap)

    shapes = "".join(streets.shapes)
    labels = "".join(streets.labels)
    assert streets.shapes
    assert all(shape.startswith("<path ") for shape in streets.shapes)
    # Las calles con su borde y su relleno, del estilo claro del globo.
    assert 'stroke-linecap="round"' in shapes
    assert "<image" not in shapes
    # Los nombres: la colonia en mayúsculas y las dos calles, con su halo.
    assert NEIGHBOURHOOD.upper() in labels
    assert AVENUE in labels
    assert STREET in labels
    assert labels.count(f">{AVENUE}<") == 2
    assert "rotate(" in labels
    assert street_ground().startswith("#")


def test_los_nombres_van_en_orbitron_400(basemap: Basemap) -> None:
    labels = street_svg(_canvas(), basemap).labels

    assert labels
    # Cada nombre son dos ``<text>`` (halo y letra), los dos en 400.
    assert all(label.count('font-weight="400"') == 2 for label in labels)
    assert "Roboto" not in "".join(labels)


def test_ningun_nombre_cae_donde_va_la_escala_o_el_norte(basemap: Basemap) -> None:
    whole = _canvas()
    # Todo el lienzo ocupado (como si la escala lo tapara): no cabe ningún nombre.
    covered = replace(whole, keep_clear=(Box(0, 0, WIDTH, HEIGHT),))

    assert street_svg(whole, basemap).labels
    streets = street_svg(covered, basemap)
    assert streets.shapes
    assert streets.labels == []


def test_fuera_del_mapa_base_no_hay_calles(basemap: Basemap) -> None:
    streets = street_svg(_canvas(40.4168, -3.7038), basemap)

    assert streets.shapes == []
    assert streets.labels == []
