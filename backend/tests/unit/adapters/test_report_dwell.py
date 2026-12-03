"""El mapa de calor del reporte: cuánto tiempo pesa cada consulta y cada sitio.

Con la carpeta inventada de ``fake_reports`` (todo el historial):

- 5550006666 (A): consultas a los minutos 0, 35, 70 (sin coordenadas), 95,
  140 y 200;
- 5550001111 (B): a los minutos 10, 80 y 150.

Así que A1 pesa 35 min, A2 35 min (la sin coordenadas corta su tiempo),
A4 45 min, A5 1 h, A6 5 min (la última: el piso), B1 y B2 70 min y B3 5 min.
"""

import io
import itertools
import math
import re
from dataclasses import replace
from datetime import timedelta

import pytest
from pypdf import PdfReader

from app.adapters.reports.dwell import (
    HEAT_FULL_HOURS,
    HEAT_INTENSITY_BY_ZOOM,
    HEAT_LEGEND,
    HEAT_RADIUS_BY_ZOOM,
    HEAT_RAMP,
    HEAT_UNIT_INTENSITY,
    MAX_DWELL_HOURS,
    MIN_DWELL_HOURS,
    TOP_PLACES,
    dwell_hours,
    heat_weight,
    places,
    site_key,
    top_places,
)
from app.adapters.reports.interactive import payload
from app.adapters.reports.render import ReportRenderer
from app.adapters.reports.track_map import heat_color, heat_opacity, heat_svg
from app.adapters.reports.view import NumberView, StopView, number_views
from app.application.ports.reports import ReportData
from app.domain.access import AuthUser, Role
from app.domain.reports import ReportFormat
from tests.unit.fake_reports import LOOKUP_ID, point, sample_world

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)


async def _case_views() -> tuple[NumberView, ...]:
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF, include_all=True)
    return number_views(world.documents.seen[-1])


async def _case_data() -> ReportData:
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF, include_all=True)
    return world.documents.seen[-1]


def _minutes(hours: float) -> int:
    return round(hours * 60)


async def test_cada_consulta_pesa_el_tiempo_hasta_la_siguiente() -> None:
    demo, other = await _case_views()

    weights = {stop.tag: dwell_hours(demo).get(stop.order) for stop in demo.stops}
    others = {stop.tag: dwell_hours(other).get(stop.order) for stop in other.stops}

    assert {tag: _minutes(h) for tag, h in weights.items() if h is not None} == {
        "A1": 35,
        "A2": 35,
        "A4": 45,
        "A5": 60,
        "A6": 5,
    }
    # La consulta sin coordenadas no pesa en ningún lugar.
    assert weights["A3"] is None
    assert {tag: _minutes(h) for tag, h in others.items() if h is not None} == {
        "B1": 70,
        "B2": 70,
        "B3": 5,
    }


async def test_el_tiempo_tiene_tope_y_piso() -> None:
    demo, _ = await _case_views()
    first = demo.stops[0].point
    # Dos consultas a la misma hora, y luego una noche entera sin consultar.
    stops = (
        StopView("1", 1, first, None, None),
        StopView("2", 2, replace(first, lookup_id=2), None, None),
        StopView(
            "3", 3, replace(first, lookup_id=3, at=first.at + timedelta(hours=12)), None, None
        ),
    )
    view = replace(demo, stops=stops)

    weights = dwell_hours(view)

    assert weights[1] == MIN_DWELL_HOURS
    assert weights[2] == MAX_DWELL_HOURS
    assert weights[3] == MIN_DWELL_HOURS


async def test_las_consultas_del_mismo_sitio_se_suman() -> None:
    demo, _ = await _case_views()
    base = point(1, 0, 19.3467, -99.1617)
    # Tres consultas en la misma antena (la segunda a metros: otro sector) y
    # una en otra torre.
    stops = (
        StopView("1", 1, base, None, None),
        StopView("2", 2, point(2, 40, 19.34671, -99.16172), None, None),
        StopView("3", 3, point(3, 70, 19.3600, -99.1600), None, None),
        StopView("4", 4, point(4, 90, 19.3467, -99.1617), None, None),
    )
    view = replace(demo, stops=stops)

    found = places([view])

    assert [place.tags for place in found] == [("1", "2", "4"), ("3",)]
    # 40 + 30 + 5 (la última) minutos en la primera; 20 en la otra.
    assert _minutes(found[0].hours) == 75
    assert _minutes(found[1].hours) == 20
    assert found[0].key == site_key(0, 19.3467, -99.1617) == "0:19.3467,-99.1617"
    assert found[0].antenna == "1201 · 330001"


async def test_los_sitios_van_del_de_mas_tiempo_al_de_menos() -> None:
    views = await _case_views()

    ranked = top_places(views)

    assert len(ranked) == TOP_PLACES
    assert [(place.tags, _minutes(place.hours)) for place in ranked] == [
        (("B1",), 70),
        (("B2",), 70),
        (("A5",), 60),
        (("A4",), 45),
        (("A1",), 35),
    ]
    assert ranked[0].color == views[1].color
    assert all(a.hours >= b.hours for a, b in itertools.pairwise(ranked))


def test_el_peso_es_el_tiempo_en_horas_con_tope() -> None:
    # Absoluto, no relativo al sitio de más tiempo: 45 min pesan lo mismo
    # en cualquier reporte.
    assert heat_weight(0.75) == pytest.approx(0.75 / HEAT_FULL_HOURS)
    assert heat_weight(HEAT_FULL_HOURS) == 1.0
    assert heat_weight(HEAT_FULL_HOURS * 4) == 1.0
    assert heat_weight(0.0) == 0.0
    assert HEAT_FULL_HOURS == MAX_DWELL_HOURS


