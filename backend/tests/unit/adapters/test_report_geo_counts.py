"""El mapa de calor del reporte: cuántas geos se registraron en cada sitio.

Benji, 04/12/2026: los puntos calientes son donde más geolocalizaciones se
registraron, «de menos geos a más geos» (antes pesaba el tiempo). Con la
carpeta inventada de ``fake_reports`` (todo el historial):

- 5550006666 (A): consultas a los minutos 0, 35, 70 (sin coordenadas), 95,
  140 y 200 después del 01/12/2026 09:00, cada una en otra antena;
- 5550007777 (B): a los minutos 10, 80 y 150, también en antenas distintas.

Así cada sitio tiene una geo y el calor es parejo. ``_repeated_data`` hace que
A vuelva a sus antenas: A1, A2 (otro sector, a metros) y A5 en la primera
(3 geos, de las 09:00 a las 11:20) y A4 y A6 en otra (2 geos, de las 10:35 a
las 12:20); las de B quedan con una cada una.
"""

import io
import itertools
import math
import re
from dataclasses import replace

import pytest
from pypdf import PdfReader

from app.adapters.reports.geo_counts import (
    HEAT_INTENSITY_BY_ZOOM,
    HEAT_LEGEND_HIGH,
    HEAT_LEGEND_LOW,
    HEAT_RADIUS_BY_ZOOM,
    HEAT_RAMP,
    HEAT_UNIT_INTENSITY,
    TOP_PLACES,
    geos_text,
    heat_legend,
    heat_weight,
    max_geos,
    places,
    site_key,
    top_places,
)
from app.adapters.reports.interactive import payload
from app.adapters.reports.render import TEMPLATES_DIR, ReportRenderer
from app.adapters.reports.track_map import heat_color, heat_opacity, heat_svg
from app.adapters.reports.view import NumberView, StopView, number_views
from app.application.ports.reports import ReportData
from app.domain.access import AuthUser, Role
from app.domain.reports import ReportFormat
from tests.unit.fake_reports import DEMO_NUMBER, LOOKUP_ID, point, sample_world

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)
# La primera antena de A y la otra a la que vuelve (``_repeated_data``).
FIRST_SITE = (19.3467, -99.1617)
SECOND_SITE = (19.3700, -99.1650)
# Los colores encendidos de antes (Benji, 04/12/2026: «más mate»).
NEON = ("#00d2ff", "#0090b8", "#ffb020", "#ff3333")


async def _case_data() -> ReportData:
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF)
    return world.documents.seen[-1]


async def _repeated_data() -> ReportData:
    world = await sample_world()
    world.cases.points[DEMO_NUMBER] = [
        point(101, 0, *FIRST_SITE),
        point(102, 35, 19.34671, -99.16172),
        point(103, 70, None, None),
        point(104, 95, *SECOND_SITE),
        point(105, 140, *FIRST_SITE),
        point(106, 200, *SECOND_SITE),
    ]
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF)
    return world.documents.seen[-1]


def _view(demo: NumberView, *coords: tuple[float, float]) -> NumberView:
    """Un número con una consulta por coordenada, 10 min una de otra."""
    stops = tuple(
        StopView(str(order), order, point(order, 10 * order, lat, lng), None, None)
        for order, (lat, lng) in enumerate(coords, start=1)
    )
    return replace(demo, stops=stops)


async def test_cada_consulta_con_coordenadas_es_una_geo_de_su_sitio() -> None:
    views = number_views(await _case_data())

    found = places(views)

    # 5 de A (la A3 no trae coordenadas: no se sabe dónde estaba) y 3 de B.
    assert len(found) == 8
    assert {place.geos for place in found} == {1}
    assert sum(place.geos for place in found) == sum(len(view.located) for view in views)
    assert "A3" not in {tag for place in found for tag in place.tags}
    # Con una geo, la primera y la última son la misma.
    assert all(place.first_at == place.last_at for place in found)


