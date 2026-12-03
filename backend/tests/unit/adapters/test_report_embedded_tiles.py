"""``embedded_tiles``: qué calles viajan dentro del HTML y cuándo se deja de pedir.

Sin internet: un falso hace de servicio de teselas y cuenta lo que se le pide.
Las coordenadas son inventadas (una zona cualquiera de la Ciudad de México).
"""

import base64
import itertools
import math
import threading

from app.adapters.reports import embedded_tiles as et
from app.adapters.reports.basemap import WORKERS

# Tres consultas inventadas a unos cientos de metros entre sí.
POINTS = [(19.4000, -99.1500), (19.4030, -99.1470), (19.3980, -99.1530)]
# Una imagen chica cualquiera: al módulo solo le importan los bytes.
TILE = b"\x89PNG-tesela"


class CountingTiles:
    """Servicio de teselas falso: responde ``image`` y anota qué se pidió."""

    def __init__(self, image: bytes | None = TILE) -> None:
        self.image = image
        self.asked: list[tuple[int, int, int]] = []
        self._lock = threading.Lock()

    def __call__(self, z: int, x: int, y: int) -> bytes | None:
        with self._lock:
            self.asked.append((z, x, y))
        return self.image


def _contains(key: tuple[int, int, int], lat: float, lng: float) -> bool:
    zoom, x, y = key
    return et._tile_x(lng, zoom) == x and et._tile_y(lat, zoom) == y


def test_fit_zoom_de_una_zona_de_3_km() -> None:
    lat, lng = POINTS[0]
    d_lat, d_lng = et._degrees(1500.0, lat)

    zoom = et.fit_zoom((lng - d_lng, lat - d_lat, lng + d_lng, lat + d_lat))

    # El ejemplo del docstring: 3 × 3 o 3 × 4 teselas del 15, unas 6 × 6 del 16.
    assert zoom == 15


def test_primero_el_contexto_y_luego_el_detalle_de_cerca_a_lejos() -> None:
    wanted = et.wanted_tiles(POINTS)

    fit = et.fit_zoom(et.padded_bounds(POINTS))
    zooms = [z for z, _, _ in wanted]
    assert len(set(wanted)) == len(wanted)
    assert min(zooms) == fit - et.CONTEXT_LEVELS
    assert max(zooms) == et.DETAIL_MAX_ZOOM
    # El contexto (hasta el encuadre) va completo antes que cualquier detalle.
    first_detail = next(i for i, z in enumerate(zooms) if z > fit)
    assert all(z <= fit for z in zooms[:first_detail])
    assert all(z > fit for z in zooms[first_detail:])
    # La tesela donde cae cada sitio, en cada zoom de detalle, va antes que
    # cualquier tesela de detalle que no tenga un sitio.
    detail = wanted[first_detail:]
    with_site = [any(_contains(key, lat, lng) for lat, lng in POINTS) for key in detail]
    assert with_site == sorted(with_site, reverse=True)
    assert sum(with_site) >= et.DETAIL_MAX_ZOOM - fit


def test_el_detalle_se_mide_en_teselas_de_su_zoom() -> None:
    lat, lng = POINTS[0]

    for zoom in (14, et.DETAIL_MAX_ZOOM):
        near = et._near_sites([(lat, lng)], zoom)
        # El mismo radio en pantalla en cada zoom: la cruz de 5 + 5 - 1 y las
        # cuatro diagonales siempre caen; las esquinas, según dónde cae el
        # sitio dentro de su tesela.
        reach = math.ceil(et.DETAIL_RADIUS_TILES)
        assert 13 <= len(near) <= (2 * reach + 1) ** 2
        assert near[(et._tile_x(lng, zoom), et._tile_y(lat, zoom))] == 0.0
        assert max(near.values()) <= et.DETAIL_RADIUS_TILES


def test_las_teselas_van_en_base64_con_su_zona_y_sus_zooms() -> None:
    fetch = CountingTiles()

    tiles = et.embed_tiles(POINTS, fetch)

    assert tiles is not None
    assert len(tiles.tiles) == len(et.wanted_tiles(POINTS))
    assert {base64.b64decode(image) for image in tiles.tiles.values()} == {TILE}
    assert tiles.size_bytes == len(TILE) * len(tiles.tiles)
    assert tiles.max_zoom == et.DETAIL_MAX_ZOOM
    west, south, east, north = tiles.bounds
    assert all(west < lng < east and south < lat < north for lat, lng in POINTS)
    for key in tiles.tiles:
        zoom, x, y = (int(part) for part in key.split("/"))
        assert tiles.min_zoom <= zoom <= tiles.max_zoom
        assert 0 <= x < 2**zoom
        assert 0 <= y < 2**zoom


def test_sin_puntos_no_se_pide_nada() -> None:
    fetch = CountingTiles()

    assert et.embed_tiles([], fetch) is None
    assert fetch.asked == []


def test_sin_internet_se_rinde_al_primer_bloque() -> None:
    fetch = CountingTiles(image=None)

    assert et.embed_tiles(POINTS, fetch) is None
    # Un solo bloque de pedidos en paralelo, no uno por cada tesela.
    assert len(fetch.asked) == WORKERS


def test_respeta_el_tope_de_bytes_y_se_queda_con_lo_mas_importante() -> None:
    big = bytes(et.MAX_EMBEDDED_BYTES // 3)
    fetch = CountingTiles(image=big)

    tiles = et.embed_tiles(POINTS, fetch)

    assert tiles is not None
    assert len(tiles.tiles) == 3
    assert tiles.size_bytes <= et.MAX_EMBEDDED_BYTES
    # Las que caben son las primeras de la lista: el contexto más abierto.
    first = [f"{z}/{x}/{y}" for z, x, y in et.wanted_tiles(POINTS)[:3]]
    assert list(tiles.tiles) == first
    # Al llenarse deja de pedir: a lo más el bloque en el que se llenó.
    assert len(fetch.asked) <= 2 * WORKERS


def test_respeta_el_tope_de_teselas() -> None:
    # Puntos regados en una cuadrícula de ~10 km: se quieren más teselas que el tope.
    spread = [
        (19.30 + 0.01 * i, -99.20 + 0.01 * j) for i, j in itertools.product(range(10), range(10))
    ]
    assert len(et.wanted_tiles(spread)) > et.MAX_EMBEDDED_TILES

    tiles = et.embed_tiles(spread, CountingTiles())

    assert tiles is not None
    assert len(tiles.tiles) == et.MAX_EMBEDDED_TILES


def test_deja_de_pedir_pasado_el_tiempo_maximo() -> None:
    fetch = CountingTiles()
    ticks = itertools.count(step=et.EMBED_DEADLINE_SECONDS)

    tiles = et.embed_tiles(POINTS, fetch, clock=lambda: float(next(ticks)))

    # Arranca en 0, el primer bloque va a tiempo y el siguiente ya no.
    assert tiles is not None
    assert len(fetch.asked) == WORKERS
    assert len(tiles.tiles) == WORKERS
