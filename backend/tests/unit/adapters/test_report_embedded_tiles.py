"""``embedded_tiles``: qué parte del mapa base propio viaja dentro del HTML.

El mapa base es el de prueba de ``fake_basemap`` (en una carpeta temporal);
nada sale a internet. Las coordenadas son inventadas (una zona cualquiera de
la Ciudad de México).
"""

import base64
import gzip
import itertools
import math
from collections.abc import Iterator
from pathlib import Path

import pytest

from app.adapters.reports import embedded_tiles as et
from app.adapters.reports.basemap import Basemap, tile_fx, tile_fy
from tests.unit.fake_basemap import FONTS, make_basemap_dir, town_tiles

# Tres consultas inventadas a unos cientos de metros entre sí.
POINTS = [(19.4000, -99.1500), (19.4030, -99.1470), (19.3980, -99.1530)]
# Otras tres, a unos 7 km: el encuadre queda abajo del zoom 14.
SPREAD = [(19.4000, -99.1500), (19.4300, -99.1200), (19.3700, -99.1800)]
MAX_ZOOM = 14


@pytest.fixture
def basemap(tmp_path: Path) -> Iterator[Basemap]:
    opened = Basemap.open(make_basemap_dir(tmp_path, town_tiles(POINTS)))
    assert opened is not None
    yield opened
    opened.close()


def _contains(key: tuple[int, int, int], lat: float, lng: float) -> bool:
    zoom, x, y = key
    return math.floor(tile_fx(lng, zoom)) == x and math.floor(tile_fy(lat, zoom)) == y


@pytest.mark.parametrize(("side_m", "zoom"), [(3000.0, 14), (6000.0, 13)])
def test_fit_zoom_de_una_zona(side_m: float, zoom: int) -> None:
    lat, lng = POINTS[0]
    d_lat, d_lng = et._degrees(side_m / 2, lat)

    # El ejemplo del docstring: 3 km son ~670 px en el 14; 6 km, ~1330 (no
    # caben en 1024) y ~670 en el 13.
    assert et.fit_zoom((lng - d_lng, lat - d_lat, lng + d_lng, lat + d_lat), MAX_ZOOM) == zoom


def test_una_zona_chica_va_completa_hasta_el_zoom_14() -> None:
    # Tres consultas a unos cientos de metros: el encuadre ya es el 14, así
    # que todo es contexto (la zona completa en cada zoom).
    wanted = et.wanted_tiles(POINTS, MAX_ZOOM)

    assert et.fit_zoom(et.padded_bounds(POINTS), MAX_ZOOM) == MAX_ZOOM
    assert [z for z, _, _ in wanted] == sorted(z for z, _, _ in wanted)
    assert {z for z, _, _ in wanted} == set(range(MAX_ZOOM - et.CONTEXT_LEVELS, MAX_ZOOM + 1))


def test_primero_el_contexto_y_luego_el_detalle_de_cerca_a_lejos() -> None:
    wanted = et.wanted_tiles(SPREAD, MAX_ZOOM)

    fit = et.fit_zoom(et.padded_bounds(SPREAD), MAX_ZOOM)
    assert fit < MAX_ZOOM - 1
    zooms = [z for z, _, _ in wanted]
    assert len(set(wanted)) == len(wanted)
    assert min(zooms) == fit - et.CONTEXT_LEVELS
    assert max(zooms) == MAX_ZOOM
    # El contexto (hasta el encuadre) va completo antes que cualquier detalle.
    first_detail = next(i for i, z in enumerate(zooms) if z > fit)
    assert all(z <= fit for z in zooms[:first_detail])
    assert all(z > fit for z in zooms[first_detail:])
    # La tesela donde cae cada sitio, en cada zoom de detalle, va antes que
    # cualquier tesela de detalle que no tenga un sitio.
    detail = wanted[first_detail:]
    with_site = [any(_contains(key, lat, lng) for lat, lng in SPREAD) for key in detail]
    assert with_site == sorted(with_site, reverse=True)
    assert sum(with_site) >= MAX_ZOOM - fit


