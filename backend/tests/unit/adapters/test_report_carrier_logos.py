"""Los logos de Telcel y Altán en el PDF y en el HTML del reporte (``carrier_logos.py``).

Con la carpeta inventada de ``fake_reports`` (sin base, sin internet; el
número 5550006666 respondió por Telcel y Altán):

- los SVG del backend son los mismos del frontend (por su huella);
- el PDF pone el logo (vectorial, en ``data:``) en el resumen, en la tabla de
  números, junto a la palomita de cada hoja y en cada fila del histórico, y
  el nombre sigue siendo texto del PDF (se busca y se copia);
- el HTML lleva los logos en su JSON, su script los pinta y su CSP no se
  abre más que ``img-src data:``;
- el encabezado del HTML lleva el logo de Oráculo y sus chips, etiquetas y
  botones son rectangulares (Benji, 03/12/2026).
"""

import hashlib
import io
import json
import re
from typing import Any

import pytest
from pypdf import PdfReader

from app.adapters.reports.carrier_logos import (
    LOGO_FILES,
    LOGOS_DIR,
    ORACULO_ICON,
    SVG_DATA_PREFIX,
    logo_uri,
    logo_uris,
    oraculo_icon_uri,
)
from app.adapters.reports.render import WEB_SCRIPT, WEB_STYLESHEET, ReportRenderer
from app.adapters.reports.view import number_views
from app.application.ports.reports import ReportData
from app.domain.access import AuthUser, Role
from app.domain.lookup import LookupSource
from app.domain.reports import ReportFormat
from tests.unit.fake_reports import sample_world

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)
# Las huellas de frontend/src/assets/operators/ (su README, commit 1532b53:
# Telcel en blanco). Si el frontend cambia un logo, se copia aquí también.
FRONTEND_SHA256 = {
    "telcel.svg": "4f41db97ed1c40dfd3dbf6034854465dda729c502e3e8a3d0d5784c471f3f6d6",
    "altan.svg": "7f4a71f886d66ea44b3a0912867943abe601bc4b70a08a90220ce3d2196c9167",
}
# La de frontend/src/assets/brand/oraculo-icon.svg (su README).
ORACULO_SHA256 = "2a412dba3c1f9e9ba326d356b5bec393cd999bce6a85e7783f7a74e8d5cd7f72"
_PAYLOAD = re.compile(r'<script type="application/json" id="report-data">(.*?)</script>', re.S)
_CSP = re.compile(r'http-equiv="Content-Security-Policy" content="([^"]+)"')
_SECTION = re.compile(r'<section class="(history|sheet)">(.*?)</section>', re.S)
_LOGO = re.compile(
    r'<span class="carrier-logo carrier-logo--(fuente_[ab])">'
    r'<img src="data:image/svg\+xml;base64,[A-Za-z0-9+/=]+" alt="">'
    r'<span class="carrier-name">([^<]+)</span></span>'
)
_NAMES = {LookupSource.A.value: "Telcel", LookupSource.B.value: "Altán"}


@pytest.fixture(scope="module")
def renderer() -> ReportRenderer:
    return ReportRenderer()


async def _case_data() -> ReportData:
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF, include_all=True)
    return world.documents.seen[-1]


def test_los_logos_son_los_del_frontend() -> None:
    for name in LOGO_FILES.values():
        assert hashlib.sha256((LOGOS_DIR / name).read_bytes()).hexdigest() == FRONTEND_SHA256[name]


def test_logo_uri_por_fuente() -> None:
    assert logo_uri(LookupSource.A) == logo_uri("fuente_a")
    assert (logo_uri(LookupSource.A) or "").startswith(SVG_DATA_PREFIX)
    assert (logo_uri(LookupSource.B) or "").startswith(SVG_DATA_PREFIX)
    assert logo_uri(LookupSource.A) != logo_uri(LookupSource.B)
    assert logo_uri("otra") is None
    assert set(logo_uris()) == {"fuente_a", "fuente_b"}


