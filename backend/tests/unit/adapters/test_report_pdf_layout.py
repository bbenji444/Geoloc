"""El PDF rediseñado (02/12/2026): una hoja y sus consultas por número, con el formato del ejemplo.

Con la carpeta inventada de ``fake_reports`` (sin base, sin internet):

- 5550006666 (A): seis consultas, la tercera sin coordenadas;
- 5550007777 (B): tres consultas, todas con coordenadas;
- y, donde hace falta, un tercer número simulado (5550008888) cuyas
  consultas nunca traen coordenadas.

El reporte va sin periodo (todo el historial) y con el radio de fábrica
(500 m), como sale si no se elige nada.

Se revisa el HTML que WeasyPrint convierte (``pdf_markup``: secciones,
palomitas y taches, mapas) y el texto del PDF de verdad.
"""

import io
import re
from collections import Counter
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from pypdf import PdfReader
from pypdf.generic import PdfObject

from app.adapters.reports.basemap import BASEMAP_CREDIT, Basemap
from app.adapters.reports.carrier_logos import oraculo_icon_uri
from app.adapters.reports.coincidences import shared_sites
from app.adapters.reports.geo_counts import places
from app.adapters.reports.map_text import MAP_FONT_FAMILY, Weight, text_width
from app.adapters.reports.render import CASE_STYLESHEET, ReportRenderer
from app.adapters.reports.sheet import (
    maps_url,
    network_code,
    number_sheet,
    qr_svg,
)
from app.adapters.reports.track_map import (
    AREA_RADIUS_M,
    INK,
    LABEL_FONT,
    LOCATED_RED,
    LOCATION_FRAME,
    MARKER_CORNER,
    MARKER_HEIGHT,
    MARKER_PADDING,
    heat_svg,
    location_svg,
    route_svg,
    track_svg,
)
from app.adapters.reports.view import number_views
from app.application.ports.reports import ReportData, ReportNumber
from app.domain.access import AuthUser, Role
from app.domain.cases import TrackPoint, summarize
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.reports import ReportFormat, legs, totals
from tests.unit.fake_basemap import AVENUE, make_basemap_dir, town_tiles
from tests.unit.fake_reports import (
    DEMO_NUMBER,
    LOOKUP_ID,
    OTHER_NUMBER,
    point,
    sample_world,
)

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)
BLIND_NUMBER = "5550008888"
_BLIND_START = datetime(2026, 12, 1, 15, 30, tzinfo=UTC)
_SHEET = re.compile(r'<section class="sheet">')
_HISTORY = re.compile(r'<section class="history">')
_HISTORY_TITLE = '<h1 class="page-title">Consultas</h1>'
# Rótulos que el primer rediseño copió tal cual del reporte de ejemplo de
# Benji (03/12/2026: «corrígelo para que vaya acorde a los textos que estamos
# ocupando»). Solo rótulos genéricos: ningún dato del ejemplo.
_COPIED_LABELS = re.compile(
    r"Histórico de ubicaciones|Teléfono \+52|\bLocalizado\b|Otras ubicaciones"
    r"|Location Area|Mobile Country Code|Mobile Network Code|\bLAI\b|(?-i:\bCell Id\b)"
    r"|\brango\b|Estado del teléfono|Fecha de inicio de búsqueda",
    re.IGNORECASE,
)
_ROW = re.compile(r"<tr class=\"([^\"]*)\">")
# Un renglón de «Cómo leer este reporte»: texto corrido, no rótulo.
_BODY_SENTENCE = (
    "Cada consulta es una pregunta a la compañía (Telcel o Altán) por la antena"
    " a la que estaba conectado el teléfono en ese momento."
)
# Trozos de texto más cortos (un «·» suelto, una coma) pueden venir de Noto.
_MIN_CHUNK = 12
# Lo que no es Orbitron: los «·», «», «©» y otras letras que Orbitron no
# trae (Noto Sans de respaldo). En la carpeta de prueba no llegan al 10 %.
_MIN_ORBITRON_SHARE = 0.9
# Una marca «A1» de los mapas: su recuadro y su etiqueta (``track_map._marker``).
_MARKER = re.compile(
    rf'<rect [^>]*width="([\d.]+)" height="{MARKER_HEIGHT}" rx="{MARKER_CORNER}"[^>]*/>'
    r"<text [^>]*>([^<]+)</text>"
)