async def test_las_geos_del_mismo_sitio_se_juntan_con_la_primera_y_la_ultima() -> None:
    demo, _ = number_views(await _case_data())
    # Tres consultas en la misma antena (la segunda a metros: otro sector) y
    # una en otra torre.
    view = _view(demo, FIRST_SITE, (19.34671, -99.16172), (19.3600, -99.1600), FIRST_SITE)

    found = places([view])

    assert [(place.tags, place.geos) for place in found] == [(("1", "2", "4"), 3), (("3",), 1)]
    assert found[0].first_at == view.stops[0].point.at
    assert found[0].last_at == view.stops[3].point.at
    assert found[0].key == site_key(0, *FIRST_SITE) == "0:19.3467,-99.1617"
    assert found[0].antenna == "1201 · 330001"
    assert found[0].radius_m == view.stops[0].point.radius_m


async def test_los_sitios_van_del_de_mas_geos_al_de_menos() -> None:
    demo, other = number_views(await _case_data())
    a = _view(demo, FIRST_SITE, SECOND_SITE, FIRST_SITE, FIRST_SITE, (19.3800, -99.1700))
    # B en la misma antena que A: es otro lugar (cada número tiene los suyos).
    b = _view(other, FIRST_SITE, FIRST_SITE, (19.3900, -99.1800))

    ranked = places([a, b])

    assert [(place.number_index, place.geos) for place in ranked] == [
        (0, 3),
        (1, 2),
        (0, 1),
        (0, 1),
        (1, 1),
    ]
    # A igual número de geos: el número de arriba y luego el sitio que salió antes.
    assert [place.tags for place in ranked[2:]] == [("2",), ("5",), ("3",)]
    assert all(x.geos >= y.geos for x, y in itertools.pairwise(ranked))
    assert ranked[1].color == b.color
    assert max_geos(ranked) == 3
    assert max_geos(()) == 0
    assert top_places([a, b], limit=2) == ranked[:2]
    assert len(top_places([a, b])) == TOP_PLACES


def test_el_peso_es_las_geos_entre_las_del_sitio_mas_caliente() -> None:
    # Relativo al reporte: el sitio con más geos vale 1.
    assert heat_weight(3, 12) == 0.25
    assert heat_weight(12, 12) == 1.0
    assert heat_weight(1, 1) == 1.0
    assert heat_weight(2, 3) == pytest.approx(2 / 3)
    # Recortado y sin dividir entre cero.
    assert heat_weight(20, 12) == 1.0
    assert heat_weight(0, 12) == 0.0
    assert heat_weight(5, 0) == 0.0


def test_la_leyenda_va_de_menos_geos_a_mas_geos_con_las_cifras() -> None:
    assert (HEAT_LEGEND_LOW, HEAT_LEGEND_HIGH) == ("Menos geos", "Más geos")
    assert (geos_text(0), geos_text(1), geos_text(2)) == ("0 geos", "1 geo", "2 geos")
    assert heat_legend(12) == ((1 / 12, "1 geo"), (0.5, "6 geos"), (1.0, "12 geos"))
    assert heat_legend(3) == ((1 / 3, "1 geo"), (2 / 3, "2 geos"), (1.0, "3 geos"))
    # Sin marcas repetidas: con 2 la mitad ya es «1 geo».
    assert heat_legend(2) == ((0.5, "1 geo"), (1.0, "2 geos"))
    assert heat_legend(1) == ((1.0, "1 geo"),)
    assert heat_legend(0) == ()


