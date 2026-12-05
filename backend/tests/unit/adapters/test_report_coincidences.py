"""«Coincidencias» en el reporte del caso: PDF y HTML interactivo (03/12/2026).

Con la carpeta inventada de ``fake_reports`` (sin base, sin internet): sus dos
números nunca andan a menos de 500 m, así que de fábrica sale «Sin
coincidencias»; para tener una, el primer punto de B se mueve junto a A1,
veinte minutos después. Para el radio que se elige al pedir el reporte
(Benji, 04/12/2026), B1 se pone a unos 790 m de A1: solo coincide con un
radio de 800 m o más.
"""

import io
import json
import re
from dataclasses import replace
from typing import Any

import pytest
from pypdf import PdfReader

from app.adapters.reports.coincidences import coincidence_rows
from app.adapters.reports.render import ReportRenderer
from app.adapters.reports.view import number_views
from app.application.ports.reports import ReportData, ReportNumber
from app.domain.access import AuthUser, Role
from app.domain.cases import distance_m, summarize
from app.domain.coincidences import COINCIDENCE_M
from app.domain.lookup import LookupSource
from app.domain.reports import ReportFormat, legs, totals
from tests.unit.fake_reports import OTHER_IMEI, OTHER_NUMBER, point, sample_world

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)
_PAYLOAD = re.compile(r'<script type="application/json" id="report-data">(.*?)</script>', re.S)
# A1 de la carpeta inventada y un punto a unos 120 m de ella.
_A1 = (19.3467, -99.1617)
_NEAR_A1 = (19.3478, -99.1617)
# Unos 790 m al sur de A1 (y lejos de A2): coincide con 800 m, no con 500 ni 700.
_SOUTH_OF_A1 = (19.3396, -99.1617)


@pytest.fixture(scope="module")
def renderer() -> ReportRenderer:
    return ReportRenderer()


async def _case_data() -> ReportData:
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF)
    return world.documents.seen[-1]


async def _with_far_pair(radius_m: float) -> ReportData:
    """La carpeta con B1 a ~790 m de A1 y 20 minutos después, con ese radio."""
    world = await sample_world()
    world.cases.points[OTHER_NUMBER][0] = point(
        201, 20, *_SOUTH_OF_A1, source=LookupSource.B, imei=OTHER_IMEI
    )
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF, coincidence_m=radius_m)
    return world.documents.seen[-1]


async def _with_coincidence() -> ReportData:
    """La carpeta con B1 a ~120 m de A1 y 20 minutos después."""
    data = await _case_data()
    other = data.numbers[1]
    points = (point(201, 20, *_NEAR_A1, source=LookupSource.B), *other.points[1:])
    moved: ReportNumber = replace(
        other, points=points, legs=legs(points), summary=summarize(points)
    )
    numbers = (data.numbers[0], moved)
    return replace(data, numbers=numbers, totals=totals([n.summary for n in numbers]))


def _pdf_text(content: bytes) -> str:
    return "\n".join(page.extract_text() for page in PdfReader(io.BytesIO(content)).pages)


def _payload(page: str) -> dict[str, Any]:
    found = _PAYLOAD.search(page)
    assert found is not None
    data: dict[str, Any] = json.loads(found.group(1))
    return data


async def test_los_renglones_traen_las_dos_consultas() -> None:
    data = await _with_coincidence()

    rows = coincidence_rows(number_views(data))

    assert len(rows) == 1
    row = rows[0]
    assert (row.stop_a.tag, row.stop_b.tag) == ("A1", "B1")
    assert row.view_b.number.query == data.numbers[1].query
    assert row.latest is row.stop_b
    assert row.minutes == 20
    assert 100 < row.meters < 150
    assert row.lat == pytest.approx((_A1[0] + _NEAR_A1[0]) / 2)
    assert row.lng == pytest.approx(_A1[1])