@pytest.fixture(scope="module")
def renderer() -> ReportRenderer:
    return ReportRenderer()


async def _case_data() -> ReportData:
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF)
    return world.documents.seen[-1]


def _number(
    query: str, label: str, points: tuple[TrackPoint, ...], template: ReportNumber
) -> ReportNumber:
    return replace(
        template,
        query=query,
        label=label,
        follow=None,
        points=points,
        legs=legs(points),
        summary=summarize(points),
    )


def _blind_point(lookup_id: int, minutes: int, status: LookupStatus) -> TrackPoint:
    return TrackPoint(
        lookup_id=lookup_id,
        at=_BLIND_START + timedelta(minutes=minutes),
        source=LookupSource.B,
        status=status,
        lat=None,
        lng=None,
        radius_m=None,
        cell_id=None,
        automatic=False,
    )


def _with_numbers(data: ReportData, numbers: tuple[ReportNumber, ...]) -> ReportData:
    return replace(data, numbers=numbers, totals=totals([n.summary for n in numbers]))


async def _with_blind_number() -> ReportData:
    data = await _case_data()
    blind = _number(
        BLIND_NUMBER,
        "Sin señal",
        (
            _blind_point(301, 0, LookupStatus.FOUND_WITHOUT_COORDINATES),
            _blind_point(302, 40, LookupStatus.NOT_FOUND),
        ),
        data.numbers[0],
    )
    return _with_numbers(data, (*data.numbers, blind))


def _pages(content: bytes) -> list[str]:
    return [page.extract_text() for page in PdfReader(io.BytesIO(content)).pages]


def _margin_box(css: str, name: str) -> str:
    """El cuerpo de una caja del margen de la hoja (``@top-left``…) en ``case-report.css``."""
    found = re.search(rf"@{name} \{{(.*?)\n  \}}", css, re.DOTALL)
    assert found is not None
    return found.group(1)


def _text_fonts(content: bytes, sentence: str) -> tuple[Counter[str], set[str]]:
    """Cuántas letras escribe cada fuente del PDF y con cuáles va ``sentence``.

    Returns:
        Las letras (sin espacios) por nombre de fuente incrustada, y las
        fuentes de los trozos de texto que forman parte de ``sentence``.
    """
    by_font: Counter[str] = Counter()
    sentence_fonts: set[str] = set()

    def visit(text: str, _cm: object, _tm: object, font: object, _size: object) -> None:
        letters = "".join(text.split())
        if not letters or not isinstance(font, dict):
            return
        name = str(font.get("/BaseFont", ""))
        by_font[name] += len(letters)
        if len(letters) >= _MIN_CHUNK and text.strip() in sentence:
            sentence_fonts.add(name)

    for page in PdfReader(io.BytesIO(content)).pages:
        page.extract_text(visitor_text=visit)
    return by_font, sentence_fonts


def _embedded_fonts(content: bytes) -> set[str]:
    """Las fuentes incrustadas en el PDF, como las lista ``pdffonts``.

    Recorre los recursos de cada página y de sus dibujos (los SVG de los
    mapas van como ``XObject``), sin el prefijo del subconjunto
    («ABCDEF+»).
    """
    found: set[str] = set()

    def resolve(value: object) -> object:
        # pypdf deja las referencias (``5 0 R``) sin seguir hasta pedirlas.
        return value.get_object() if isinstance(value, PdfObject) else value

    def visit(resources: object, seen: set[int]) -> None:
        resources = resolve(resources)
        if not isinstance(resources, dict) or id(resources) in seen:
            return
        seen.add(id(resources))
        fonts = resolve(resources.get("/Font"))
        if isinstance(fonts, dict):
            for font in fonts.values():
                described = resolve(font)
                if isinstance(described, dict):
                    name = str(described.get("/BaseFont", ""))
                    found.add(name.split("+", 1)[-1])
        xobjects = resolve(resources.get("/XObject"))
        if isinstance(xobjects, dict):
            for xobject in xobjects.values():
                drawing = resolve(xobject)
                if isinstance(drawing, dict):
                    visit(drawing.get("/Resources"), seen)

    for page in PdfReader(io.BytesIO(content)).pages:
        visit(page.get("/Resources"), set())
    return found