def test_el_detalle_se_mide_en_teselas_de_su_zoom() -> None:
    lat, lng = POINTS[0]

    for zoom in (12, MAX_ZOOM):
        near = et._near_sites([(lat, lng)], zoom)
        # El mismo radio en pantalla en cada zoom: la cruz y las cuatro
        # diagonales siempre caen; las esquinas, según dónde cae el sitio.
        reach = math.ceil(et.DETAIL_RADIUS_TILES)
        assert 13 <= len(near) <= (2 * reach + 1) ** 2
        here = (math.floor(tile_fx(lng, zoom)), math.floor(tile_fy(lat, zoom)))
        assert near[here] == 0.0
        assert max(near.values()) <= et.DETAIL_RADIUS_TILES


def test_las_teselas_van_en_base64_con_su_zona_letras_e_iconos(basemap: Basemap) -> None:
    embedded = et.embed_basemap(POINTS, basemap)

    wanted = et.wanted_tiles(POINTS, MAX_ZOOM, basemap.min_zoom)
    assert [tuple(int(part) for part in key.split("/")) for key in embedded.tiles] == wanted
    assert embedded.gzip
    # Tal cual vienen en el archivo (gzip): la página las abre.
    for key, encoded in embedded.tiles.items():
        z, x, y = (int(part) for part in key.split("/"))
        assert gzip.decompress(base64.b64decode(encoded)) == basemap.raw_tile(z, x, y)
    assert embedded.size_bytes == sum(len(base64.b64decode(t)) for t in embedded.tiles.values())
    assert embedded.max_zoom == MAX_ZOOM
    assert embedded.min_zoom == min(z for z, _, _ in wanted)
    west, south, east, north = embedded.bounds
    assert all(west < lng < east and south < lat < north for lat, lng in POINTS)
    # «Calle Kőrösi» pide el bloque 256-511 de cada letra, además del 0-255.
    assert set(embedded.glyphs) == {
        f"{font}/{block}" for font in FONTS for block in ("0-255", "256-511")
    }
    assert set(embedded.sprites) == {"1", "2"}
    assert base64.b64decode(embedded.sprites["1"]["image"]).startswith(b"\x89PNG-dark")


def test_sin_puntos_no_van_teselas_pero_si_letras(basemap: Basemap) -> None:
    embedded = et.embed_basemap([], basemap)

    assert embedded.tiles == {}
    assert embedded.size_bytes == 0
    assert {key.split("/")[1] for key in embedded.glyphs} == {"0-255"}
    assert embedded.sprites


def test_fuera_del_mapa_base_no_van_teselas(basemap: Basemap) -> None:
    # Madrid: el mapa base de prueba (como el de México) no lo trae.
    embedded = et.embed_basemap([(40.4168, -3.7038)], basemap)

    assert embedded.tiles == {}


def test_respeta_el_tope_de_bytes_y_se_queda_con_lo_mas_importante(
    basemap: Basemap, monkeypatch: pytest.MonkeyPatch
) -> None:
    sizes = [len(basemap.tile(*key) or b"") for key in et.wanted_tiles(POINTS, MAX_ZOOM)]
    monkeypatch.setattr(et, "MAX_EMBEDDED_BYTES", sum(sizes[:3]))

    embedded = et.embed_basemap(POINTS, basemap)

    assert len(embedded.tiles) == 3
    assert embedded.size_bytes == sum(sizes[:3])
    # Las que caben son las primeras de la lista: el contexto más abierto.
    first = [f"{z}/{x}/{y}" for z, x, y in et.wanted_tiles(POINTS, MAX_ZOOM)[:3]]
    assert list(embedded.tiles) == first


def test_respeta_el_tope_de_teselas(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Puntos regados en una cuadrícula de ~2 km: se quieren más teselas que el tope.
    spread = [
        (19.39 + 0.002 * i, -99.16 + 0.002 * j) for i, j in itertools.product(range(10), range(10))
    ]
    monkeypatch.setattr(et, "MAX_EMBEDDED_TILES", 20)
    assert len(et.wanted_tiles(spread, MAX_ZOOM)) > et.MAX_EMBEDDED_TILES
    basemap = Basemap.open(make_basemap_dir(tmp_path, town_tiles(spread)))
    assert basemap is not None

    embedded = et.embed_basemap(spread, basemap)

    assert len(embedded.tiles) == et.MAX_EMBEDDED_TILES
    basemap.close()