async def test_el_pdf_lleva_la_seccion_con_su_coincidencia(renderer: ReportRenderer) -> None:
    data = await _with_coincidence()

    markup = renderer.pdf_markup(data)
    text = _pdf_text(renderer.pdf(data))

    assert '<h2 class="block-title">Coincidencias</h2>' in markup
    assert '<table class="grid coincidences">' in markup
    assert "Sin coincidencias" not in markup
    # Las dos consultas con su compañía, la distancia y la diferencia.
    assert "carrier-logo--fuente_a" in markup
    assert "carrier-logo--fuente_b" in markup
    assert "500 m" in markup
    assert "30 min" in markup
    assert "coincidencias".casefold() in text.casefold()
    assert "20 min" in text


async def test_sin_coincidencias_el_pdf_lo_dice(renderer: ReportRenderer) -> None:
    data = await _case_data()

    markup = renderer.pdf_markup(data)

    assert coincidence_rows(number_views(data)) == ()
    assert '<h2 class="block-title">Coincidencias</h2>' in markup
    assert "Sin coincidencias." in markup
    assert '<table class="grid coincidences">' not in markup


async def test_el_html_trae_las_coincidencias_y_su_panel(renderer: ReportRenderer) -> None:
    data = await _with_coincidence()

    page = renderer.html(data)
    payload = _payload(page)

    assert 'id="coincidences-panel"' in page
    assert "renderCoincidences" in page
    info = payload["coincidences"]
    assert "500 m" in info["rule"]
    assert "30 min" in info["rule"]
    assert len(info["items"]) == 1
    item = info["items"][0]
    assert (item["a"]["tag"], item["b"]["tag"]) == ("A1", "B1")
    assert (item["a"]["number"], item["b"]["number"]) == (0, 1)
    assert item["b"]["source"] == LookupSource.B.value
    assert item["latest"] == "b"
    assert item["minutes"] == 20
    assert item["distanceText"].endswith(" m")
    assert item["a"]["antenna"] == "1201 · 330101"
    assert item["a"]["coords"]


async def test_el_html_sin_coincidencias_lleva_la_lista_vacia(renderer: ReportRenderer) -> None:
    data = await _case_data()

    payload = _payload(renderer.html(data))

    assert payload["coincidences"]["items"] == []
    # El script escribe «Sin coincidencias.» cuando la lista viene vacía.
    assert "Sin coincidencias." in renderer.html(data)


async def test_un_par_a_800_m_solo_coincide_con_un_radio_de_800_o_mas(
    renderer: ReportRenderer,
) -> None:
    # Benji, 04/12/2026: «debemos de poder definir el radio… por defecto a
    # 0,5 kilómetro, pero eso también debe de ser editable».
    default = await _with_far_pair(COINCIDENCE_M)
    wide = await _with_far_pair(800)
    assert 780 < distance_m(*_A1, *_SOUTH_OF_A1) < 800

    assert coincidence_rows(number_views(default), default.coincidence_m) == ()
    assert coincidence_rows(number_views(wide), 700) == ()
    (row,) = coincidence_rows(number_views(wide), wide.coincidence_m)
    assert (row.stop_a.tag, row.stop_b.tag) == ("A1", "B1")
    assert (row.minutes, 780 < row.meters < 800) == (20, True)
    # El PDF: la regla con el radio elegido, y la coincidencia solo con 800 m.
    narrow_markup = renderer.pdf_markup(default)
    wide_markup = renderer.pdf_markup(wide)
    assert "Radio de coincidencia: 500 m. Dos números a menos de 500 m" in narrow_markup
    assert "Sin coincidencias." in narrow_markup
    assert "Radio de coincidencia: 800 m. Dos números a menos de 800 m" in wide_markup
    assert '<table class="grid coincidences">' in wide_markup
    assert "Sin coincidencias." not in wide_markup
    # El HTML: el mismo radio en la regla de su panel.
    info = _payload(renderer.html(wide))["coincidences"]
    assert info["radiusM"] == 800
    assert info["rule"].startswith("Radio de coincidencia: 800 m. Dos números a menos de 800 m")
    assert [(item["a"]["tag"], item["b"]["tag"]) for item in info["items"]] == [("A1", "B1")]