def _marker_fits(svg: str) -> list[tuple[str, float, float]]:
    """Cada marca «A1» del mapa: su etiqueta, el ancho de su recuadro y lo que mide en Orbitron."""
    return [
        (label, float(width), text_width(label, LABEL_FONT, Weight.BOLD))
        for width, label in _MARKER.findall(svg)
    ]


def _shows(page: str, label: str) -> bool:
    """Si el texto del PDF trae ``label``, sin importar mayúsculas.

    Los rótulos y títulos van en mayúsculas espaciadas por CSS
    (``text-transform``) y el PDF guarda el texto ya en mayúsculas.
    """
    return label.casefold() in page.casefold()


# ------------------------------------------------------------- Estructura


async def test_cada_numero_lleva_su_hoja_y_su_historico(renderer: ReportRenderer) -> None:
    data = await _case_data()

    markup = renderer.pdf_markup(data)

    assert len(_SHEET.findall(markup)) == len(data.numbers) == 2
    assert len(_HISTORY.findall(markup)) == 2
    assert markup.count(_HISTORY_TITLE) == 2
    assert "Número 55 5000 6666 · Sospechoso 1" in markup
    assert "Número 55 5000 7777 · Acompañante" in markup
    # La carpeta: datos, números, trayecto de todos y el calor al cierre.
    assert 'class="summary"' in markup
    assert "Números del caso" in markup
    assert "Trayecto de los números" in markup
    assert "¿Dónde se registraron más geos?" in markup
    # La ficha de la carpeta dice con qué periodo y radio se armó.
    assert "<th>Periodo</th><td>Todo el historial</td>" in markup
    assert "<th>Radio de coincidencia</th><td>500 m</td>" in markup
    assert "periodo: todo el historial" in markup
    # Letras del sistema, nada de las del monitor.
    assert "Barlow" not in markup
    # El logo de Oráculo va en la banda de cada hoja, el mismo de la interfaz.
    assert f'@top-right {{ background-image: url("{oraculo_icon_uri()}"); }}' in markup


async def test_el_logo_va_junto_a_la_marca_y_el_titulo_queda_solo(
    renderer: ReportRenderer,
) -> None:
    """Benji (03/12/2026): el logo va al lado de «ORÁCULO · LOCALIZADOR», no del título."""
    data = await _case_data()

    markup = renderer.pdf_markup(data)
    css = CASE_STYLESHEET.read_text(encoding="utf-8")
    left = _margin_box(css, "top-left")
    right = _margin_box(css, "top-right")

    # La plantilla pone la imagen en la caja de la marca y en ninguna otra.
    assert "@top-right { background-image:" in markup
    assert "@top-left { background-image:" not in markup
    assert 'content: "ORÁCULO · LOCALIZADOR";' in right
    # El logo en la orilla derecha, con su lugar reservado junto al texto.
    assert "no-repeat right center" in right
    assert "padding-right" in right
    # La izquierda solo lleva el título: sin hueco para un logo.
    assert "content: string(band, first);" in left
    assert "padding-left" not in left
    assert "/ " not in left


async def test_todo_el_texto_del_pdf_va_en_orbitron(renderer: ReportRenderer) -> None:
    """Benji (03/12/2026): «a TODO el texto en general, no solo a los títulos».

    Se cuentan las letras del PDF de verdad por fuente: Orbitron (400 y 700)
    lleva casi todo, también las etiquetas de los mapas, y Noto Sans solo
    las pocas letras que Orbitron no trae (·, «, »).
    """
    data = await _case_data()

    by_font, body_fonts = _text_fonts(renderer.pdf(data), _BODY_SENTENCE)

    orbitron = sum(count for font, count in by_font.items() if "Orbitron" in font)
    assert orbitron / sum(by_font.values()) >= _MIN_ORBITRON_SHARE
    assert any(font.endswith("+Orbitron-Reporte") for font in by_font)
    assert any(font.endswith("+Orbitron-Reporte-Bold") for font in by_font)
    # El párrafo de «Cómo leer este reporte» va en Orbitron regular.
    assert body_fonts
    assert all(font.endswith("+Orbitron-Reporte") for font in body_fonts)