def test_la_rampa_es_mate_y_sube_sin_bajar() -> None:
    # Benji, 04/12/2026: azul acero, azul grisáceo, olivo, ocre y rojo óxido.
    assert HEAT_RAMP == (
        (0.0, "#2f5d78", 0.0),
        (0.15, "#2f5d78", 0.35),
        (0.35, "#4f8aa6", 0.50),
        (0.55, "#8f9e45", 0.65),
        (0.75, "#c4a443", 0.80),
        (1.0, "#a8473a", 0.90),
    )
    weights = [weight for weight, _, _ in HEAT_RAMP]
    opacities = [opacity for _, _, opacity in HEAT_RAMP]
    assert weights == sorted(weights)
    assert opacities == sorted(opacities)
    assert heat_opacity(0.0) == 0.0
    assert heat_opacity(1.0) == 0.90
    assert heat_opacity(heat_weight(1, 12)) < heat_opacity(heat_weight(9, 12))
    assert not {color for _, color, _ in HEAT_RAMP} & set(NEON)


def test_el_color_sale_de_la_rampa() -> None:
    assert heat_color(0.0) == "#2f5d78"
    assert heat_color(0.35) == "#4f8aa6"
    assert heat_color(0.55) == "#8f9e45"
    assert heat_color(0.75) == "#c4a443"
    assert heat_color(1.0) == "#a8473a"
    assert heat_color(heat_weight(12, 12)) == "#a8473a"
    # Fuera de rango se recorta.
    assert heat_color(-1) == heat_color(0.0)
    assert heat_color(3) == heat_color(1.0)
    # Entre dos pasos, una mezcla: ni uno ni otro.
    middle = heat_color(0.65)
    assert re.fullmatch(r"#[0-9a-f]{6}", middle)
    assert middle not in {"#8f9e45", "#c4a443"}


def test_la_intensidad_hace_que_el_centro_valga_su_peso() -> None:
    # El shader de MapLibre multiplica por 1/√(2π) en el centro del núcleo.
    assert HEAT_UNIT_INTENSITY * (1 / math.sqrt(2 * math.pi)) == pytest.approx(1.0)
    # De cerca sin rebaja; de lejos (sitios encimados) más baja.
    factors = [factor for _, factor in HEAT_INTENSITY_BY_ZOOM]
    assert factors[-1] == 1.0
    assert factors == sorted(factors)
    radii = [pixels for _, pixels in HEAT_RADIUS_BY_ZOOM]
    assert radii == sorted(radii)


async def test_el_mapa_de_calor_del_pdf_cuenta_geos() -> None:
    views = number_views(await _repeated_data())
    ranked = places(views)

    svg = heat_svg(views, ranked)

    assert svg is not None
    assert svg.startswith("<svg")
    assert f">{HEAT_LEGEND_LOW}</text>" in svg
    assert f">{HEAT_LEGEND_HIGH}</text>" in svg
    # La leyenda dice las geos de verdad: 1, 2 y las 3 del sitio más caliente.
    for text in ("1 geo", "2 geos", "3 geos"):
        assert f">{text}</text>" in svg
    for rank in range(1, TOP_PLACES + 1):
        assert f">{rank}</text>" in svg
    # El sitio más caliente llega al rojo óxido; nada de colores encendidos.
    assert 'fill="#a8473a"' in svg
    assert not any(color in svg.lower() for color in (*NEON, "#e3c779"))
    assert "tiempo" not in svg
    assert heat_svg(views, ()) is None


async def test_sin_coordenadas_no_hay_mapa_de_calor() -> None:
    views = number_views(await _case_data())
    empty = tuple(replace(view, stops=()) for view in views)

    assert heat_svg(empty, places(empty)) is None


async def test_la_carpeta_de_ejemplo_tiene_un_calor_parejo() -> None:
    content = payload(await _case_data())

    # Cada antena con una geo: todas pesan lo mismo y la leyenda es «1 geo».
    assert content["heat"]["maxGeos"] == 1
    assert content["heat"]["legend"] == [[1.0, "1 geo"]]
    assert {place["weight"] for place in content["places"]} == {1.0}


