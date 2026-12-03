"""``ReportRenderer``: el PDF se lee bien y el HTML interactivo es un solo archivo seguro.

Genera los archivos de verdad con la carpeta inventada de ``fake_reports``
(sin base, sin internet): la Ñ y los acentos tienen que salir en el texto del
PDF, y ningún texto de los datos puede cerrar un ``<script>`` del HTML.
"""

import io
import json
import re
from dataclasses import replace
from typing import Any

import pytest
from pypdf import PdfReader

from app.adapters.reports.interactive import classic_script, inline_safe, payload_json
from app.adapters.reports.render import MAPLIBRE_MODULE, ReportRenderer
from app.adapters.reports.track_map import track_svg
from app.adapters.reports.view import number_views
from app.application.ports.reports import ReportData
from app.domain.access import AuthUser, Role
from app.domain.reports import ReportFormat
from tests.unit.fake_reports import DEMO_NUMBER, LOOKUP_ID, sample_world

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)
_PAYLOAD = re.compile(r'<script type="application/json" id="report-data">(.*?)</script>', re.S)


@pytest.fixture(scope="module")
def renderer() -> ReportRenderer:
    return ReportRenderer()


async def _case_data(*, include_all: bool = False) -> ReportData:
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF, include_all=include_all)
    return world.documents.seen[-1]


async def _lookup_data() -> ReportData:
    world = await sample_world()
    await world.reports().lookup(ANA, None, LOOKUP_ID, ReportFormat.PDF)
    return world.documents.seen[-1]


def _payload(page: str) -> dict[str, Any]:
    found = _PAYLOAD.search(page)
    assert found is not None
    data: dict[str, Any] = json.loads(found.group(1))
    return data


def _pdf_text(content: bytes) -> str:
    reader = PdfReader(io.BytesIO(content))
    return "\n".join(page.extract_text() for page in reader.pages)


async def test_el_pdf_de_la_carpeta_se_lee_con_acentos_y_expediente(
    renderer: ReportRenderer,
) -> None:
    data = await _case_data()

    content = renderer.pdf(data)

    assert content.startswith(b"%PDF")
    text = _pdf_text(content)
    assert data.code in text
    assert "Coyoacán" in text
    assert "Ñandú" in text
    assert "55 5000 6666" in text
    assert "Telcel" in text
    assert "Altán" in text
    assert "Sin coordenadas" in text
    # Las fichas del equipo y las búsquedas automáticas.
    assert "X1 Pro" in text
    assert "Otra Marca Modelo Z" in text
    assert "09:00 · 11:00 · 13:00" in text
    assert "CONFIDENCIAL" in text.upper()


async def test_el_pdf_de_una_consulta(renderer: ReportRenderer) -> None:
    data = await _lookup_data()

    text = _pdf_text(renderer.pdf(data))

    assert data.code in text
    assert "Consulta individual" in text
    assert "19.346700, -99.161700" in text


async def test_el_html_es_un_solo_archivo_con_mapa_y_datos(renderer: ReportRenderer) -> None:
    data = await _case_data(include_all=True)

    page = renderer.html(data)

    assert page.startswith("<!doctype html>")
    # Nada se pide aparte salvo las calles: ni scripts ni hojas de estilo externas.
    assert "<script src" not in page
    assert '<link rel="stylesheet"' not in page
    assert "globalThis.maplibregl=" in page
    assert "import.meta" not in page
    assert 'id="maplibre-worker"' in page
    assert "https://tiles.openfreemap.org/styles/dark" in page
    assert "OpenStreetMap" in page
    # Las fuentes van adentro.
    assert 'url("data:font/woff2;base64,' in page
    payload = _payload(page)
    assert payload["code"] == data.code
    assert payload["includeAll"] is True
    assert payload["numbers"][0]["query"] == DEMO_NUMBER
    stops = payload["numbers"][0]["stops"]
    assert [stop["tag"] for stop in stops][:2] == ["A1", "A2"]
    assert any(not stop["inCase"] for stop in stops)
    assert payload["devices"][0]["image"].startswith("data:image/png;base64,")


async def test_ningun_texto_de_los_datos_cierra_el_script(renderer: ReportRenderer) -> None:
    data = await _case_data()
    assert data.case is not None
    hostile = "</script><script>alert(1)</script><!--"
    case = replace(data.case, draft=replace(data.case.draft, notes=hostile, name=hostile))

    page = renderer.html(replace(data, case=case, title=hostile))

    assert "<script>alert(1)" not in page
    payload = _payload(page)
    assert payload["case"]["notes"] == hostile


def test_payload_json_escapa_lo_que_cierra_un_script() -> None:
    text = payload_json({"nota": "</script>&<!-- "})

    assert "<" not in text
    assert ">" not in text
    assert "&" not in text
    assert " " not in text
    assert json.loads(text) == {"nota": "</script>&<!-- "}


def test_inline_safe_rechaza_un_cierre_de_script() -> None:
    with pytest.raises(ValueError, match="script"):
        inline_safe("var a = '</SCRIPT>';")


def test_classic_script_convierte_el_export_y_import_meta() -> None:
    module = (
        "const a=1,b=2;console.log(import.meta.url);export{a as Uno,b};\n//# sourceMappingURL=x.map"
    )

    script = classic_script(module, "lib")

    assert "globalThis.lib={Uno:a,b:b};" in script
    assert "document.baseURI" in script
    assert "export" not in script
    assert "sourceMappingURL" not in script


def test_classic_script_pide_un_solo_export() -> None:
    with pytest.raises(ValueError, match="export"):
        classic_script("const a=1;", "lib")


def test_maplibre_del_vendor_se_convierte() -> None:
    script = classic_script(MAPLIBRE_MODULE.read_text(encoding="utf-8"), "maplibregl")

    assert "Map:" in script
    assert "setWorkerUrl:" in script


async def test_sin_coordenadas_no_hay_mapa() -> None:
    data = await _case_data()
    empty = replace(
        data,
        numbers=tuple(replace(number, points=(), legs=()) for number in data.numbers),
    )

    assert track_svg(number_views(empty)) is None