async def test_el_pdf_tiene_las_secciones_en_su_orden(renderer: ReportRenderer) -> None:
    data = await _case_data()

    pages = _pages(renderer.pdf(data))

    # Carpeta, hoja y histórico de A, hoja y histórico de B, cierre.
    assert _shows(pages[0], "Números del caso")
    assert _shows(pages[1], "Número 55 5000 6666")
    assert _shows(pages[1], "Trayecto del número")
    assert _shows(pages[2], "Fecha y hora")
    assert _shows(pages[2], "Tramo")
    assert _shows(pages[3], "Número 55 5000 7777")
    assert _shows(pages[4], "Tramo")
    assert _shows(pages[5], "¿Dónde se registraron más geos?")
    assert all("Página" in page for page in pages)
    assert all("Uso interno · Confidencial" in page for page in pages)


async def test_la_hoja_del_numero_cabe_en_una_pagina_con_su_equipo(
    renderer: ReportRenderer,
) -> None:
    data = await _case_data()

    pages = _pages(renderer.pdf(data))

    sheet_a = next(page for page in pages if "Número 55 5000 6666" in page)
    for text in (
        "Ubicación de la antena",
        "Red",
        "Dispositivo",
        "Trayecto del número",
        "X1 Pro",
        "MCC-MNC",
        "Abrir en Google Maps",
    ):
        assert _shows(sheet_a, text)
    sheet_b = next(page for page in pages if "Número 55 5000 7777" in page)
    assert "Otra Marca Modelo Z" in sheet_b


# -------------------------------------------------------------- La hoja


async def test_la_hoja_trae_ubicacion_qr_antena_y_equipo() -> None:
    data = await _case_data()
    view = number_views(data)[0]

    sheet = number_sheet(view, data.devices)

    assert sheet.phone == "55 5000 6666"
    assert sheet.carrier == "Telcel · Altán"
    assert sheet.located_now is True
    assert sheet.place is view.stops[-1]
    assert sheet.status.startswith("Con ubicación · ")
    location = {field.label: field.value for field in sheet.location}
    assert location["Coordenadas"] == "19.404000, -99.170000"
    assert location["Radio"] == "650 m"
    assert sheet.maps_url == maps_url(19.404, -99.17)
    assert sheet.qr_svg is not None
    assert sheet.qr_svg.startswith("<svg")
    network = {field.label: field.value for field in sheet.network}
    assert list(network) == ["MCC-MNC", "LAC", "Cell ID", "Resultado"]
    assert network["Cell ID"] == "330106"
    assert network["LAC"] == "1201"
    assert network["MCC-MNC"] == "334-020"
    assert network["Resultado"] == "Exitoso"
    handset = {field.label: field.value for field in sheet.handset}
    assert handset["IMEI"] == "35000011123456"
    assert sheet.location_map is not None
    assert sheet.route_map is not None
    assert sheet.device is not None
    device = {field.label: field.value for field in sheet.device_fields}
    assert device["Modelo"] == "X1 Pro"
    assert device["TAC"] == "35000011"
    # El histórico va de la más nueva a la más vieja.
    assert sheet.history[0] is view.stops[-1]
    assert sheet.history[-1] is view.stops[0]


