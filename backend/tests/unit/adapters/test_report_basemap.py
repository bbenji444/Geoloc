"""El mapa base propio de los reportes (``basemap.py``), con una carpeta de prueba.

``fake_basemap`` arma en una carpeta temporal lo mismo que trae
``geodata/output``: el PMTiles, las letras y los íconos. Nada sale a internet.
"""

import gzip
import logging
from collections.abc import Iterator
from pathlib import Path

import pytest

from app.adapters.reports.basemap import (
    BASEMAP_FILE,
    Basemap,
    basemap_style,
    fontstacks,
    glyph_blocks,
    label_keys,
    tile_fx,
    tile_fy,
    tile_lat,
    tile_lng,
)
from tests.unit.fake_basemap import (
    AVENUE,
    FONTS,
    glyph_bytes,
    make_basemap_dir,
    town_tile,
    write_pmtiles,
)

KEY = (14, 3678, 7298)


@pytest.fixture
def basemap(tmp_path: Path) -> Iterator[Basemap]:
    opened = Basemap.open(make_basemap_dir(tmp_path, {KEY: town_tile(0.5, 0.5)}))
    assert opened is not None
    yield opened
    opened.close()


def test_sin_la_carpeta_no_hay_mapa_base_y_queda_en_el_log(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.WARNING):
        assert Basemap.open(tmp_path / "no-existe") is None
    assert "report.basemap_unavailable" in caplog.text
    assert Basemap.open(None) is None


def test_un_archivo_que_no_es_pmtiles_no_rompe_nada(tmp_path: Path) -> None:
    (tmp_path / BASEMAP_FILE).write_bytes(b"no soy un mapa" * 20)

    assert Basemap.open(tmp_path) is None


def test_lee_teselas_letras_e_iconos(basemap: Basemap) -> None:
    assert basemap.gzip
    assert (basemap.min_zoom, basemap.max_zoom) == (14, 14)
    stored = basemap.tile(*KEY)
    assert stored is not None
    assert gzip.decompress(stored) == basemap.raw_tile(*KEY) == town_tile(0.5, 0.5)
    assert basemap.tile(14, 3679, 7298) is None
    roads = basemap.layers(*KEY, frozenset({"roads"}))
    assert [layer.name for layer in roads] == ["roads"]
    assert roads[0].features[0].properties["name"] == AVENUE
    # La segunda vez sale de memoria: el mismo objeto.
    assert basemap.layers(*KEY, frozenset({"roads"})) is roads
    assert basemap.glyphs("Noto Sans Regular", 0) == glyph_bytes("Noto Sans Regular", 0)
    assert basemap.glyphs("Noto Sans Regular", 512) is None
    dark = basemap.sprite("dark", 2)
    assert dark is not None
    assert "pin" in dark.index
    assert dark.image.startswith(b"\x89PNG")
    assert basemap.sprite("sepia", 1) is None


def test_teselas_sin_gzip(tmp_path: Path) -> None:
    write_pmtiles(tmp_path / BASEMAP_FILE, {KEY: town_tile(0.5, 0.5)}, compress=False)

    basemap = Basemap.open(tmp_path)

    assert basemap is not None
    assert not basemap.gzip
    assert basemap.raw_tile(*KEY) == basemap.tile(*KEY) == town_tile(0.5, 0.5)
    basemap.close()


def test_el_estilo_del_globo_y_lo_que_escribe() -> None:
    style = basemap_style()

    assert style["source"] == "base"
    assert all(layer.get("source", "base") == "base" for layer in style["layers"])
    assert {"name", "name:es"} <= label_keys(style)
    assert fontstacks(style) == frozenset(FONTS)
    assert style["flavors"]["dark"]["earth"].startswith("#")
    assert style["flavors"]["light"]["earth"].startswith("#")


def test_los_bloques_de_letras_que_hacen_falta() -> None:
    # 0-255 siempre (el español completo); «ő» (U+0151) pide el 256-511.
    assert glyph_blocks(set()) == [0]
    assert glyph_blocks({"Ñandú", "Coyoacán"}) == [0]
    blocks = sorted({ord("東") // 256 * 256, ord("京") // 256 * 256})
    assert glyph_blocks({"Kőrösi", "東京"}) == [0, 256, *blocks]


def test_ida_y_vuelta_de_grados_a_teselas() -> None:
    lat, lng = 19.4326, -99.1332

    assert tile_lng(tile_fx(lng, 14), 14) == pytest.approx(lng)
    assert tile_lat(tile_fy(lat, 14), 14) == pytest.approx(lat)
    # El meridiano 0 y el ecuador parten el mundo en cuatro teselas en el zoom 1.
    assert (tile_fx(0.0, 1), tile_fy(0.0, 1)) == pytest.approx((1.0, 1.0))
