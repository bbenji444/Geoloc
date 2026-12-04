"""«Coincidencias» en el reporte del caso: PDF y HTML interactivo (03/12/2026).

Con la carpeta inventada de ``fake_reports`` (sin base, sin internet): sus dos
números nunca andan a menos de 500 m, así que de fábrica sale «Sin
coincidencias»; para tener una, el primer punto de B se mueve junto a A1,
veinte minutos después.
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
from app.domain.cases import summarize
from app.domain.lookup import LookupSource
from app.domain.reports import ReportFormat, legs, totals
from tests.unit.fake_reports import point, sample_world

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)
_PAYLOAD = re.compile(r'<script type="application/json" id="report-data">(.*?)</script>', re.S)
# A1 de la carpeta inventada y un punto a unos 120 m de ella.
_A1 = (19.3467, -99.1617)
_NEAR_A1 = (19.3478, -99.1617)


@pytest.fixture(scope="module")
def renderer() -> ReportRenderer:
    return ReportRenderer()


async def _case_data() -> ReportData:
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF, include_all=True)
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
