"""Las calles de fondo del mapa del PDF (``basemap.py``), sin salir a internet.

Las teselas vienen de un falso que cuenta qué se pidió; las coordenadas son
inventadas alrededor del Zócalo.
"""

import math

from app.adapters.reports.basemap import MAX_TILES, Canvas, basemap_images, zoom_for

PNG = b"\x89PNG\r\n\x1a\nfalso"
WIDTH, HEIGHT = 1000.0, 560.0
NORTH, SOUTH, WEST, EAST = 19.45, 19.42, -99.16, -99.12


def _canvas(west: float = WEST, east: float = EAST) -> Canvas:
    def to_canvas(lat: float, lng: float) -> tuple[float, float]:
        return (lng - west) / (east - west) * WIDTH, (NORTH - lat) / (NORTH - SOUTH) * HEIGHT

    return Canvas(WIDTH, HEIGHT, to_canvas, NORTH, SOUTH, west, east)


def test_el_zoom_sale_de_lo_ancho_del_lienzo() -> None:
    # 0.04° en 1000 unidades a 1.5 px por unidad: log2(1500·360 / (0.04·256)) ≈ 15.7.
    assert zoom_for(_canvas()) == round(math.log2(1500 * 360 / (0.04 * 256)))


def test_cada_tesela_bajada_es_una_imagen_que_cubre_el_lienzo() -> None:
    asked: list[tuple[int, int, int]] = []

    def fetch(z: int, x: int, y: int) -> bytes | None:
        asked.append((z, x, y))
        return PNG

    images = basemap_images(_canvas(), fetch)

    assert len(images) == len(asked) > 0
    assert len(asked) <= MAX_TILES
    assert all(image.startswith('<image href="data:image/png;base64,') for image in images)
    assert len({z for z, _, _ in asked}) == 1


def test_sin_internet_no_hay_calles() -> None:
    assert basemap_images(_canvas(), lambda _z, _x, _y: None) == []


def test_un_lienzo_enorme_baja_el_zoom_hasta_caber_en_el_tope() -> None:
    asked: list[tuple[int, int, int]] = []

    def fetch(z: int, x: int, y: int) -> bytes | None:
        asked.append((z, x, y))
        return PNG

    # Un lienzo angosto en grados pero alto en zoom: el tope manda.
    basemap_images(Canvas(5000.0, 5000.0, _canvas().to_canvas, NORTH, SOUTH, WEST, EAST), fetch)

    assert 0 < len(asked) <= MAX_TILES