async def test_sin_coordenadas_lleva_tache_y_ningun_punto(renderer: ReportRenderer) -> None:
    data = await _with_blind_number()
    views = number_views(data)
    blind = views[-1]

    sheet = number_sheet(blind, data.devices)

    assert sheet.located_now is False
    assert sheet.place is None
    assert sheet.status == "Sin coordenadas"
    assert sheet.qr_svg is None
    assert sheet.maps_url is None
    assert sheet.location_map is None
    assert sheet.route_map is None
    assert sheet.device is None
    # Ni el trayecto de todos lo dibuja.
    combined = track_svg(views)
    assert combined is not None
    assert ">C1<" not in combined
    assert ">C2<" not in combined
    markup = renderer.pdf_markup(data)
    blind_part = markup[markup.index("Número 55 5000 8888") :]
    assert "strip-none" in blind_part
    assert "La compañía no devolvió coordenadas para este número" in blind_part
    history = blind_part[blind_part.index('<section class="history">') :]
    history = history[: history.index("</section>")]
    assert history.count("mark-no") == 2
    assert "mark-yes" not in history
    text = "\n".join(_pages(renderer.pdf(data)))
    assert _shows(text, "Fuera de alcance")
    assert _shows(text, "Sin coordenadas")


async def test_si_la_ultima_no_trajo_coordenadas_muestra_la_ultima_conocida() -> None:
    data = await _case_data()
    demo = data.numbers[0]
    late = _blind_point(999, 600, LookupStatus.NOT_FOUND)
    points = (*demo.points, late)
    numbers = (_number(DEMO_NUMBER, demo.label, points, demo), *data.numbers[1:])
    view = number_views(_with_numbers(data, numbers))[0]

    sheet = number_sheet(view, data.devices)

    assert sheet.located_now is False
    assert sheet.place is view.located[-1]
    assert sheet.status.startswith("Última ubicación conocida · ")
    assert sheet.location_map is not None
    assert sheet.history[0].point is late


async def test_el_historico_resalta_la_mas_reciente(renderer: ReportRenderer) -> None:
    data = await _case_data()

    markup = renderer.pdf_markup(data)

    history = markup[markup.index('<section class="history">') :]
    rows = _ROW.findall(history[: history.index("</section>")])
    assert rows[0].startswith("latest")
    assert all(not row.startswith("latest") for row in rows[1:])
    # La tercera consulta de A no trajo coordenadas: una fila apagada.
    assert sum("unlocated" in row for row in rows) == 1


# ---------------------------------------------------------- Varios números


async def test_dos_numeros_en_la_misma_antena_son_una_coincidencia(
    renderer: ReportRenderer,
) -> None:
    data = await _case_data()
    other = data.numbers[1]
    # B pasa por la antena de A1 (minuto 0) veinte minutos después.
    points = (
        point(201, 20, 19.3467, -99.1617, source=LookupSource.B),
        *other.points[1:],
    )
    numbers = (data.numbers[0], _number(OTHER_NUMBER, other.label, points, other))
    shared_data = _with_numbers(data, numbers)

    found = shared_sites(number_views(shared_data))

    assert len(found) == 1
    assert found[0].closest_seconds == timedelta(minutes=20).total_seconds()
    assert [visit.tags for visit in found[0].visits] == [("A1",), ("B1",)]
    assert found[0].antenna == "1201 · 330101"
    text = "\n".join(_pages(renderer.pdf(shared_data)))
    assert _shows(text, "Antenas compartidas")
    assert "20 min" in text


async def test_sin_antenas_compartidas_no_hay_coincidencias(renderer: ReportRenderer) -> None:
    data = await _case_data()

    assert shared_sites(number_views(data)) == ()
    assert "Antenas compartidas" not in renderer.pdf_markup(data)


# ---------------------------------------------------- Carpeta vacía y consulta


async def test_una_carpeta_sin_numeros_sale_en_una_hoja(renderer: ReportRenderer) -> None:
    data = await _case_data()
    empty = replace(data, numbers=(), devices=(), totals=totals([]))

    markup = renderer.pdf_markup(empty)
    pages = _pages(renderer.pdf(empty))

    assert "La carpeta todavía no tiene números." in markup
    assert _SHEET.search(markup) is None
    assert _HISTORY.search(markup) is None
    assert "¿Dónde se registraron más geos?" not in markup
    assert len(pages) == 1
    assert _shows(pages[0], "Cómo leer este reporte")