async def test_el_html_lleva_las_geos_de_cada_sitio() -> None:
    content = payload(await _repeated_data())

    stops = {stop["tag"]: stop for number in content["numbers"] for stop in number["stops"]}
    assert stops["A3"]["site"] is None
    assert stops["A1"]["site"] == stops["A5"]["site"] == "0:19.3467,-99.1617"
    assert stops["B1"]["site"] == "1:19.3500,-99.1500"
    assert not any("dwellH" in stop for stop in stops.values())
    first, second, third = content["places"][:3]
    assert first == {
        "site": "0:19.3467,-99.1617",
        "number": 0,
        "lat": 19.3467,
        "lng": -99.1617,
        "coords": "19.346700, -99.161700",
        "geos": 3,
        "geosText": "3 geos",
        "firstAt": "01/12/2026 09:00",
        "lastAt": "01/12/2026 11:20",
        "weight": 1.0,
        "tags": ["A1", "A2", "A5"],
        "antenna": "1201 · 330101",
    }
    assert (second["geosText"], second["firstAt"], second["lastAt"]) == (
        "2 geos",
        "01/12/2026 10:35",
        "01/12/2026 12:20",
    )
    assert second["weight"] == pytest.approx(2 / 3)
    assert (third["number"], third["geosText"], third["tags"]) == (1, "1 geo", ["B1"])
    assert third["weight"] == pytest.approx(1 / 3)
    heat = content["heat"]
    assert set(heat) == {"maxGeos", "ramp", "legend", "intensity", "radius"}
    assert heat["maxGeos"] == 3
    assert heat["legend"] == [[1 / 3, "1 geo"], [2 / 3, "2 geos"], [1.0, "3 geos"]]
    assert heat["ramp"][-1] == [1.0, "#a8473a", 0.90]
    assert heat["ramp"] == [list(step) for step in HEAT_RAMP]
    assert heat["intensity"][-1] == [13, pytest.approx(HEAT_UNIT_INTENSITY)]
    assert heat["radius"] == [list(step) for step in HEAT_RADIUS_BY_ZOOM]


async def test_la_pagina_html_dice_menos_geos_y_mas_geos() -> None:
    page = ReportRenderer().html(await _repeated_data())

    assert f"<span>{HEAT_LEGEND_LOW}</span><span>{HEAT_LEGEND_HIGH}</span>" in page
    assert "Menos tiempo" not in page
    assert "Más tiempo" not in page


async def test_el_pdf_trae_donde_se_registraron_mas_geos() -> None:
    content = ReportRenderer().pdf(await _repeated_data())

    reader = PdfReader(io.BytesIO(content))
    text = "\n".join(page.extract_text() for page in reader.pages)
    assert "¿Dónde se registraron más geos?" in text
    assert "pasó más tiempo" not in text
    # El renglón del sitio más caliente: su antena, sus geos, la primera y la última.
    assert re.search(r"1201\s*·\s*330101", text)
    assert re.search(r"3\s*geos", text)
    assert re.search(r"2\s*geos", text)
    assert re.search(r"01/12/2026\s*11:20", text)
    assert re.search(r"01/12/2026\s*12:20", text)


def test_ningun_texto_del_calor_habla_de_tiempo() -> None:
    # Benji, 04/12/2026: «ya no va a ser de menos tiempo a más tiempo».
    for name in ("interactive.js", "interactive.html.j2", "case_report.html.j2"):
        source = (TEMPLATES_DIR / name).read_text(encoding="utf-8")
        for stale in ("Menos tiempo", "Más tiempo", "pasó más tiempo", "dwellH", "Tiempo aquí"):
            assert stale not in source, (name, stale)


async def test_una_consulta_sola_tambien_tiene_su_lugar() -> None:
    world = await sample_world()
    await world.reports().lookup(ANA, None, LOOKUP_ID, ReportFormat.PDF)
    views = number_views(world.documents.seen[-1])

    ranked = places(views)

    assert len(ranked) == 1
    assert (ranked[0].geos, geos_text(ranked[0].geos)) == (1, "1 geo")
    assert heat_svg(views, ranked) is not None