def test_la_rampa_va_de_casi_transparente_a_rojo_en_horas_redondas() -> None:
    weights = [weight for weight, _, _ in HEAT_RAMP]
    assert weights == sorted(weights)
    assert len(HEAT_RAMP) >= 5
    # Las paradas caen en 15 min, 30 min, 1 h, 2 h y 3 h.
    hours = [round(weight * HEAT_FULL_HOURS, 2) for weight in weights]
    assert hours == [0.0, 0.25, 0.5, 1.0, 2.0, 3.0]
    # De transparente a casi opaco, sin bajar nunca.
    opacities = [opacity for _, _, opacity in HEAT_RAMP]
    assert opacities[0] == 0.0
    assert opacities == sorted(opacities)
    assert heat_opacity(1.0) == HEAT_RAMP[-1][2]
    assert heat_opacity(heat_weight(0.25)) < heat_opacity(heat_weight(2.0))


def test_el_color_sale_de_la_rampa() -> None:
    assert heat_color(0.0) == HEAT_RAMP[0][1]
    assert heat_color(1.0) == "#ff3333"
    assert heat_color(heat_weight(1.0)) == "#00d2ff"
    assert heat_color(heat_weight(0.5)) == "#0090b8"
    assert heat_color(heat_weight(2.0)) == "#ffb020"
    # Fuera de rango se recorta.
    assert heat_color(-1) == heat_color(0.0)
    assert heat_color(3) == heat_color(1.0)
    # Entre dos pasos, una mezcla: ni uno ni otro.
    middle = heat_color(heat_weight(1.5))
    assert re.fullmatch(r"#[0-9a-f]{6}", middle)
    assert middle not in {"#00d2ff", "#ffb020"}


def test_la_leyenda_lleva_horas_reales() -> None:
    assert [text for _, text in HEAT_LEGEND] == ["15 min", "1 h", "2 h", "3 h o más"]
    assert HEAT_LEGEND[-1][0] == 1.0


def test_la_intensidad_hace_que_el_centro_valga_su_peso() -> None:
    # El shader de MapLibre multiplica por 1/√(2π) en el centro del núcleo.
    assert HEAT_UNIT_INTENSITY * (1 / math.sqrt(2 * math.pi)) == pytest.approx(1.0)
    # De cerca sin rebaja; de lejos (sitios encimados) más baja.
    factors = [factor for _, factor in HEAT_INTENSITY_BY_ZOOM]
    assert factors[-1] == 1.0
    assert factors == sorted(factors)
    radii = [pixels for _, pixels in HEAT_RADIUS_BY_ZOOM]
    assert radii == sorted(radii)


async def test_el_mapa_de_calor_del_pdf_marca_los_primeros_lugares() -> None:
    views = await _case_views()
    ranked = places(views)

    svg = heat_svg(views, ranked)

    assert svg is not None
    assert svg.startswith("<svg")
    assert "Menos tiempo" in svg
    assert "Más tiempo" in svg
    # La leyenda dice horas, no solo «menos» y «más».
    for _, text in HEAT_LEGEND:
        assert f">{text}</text>" in svg
    for rank in range(1, TOP_PLACES + 1):
        assert f">{rank}</text>" in svg
    # Sin dorado: solo los colores del proyecto.
    assert "#e3c779" not in svg.lower()
    assert heat_svg(views, ()) is None


async def test_sin_coordenadas_no_hay_mapa_de_calor() -> None:
    views = await _case_views()
    empty = tuple(replace(view, stops=()) for view in views)

    assert heat_svg(empty, places(empty)) is None


async def test_el_html_lleva_el_peso_de_cada_consulta() -> None:
    data = await _case_data()

    content = payload(data)

    stops = {stop["tag"]: stop for number in content["numbers"] for stop in number["stops"]}
    assert _minutes(stops["A5"]["dwellH"]) == 60
    assert stops["A3"]["dwellH"] is None
    assert stops["A3"]["site"] is None
    assert stops["A1"]["site"] == "0:19.3467,-99.1617"
    first = content["places"][0]
    assert first["tags"] == ["B1"]
    assert first["hoursText"] == "1 h 10 min"
    assert first["number"] == 1
    assert first["weight"] == pytest.approx(heat_weight(70 / 60))
    heat = content["heat"]
    assert heat["ramp"][-1] == [1.0, "#ff3333", HEAT_RAMP[-1][2]]
    assert heat["ramp"] == [list(step) for step in HEAT_RAMP]
    assert heat["legend"][-1] == [1.0, "3 h o más"]
    assert heat["fullHours"] == HEAT_FULL_HOURS
    assert heat["intensity"][-1] == [13, pytest.approx(HEAT_UNIT_INTENSITY)]
    assert heat["radius"] == [list(step) for step in HEAT_RADIUS_BY_ZOOM]
    assert heat["capText"] == "3 h"


async def test_el_pdf_trae_donde_paso_mas_tiempo() -> None:
    data = await _case_data()

    content = ReportRenderer().pdf(data)

    reader = PdfReader(io.BytesIO(content))
    text = "\n".join(page.extract_text() for page in reader.pages)
    assert "¿Dónde pasó más tiempo?" in text
    assert "1 h 10 min" in text
    assert re.search(r"1201\s*·\s*330201", text)


async def test_una_consulta_sola_tambien_tiene_su_lugar() -> None:
    world = await sample_world()
    await world.reports().lookup(ANA, None, LOOKUP_ID, ReportFormat.PDF)
    views = number_views(world.documents.seen[-1])

    ranked = places(views)

    assert len(ranked) == 1
    assert ranked[0].hours == MIN_DWELL_HOURS
    assert heat_svg(views, ranked) is not None