async def test_la_consulta_suelta_no_lleva_hoja_de_carpeta(renderer: ReportRenderer) -> None:
    world = await sample_world()
    await world.reports().lookup(ANA, None, LOOKUP_ID, ReportFormat.PDF)
    data = world.documents.seen[-1]

    markup = renderer.pdf_markup(data)
    pages = _pages(renderer.pdf(data))

    assert 'class="summary"' not in markup
    assert len(_SHEET.findall(markup)) == 1
    assert "¿Dónde se registraron más geos?" not in markup
    assert _shows(pages[0], "Número 55 5000 6666")
    assert _shows(pages[-1], "Datos del reporte")
    assert data.code in pages[-1]
    # Una sola ubicación no tiene trayecto: ni su rótulo ni el recuadro gris
    # (Benji, 08/12/2026: «simplemente omitas el recuadro»).
    assert "Trayecto del número" not in markup
    assert "map-empty-route" not in markup
    assert "Es la única ubicación" not in markup
    assert 'class="antenna"' in markup


# ---------------------------------------------------------------- Piezas


async def test_el_pdf_usa_los_rotulos_del_sistema_y_no_los_del_ejemplo(
    renderer: ReportRenderer,
) -> None:
    data = await _with_blind_number()

    markup = renderer.pdf_markup(data)
    text = "\n".join(_pages(renderer.pdf(data)))

    assert _COPIED_LABELS.search(markup) is None
    assert _COPIED_LABELS.search(text) is None
    # Los de la ficha de un resultado en la pantalla (ui/texts.ts).
    for label in ("Ubicación de la antena", "Coordenadas", "Radio", "Cell ID", "Fecha y hora"):
        assert _shows(text, label)


def test_la_red_se_escribe_como_en_la_pantalla() -> None:
    assert network_code("334", "20") == "334-20"
    assert network_code("334", None) == "334-—"
    assert network_code(None, None) is None


def test_la_liga_a_google_maps_lleva_las_coordenadas_escapadas() -> None:
    assert maps_url(19.4326, -99.1332) == (
        "https://www.google.com/maps/search/?api=1&query=19.432600%2C-99.133200"
    )


async def test_las_marcas_de_los_mapas_son_rectangulos_sin_pildora() -> None:
    data = await _case_data()

    svg = track_svg(number_views(data))

    assert svg is not None
    assert f'rx="{MARKER_CORNER}"' in svg
    # La píldora de antes tenía el radio de la mitad de su alto (8).
    assert 'height="16" rx="8.0"' not in svg


def test_el_qr_es_un_svg_escalable() -> None:
    svg = qr_svg(maps_url(19.4326, -99.1332))

    assert svg.startswith('<svg xmlns="http://www.w3.org/2000/svg"')
    assert "viewBox=" in svg
    # Sin tamaño fijo: el CSS lo acomoda.
    assert ' width="' not in svg.split(">", 1)[0]


async def test_el_mapa_de_la_ultima_ubicacion_lleva_radio_marcador_y_calles(
    tmp_path: Path,
) -> None:
    data = await _case_data()
    view = number_views(data)[0]
    last = view.stops[-1].point
    assert last.lat is not None
    assert last.lng is not None
    basemap = Basemap.open(make_basemap_dir(tmp_path, town_tiles([(last.lat, last.lng)])))
    assert basemap is not None

    svg = location_svg(view.stops[-1], basemap)
    basemap.close()

    assert svg is not None
    assert f'fill="{LOCATED_RED}"' in svg
    # Una antena, no la gota, con su radio de 1 km rotulado (Benji, 08/12/2026).
    assert svg.count('class="antenna"') == 1
    assert ">Radio 1 km<" in svg
    frame_scale = min(
        (LOCATION_FRAME.width - 2 * LOCATION_FRAME.padding) / (2 * AREA_RADIUS_M * 1.4),
        (LOCATION_FRAME.height - 2 * LOCATION_FRAME.padding) / (2 * AREA_RADIUS_M * 1.4),
    )
    assert f'r="{AREA_RADIUS_M * frame_scale:.1f}" fill="none" stroke="{LOCATED_RED}"' in svg
    # Las calles son trazos del mapa base propio, no imágenes bajadas.
    assert "<image " not in svg
    assert 'stroke-linecap="round"' in svg
    assert AVENUE in svg
    assert BASEMAP_CREDIT in svg
    # La tercera consulta de A no trae coordenadas: no hay mapa para ella.
    assert location_svg(view.stops[2]) is None


