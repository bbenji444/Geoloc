"""``pmtiles_file``: el lector mínimo de PMTiles v3 del mapa base propio.

Los ``tile_id`` se contrastan con los ejemplos de la especificación y de la
librería de referencia (``pmtiles`` de JavaScript, la que usa el globo); los
archivos de prueba los escribe ``fake_basemap`` en una carpeta temporal.
"""

import gzip
from pathlib import Path

import pytest

from app.adapters.reports.pmtiles_file import (
    HEADER_BYTES,
    Compression,
    PMTilesError,
    PMTilesFile,
    TileType,
    find_entry,
    parse_directory,
    parse_header,
    zxy_to_tile_id,
)
from tests.unit.fake_basemap import FakeFeature, encode_tile, write_pmtiles

# Unas teselas cualquiera de la Ciudad de México en tres zooms.
TILES = {
    (12, 919, 1824): encode_tile({"roads": [FakeFeature(2, {"name": "Doce"}, [[(0, 0), (9, 9)]])]}),
    (13, 1839, 3649): encode_tile(
        {"roads": [FakeFeature(2, {"name": "Trece"}, [[(1, 1), (5, 5)]])]}
    ),
    (14, 3678, 7298): encode_tile(
        {"water": [FakeFeature(3, {"kind": "lake"}, [[(0, 0), (0, 8), (8, 8)]])]}
    ),
    (14, 3679, 7298): encode_tile({"places": [FakeFeature(1, {"name": "Ñandú"}, [[(4, 4)]])]}),
    (14, 3678, 7299): encode_tile(
        {"earth": [FakeFeature(3, {"kind": "earth"}, [[(0, 0), (0, 9), (9, 9)]])]}
    ),
}


def test_tile_id_de_los_ejemplos_de_la_especificacion() -> None:
    assert zxy_to_tile_id(0, 0, 0) == 0
    assert [zxy_to_tile_id(1, x, y) for x, y in ((0, 0), (0, 1), (1, 1), (1, 0))] == [1, 2, 3, 4]
    assert zxy_to_tile_id(2, 0, 0) == 5


@pytest.mark.parametrize("zoom", [1, 5, 14, 20])
def test_cada_zoom_ocupa_su_rango_de_tile_id(zoom: int) -> None:
    first = ((1 << (2 * zoom)) - 1) // 3
    last = ((1 << (2 * (zoom + 1))) - 1) // 3 - 1
    side = (1 << zoom) - 1

    # La curva de Hilbert empieza en la esquina de arriba a la izquierda y
    # termina en la de arriba a la derecha.
    assert zxy_to_tile_id(zoom, 0, 0) == first
    assert zxy_to_tile_id(zoom, side, 0) == last
    assert first < zxy_to_tile_id(zoom, side, side) < last


def test_tile_id_fuera_de_rango() -> None:
    with pytest.raises(ValueError, match="no existe"):
        zxy_to_tile_id(2, 4, 0)
    with pytest.raises(ValueError, match="Zoom"):
        zxy_to_tile_id(32, 0, 0)


def test_lee_cada_tesela_tal_cual_se_guardo(tmp_path: Path) -> None:
    path = tmp_path / "mapa.pmtiles"
    write_pmtiles(path, TILES, metadata={"name": "prueba", "vector_layers": []})

    archive = PMTilesFile(path)
    try:
        assert archive.header.tile_type is TileType.MVT
        assert archive.header.tile_compression is Compression.GZIP
        assert (archive.header.min_zoom, archive.header.max_zoom) == (12, 14)
        assert archive.header.bounds == pytest.approx((-118.5, 14.5, -86.7, 32.8))
        assert archive.metadata()["name"] == "prueba"
        for (z, x, y), content in TILES.items():
            stored = archive.tile(z, x, y)
            assert stored is not None
            assert gzip.decompress(stored) == content
        # Una que no está, una de un zoom que el archivo no trae.
        assert archive.tile(14, 3680, 7298) is None
        assert archive.tile(11, 459, 912) is None
    finally:
        archive.close()


def test_sigue_los_directorios_hoja(tmp_path: Path) -> None:
    path = tmp_path / "hojas.pmtiles"
    write_pmtiles(path, TILES, leaf_size=2, compress=False)

    archive = PMTilesFile(path)
    try:
        assert archive.header.leaf_length > 0
        assert archive.header.tile_compression is Compression.NONE
        for (z, x, y), content in TILES.items():
            assert archive.tile(z, x, y) == content
        assert archive.tile(13, 1838, 3649) is None
    finally:
        archive.close()


def test_directorio_con_renglones_seguidos_y_repetidos() -> None:
    # Tres renglones: 10 (dos teselas iguales), 15 justo después y 20 en otro lado.
    raw = bytes([3, 10, 5, 5, 2, 1, 1, 100, 50, 7, 1, 0, 101])

    entries = parse_directory(raw)

    assert [(e.tile_id, e.offset, e.length, e.run_length) for e in entries] == [
        (10, 0, 100, 2),
        (15, 100, 50, 1),
        (20, 100, 7, 1),
    ]
    assert find_entry(entries, 11) is entries[0]
    assert find_entry(entries, 12) is None
    assert find_entry(entries, 9) is None
    assert find_entry(entries, 20) is entries[2]


def test_no_es_un_pmtiles() -> None:
    with pytest.raises(PMTilesError, match="No es"):
        parse_header(b"\x89PNG" + bytes(HEADER_BYTES))
    with pytest.raises(PMTilesError, match="versión 2"):
        parse_header(b"PMTiles" + bytes([2]) + bytes(HEADER_BYTES))