async def test_el_pdf_pone_el_logo_donde_decia_la_compania(renderer: ReportRenderer) -> None:
    data = await _case_data()
    views = number_views(data)

    markup = renderer.pdf_markup(data)

    # Resumen y tabla «Números del caso»: un logo por compañía que respondió.
    summary = markup.split('<section class="sheet">', 1)[0]
    assert '<td class="carriers"><span class="carrier-logo carrier-logo--fuente_a">' in summary
    assert "carrier-logo--fuente_b" in summary
    sections = _SECTION.findall(markup)
    for view in views:
        sheet = next(
            body
            for kind, body in sections
            if kind == "sheet" and view.number.query in body.replace(" ", "")
        )
        assert '<span class="carrier">' in sheet
        assert _LOGO.search(sheet) is not None
    # Histórico: cada fila lleva el logo de la compañía de esa consulta, y
    # el nombre oculto dice cuál es.
    histories = [body for kind, body in sections if kind == "history"]
    logos = [found for body in histories for found in _LOGO.findall(body)]
    stops = [stop for view in views for stop in view.stops]
    assert len(logos) == len(stops)
    assert sorted(source for source, _ in logos) == sorted(
        stop.point.source.value for stop in stops
    )
    assert all(_NAMES[source] == name for source, name in logos)


async def test_el_nombre_sigue_siendo_texto_del_pdf(renderer: ReportRenderer) -> None:
    data = await _case_data()
    telcel = sum(
        stop.point.source is LookupSource.A for view in number_views(data) for stop in view.stops
    )

    reader = PdfReader(io.BytesIO(renderer.pdf(data)))
    text = "\n".join(page.extract_text() for page in reader.pages)

    # Al menos uno por fila del histórico (más el resumen y las hojas).
    assert text.count("Telcel") > telcel
    assert "Altán" in text
    # Los logos van como dibujo vectorial (el SVG), no como imagen de pixeles.
    images = [image for page in reader.pages for image in page.images]
    assert all(not image.name.lower().endswith(".svg") for image in images)


async def test_el_html_lleva_los_logos_sin_abrir_la_csp(renderer: ReportRenderer) -> None:
    data = await _case_data()

    page = renderer.html(data)

    found = _PAYLOAD.search(page)
    assert found is not None
    payload: dict[str, Any] = json.loads(found.group(1))
    assert payload["carrierLogos"] == logo_uris()
    sources = {stop["source"] for number in payload["numbers"] for stop in number["stops"]}
    assert sources <= set(payload["carrierLogos"])
    csp = _CSP.search(page)
    assert csp is not None
    img_src = next(
        part.strip() for part in csp.group(1).split(";") if part.strip().startswith("img-src")
    )
    assert img_src == "img-src data: blob:"
    # El script los pinta con su nombre oculto y no acepta otra cosa que un SVG en data:.
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    assert 'var LOGO_PREFIX = "data:image/svg+xml;base64,";' in script
    assert "carrierLogo(stop.source, stop.sourceName)" in script
    assert '"solo-lector"' in script
    assert ".operador-logo" in page


async def test_el_encabezado_del_html_lleva_el_logo_de_oraculo(renderer: ReportRenderer) -> None:
    page = renderer.html(await _case_data())

    icon = hashlib.sha256((LOGOS_DIR / ORACULO_ICON).read_bytes()).hexdigest()
    assert icon == ORACULO_SHA256
    assert f'<span class="firma-sello" aria-hidden="true"><img src="{oraculo_icon_uri()}"' in page


def test_los_chips_y_etiquetas_del_html_son_rectangulares() -> None:
    # Benji (03/12/2026): nada ovalado en chips, etiquetas A1, estado, marcas
    # del mapa ni botones de ícono; esquinas de 2 px como el sistema.
    css = WEB_STYLESHEET.read_text(encoding="utf-8")
    assert "--radio: 2px;" in css
    for selector in (".chip", ".etiqueta", ".estado", ".pin", ".icon-btn", ".lugar-pin"):
        block = re.search(rf"\n{re.escape(selector)} \{{(.*?)\n\}}", css, re.S)
        assert block is not None, selector
        assert "border-radius: var(--radio);" in block.group(1), selector