async def test_sin_mapa_base_el_mapa_queda_como_plano() -> None:
    data = await _case_data()
    view = number_views(data)[0]

    svg = location_svg(view.stops[-1])

    assert svg is not None
    assert BASEMAP_CREDIT not in svg
    assert AVENUE not in svg


async def test_el_pdf_con_calles_se_arma(tmp_path: Path) -> None:
    data = await _case_data()
    located = [
        (stop.point.lat, stop.point.lng)
        for view in number_views(data)
        for stop in view.stops
        if stop.point.lat is not None and stop.point.lng is not None
    ]
    basemap = Basemap.open(make_basemap_dir(tmp_path, town_tiles(located)))
    assert basemap is not None

    content = ReportRenderer(basemap=basemap).pdf(data)
    basemap.close()

    assert content.startswith(b"%PDF")
    text = "\n".join(page.extract_text() for page in PdfReader(io.BytesIO(content)).pages)
    assert BASEMAP_CREDIT in text
    assert AVENUE in text
    # Benji (03/12/2026): «ponle también Orbitron a las etiquetas de los
    # mapas». Con calles y sus nombres en el PDF, ya no se incrusta Roboto
    # (lo que diría ``pdffonts``): solo Orbitron y Noto Sans de respaldo.
    fonts = _embedded_fonts(content)
    assert {"Orbitron-Reporte", "Orbitron-Reporte-Bold"} <= fonts
    assert not any("Roboto" in font for font in fonts)
    assert all(font.startswith(("Orbitron-", "Noto-Sans-")) for font in fonts)
    # Ni se declara: la hoja del PDF no trae la @font-face de Roboto.
    assert "roboto-" not in CASE_STYLESHEET.read_text(encoding="utf-8")


async def test_las_etiquetas_de_los_mapas_van_en_orbitron(tmp_path: Path) -> None:
    data = await _case_data()
    views = number_views(data)
    located = [
        (stop.point.lat, stop.point.lng)
        for view in views
        for stop in view.stops
        if stop.point.lat is not None and stop.point.lng is not None
    ]
    basemap = Basemap.open(make_basemap_dir(tmp_path, town_tiles(located)))
    assert basemap is not None

    maps = [
        track_svg(views, basemap),
        heat_svg(views, places(views), basemap),
        location_svg(views[0].stops[-1], basemap),
        route_svg(views[0], views[0].stops[-1], basemap),
    ]
    basemap.close()

    for svg in maps:
        assert svg is not None
        assert f'font-family="{MAP_FONT_FAMILY}"' in svg
        assert MAP_FONT_FAMILY.startswith("Orbitron Reporte,")
        assert "Roboto" not in svg
        # Ni un grueso que Orbitron no trae (Pango lo cambiaría a 400).
        assert 'font-weight="500"' not in svg
        # La escala y los nombres de calles en 400; la «N», en 700.
        assert 'font-weight="400"' in svg
        assert f'font-weight="700" fill="{INK}">N</text>' in svg
    track = maps[0]
    assert track is not None
    assert AVENUE in track


async def test_las_marcas_caben_en_su_recuadro_con_orbitron() -> None:
    data = await _case_data()

    svg = track_svg(number_views(data))

    assert svg is not None
    fits = _marker_fits(svg)
    assert fits
    for label, width, needed in fits:
        # La etiqueta en Orbitron 700 más su margen: no toca el borde (el
        # SVG escribe el ancho con un decimal).
        assert width >= round(needed + MARKER_PADDING, 1), label


async def test_el_mapa_de_otras_ubicaciones_necesita_mas_de_una() -> None:
    data = await _case_data()
    view = number_views(data)[0]
    alone = replace(view, stops=view.stops[:1])

    assert route_svg(alone, alone.stops[0]) is None
    svg = route_svg(view, view.located[-1])
    assert svg is not None
    assert ">A1<" in svg
    # La última va con la antena y su radio de 1 km, no con su etiqueta.
    assert ">A6<" not in svg
    assert LOCATED_RED in svg
    assert svg.count('class="antenna"') == 1
