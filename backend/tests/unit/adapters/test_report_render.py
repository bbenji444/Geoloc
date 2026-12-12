"""``ReportRenderer``: el PDF se lee bien y el HTML interactivo es un solo archivo seguro.

Genera los archivos de verdad con la carpeta inventada de ``fake_reports``
(sin base, sin internet): la Ñ y los acentos tienen que salir en el texto del
PDF, y ningún texto de los datos puede cerrar un ``<script>`` del HTML.
"""

import base64
import hashlib
import io
import json
import re
from dataclasses import replace
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from pypdf import PdfReader

from app.adapters.reports import embedded_tiles as et
from app.adapters.reports.basemap import BASEMAP_CREDIT, Basemap, basemap_style
from app.adapters.reports.interactive import (
    LIVE_CREDIT,
    classic_script,
    classic_worker,
    inline_safe,
    payload_json,
)
from app.adapters.reports.render import (
    MAPLIBRE_MODULE,
    MAPLIBRE_WORKER,
    WEB_SCRIPT,
    ReportRenderer,
    live_origin,
)
from app.adapters.reports.track_map import track_svg
from app.adapters.reports.view import PALETTE, lane_color, number_views, subtitle
from app.application.ports.reports import ReportData
from app.domain.access import AuthUser, Role
from app.domain.cases import TrackPeriod
from app.domain.coincidences import COINCIDENCE_M
from app.domain.reports import ReportFormat
from tests.unit.fake_basemap import (
    LINESTRING,
    FakeFeature,
    encode_tile,
    make_basemap_dir,
    town_tiles,
)
from tests.unit.fake_reports import (
    DEMO_IMEI,
    DEMO_NUMBER,
    DEMO_TAC,
    LOOKUP_ID,
    NEW_NUMBER,
    OTHER_NUMBER,
    OTHER_TAC,
    add_newest,
    sample_world,
)

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)
_PAYLOAD = re.compile(r'<script type="application/json" id="report-data">(.*?)</script>', re.S)
# Lo más que debe pesar el HTML con el tope de calles lleno (ADR-0005): se
# abre con doble clic y se manda por correo interno.
MAX_HTML_BYTES = 8_000_000
LIVE_URL = "https://tiles.openfreemap.org/planet"
# Lo que pesan las letras y los íconos de verdad en un caso cargado: tres
# bloques de cada una de las tres letras (0-255 el español, 256-511 latino
# extendido, 8192-8447 comillas y guiones) y las dos imágenes de íconos. En
# geodata/output (03/12/2026) esos bloques pesan de 53 a 133 KB (~90 en
# promedio) y los íconos 16 y 28 KB: 100 KB a cada uno queda de sobra.
REAL_GLYPH_BLOCKS = (0, 256, 8192)
REAL_ASSET_BYTES = 100_000


@pytest.fixture(scope="module")
def renderer() -> ReportRenderer:
    return ReportRenderer()


async def _case_data(
    *, period: TrackPeriod | None = None, coincidence_m: float = COINCIDENCE_M
) -> ReportData:
    world = await sample_world()
    await world.reports().case(
        ANA, None, world.case_id, ReportFormat.PDF, period=period, coincidence_m=coincidence_m
    )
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


# Lo que dice de dónde salen los datos o cómo se consiguen (Benji,
# 11/12/2026: «no digas qué ya estamos usando… ni en los reportes, ni en el
# HTML»). El crédito de las calles se queda: lo pide su licencia.
_PROCEDURE = re.compile(
    r"Wikipedia|Wikidata|Commons|fuentes? públicas?|listas? públicas?|Fuentes:"
    r"|pregunta a la compañía|OpenFreeMap|mapa base del sistema|Del IMEI solo",
    re.IGNORECASE,
)


async def test_los_reportes_no_dicen_de_donde_salen_los_datos(renderer: ReportRenderer) -> None:
    case = await _case_data()
    single = await _lookup_data()

    texts = [
        _pdf_text(renderer.pdf(case)),
        _pdf_text(renderer.pdf(single)),
        renderer.pdf_markup(case),
        renderer.html(case),
    ]

    for text in texts:
        assert _PROCEDURE.search(text) is None, _PROCEDURE.search(text)
    # Ni las notas de trabajo del script y del CSS (strip_comments).
    page = renderer.html(case)
    assert "Benji" not in page
    assert "REPORT_LIVE_TILES_URL" not in page
    payload = json.loads(
        renderer.html(case).split('id="report-data">', 1)[1].split("</script>", 1)[0]
    )
    for device in payload["devices"]:
        assert "sources" not in device
        assert device["credit"] is None or "url" not in device["credit"]


async def test_el_html_es_un_solo_archivo_con_mapa_y_datos(renderer: ReportRenderer) -> None:
    data = await _case_data()

    page = renderer.html(data)

    assert page.startswith("<!doctype html>")
    # Nada se pide aparte: ni scripts, ni hojas de estilo, ni letras, ni el
    # estilo del mapa. Sin capa en vivo (este renderer), ni sus teselas.
    assert "<script src" not in page
    assert "<link" not in page
    assert not re.search(r"url\(\s*[\"']?(https?:)?//", page)
    assert "tiles.openfreemap.org" not in page
    assert "globalThis.maplibregl=" in page
    assert "import.meta" not in page
    assert 'id="maplibre-worker"' in page
    # La CSP de la página prohíbe cualquier conexión: todo va adentro.
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', page)
    assert csp is not None
    assert "default-src 'none'" in csp.group(1)
    assert "connect-src data:" in csp.group(1)
    assert "http" not in csp.group(1)
    # Las letras del sistema van adentro: solo se declaran Orbitron y Roboto.
    assert 'url("data:font/woff2;base64,' in page
    families = set(re.findall(r'font-family:\s*"([^"]+)"', page))
    assert families == {"Orbitron HUD", "Roboto HUD"}
    payload = _payload(page)
    # Sin mapa base ni capa en vivo (este renderer), el mapa va sin calles.
    assert payload["basemap"] is None
    assert payload["live"] is None
    assert payload["code"] == data.code
    # Benji, 04/12/2026: todas las consultas del número, sin «todo el
    # historial» ni consultas ligadas.
    assert "includeAll" not in payload
    assert payload["numbers"][0]["query"] == DEMO_NUMBER
    assert payload["numbers"][0]["truncated"] is False
    stops = payload["numbers"][0]["stops"]
    assert [stop["tag"] for stop in stops] == ["A1", "A2", "A3", "A4", "A5", "A6"]
    assert not any("inCase" in stop for stop in stops)
    assert payload["devices"][0]["image"].startswith("data:image/png;base64,")


async def test_los_filtros_de_la_tabla_son_selectores_con_rotulo(
    renderer: ReportRenderer,
) -> None:
    page = renderer.html(await _case_data())

    # Sin calendario nativo (cada navegador lo pinta a su modo, fuera del
    # estilo del sistema): las fechas se eligen por día en un selector.
    assert 'type="date"' not in page
    for field in ("filter-source", "filter-from", "filter-to"):
        select = re.search(rf'<select id="{field}"[^>]*>', page)
        assert select is not None, field
        # El rótulo visible es el nombre accesible del selector y del botón
        # que lo reemplaza en pantalla (interactive.js, selector()).
        assert f'aria-labelledby="{field}-label"' in select.group(0)
        assert f'id="{field}-label"' in page


async def test_la_portada_dice_el_periodo_y_el_radio() -> None:
    # Benji, 04/12/2026: el reporte dice con qué periodo y con qué radio de
    # coincidencia se armó.
    whole = await _case_data()
    bounded = await _case_data(
        period=TrackPeriod(date(2026, 12, 1), date(2026, 12, 4)), coincidence_m=1500
    )
    since = await _case_data(period=TrackPeriod(date(2026, 12, 1), None))
    until = await _case_data(period=TrackPeriod(None, date(2026, 12, 4)))

    assert subtitle(whole) == (
        "Carpeta abierta · 2 números · Periodo: todo el historial · Radio de coincidencia: 500 m"
    )
    assert subtitle(bounded) == (
        "Carpeta abierta · 2 números · Periodo: del 01/12/2026 al 04/12/2026 · "
        "Radio de coincidencia: 1,500 m"
    )
    assert "· Periodo: desde el 01/12/2026 ·" in subtitle(since)
    assert "· Periodo: hasta el 04/12/2026 ·" in subtitle(until)
    assert subtitle(await _lookup_data()) == "Consulta individual del historial"


async def test_el_pdf_lleva_el_periodo_y_el_radio_en_la_ficha_y_las_coincidencias(
    renderer: ReportRenderer,
) -> None:
    data = await _case_data(
        period=TrackPeriod(date(2026, 12, 1), date(2026, 12, 4)), coincidence_m=800
    )

    markup = renderer.pdf_markup(data)
    text = _pdf_text(renderer.pdf(data))

    assert "<th>Periodo</th><td>Del 01/12/2026 al 04/12/2026</td>" in markup
    assert "<th>Radio de coincidencia</th><td>800 m</td>" in markup
    assert "Radio de coincidencia: 800 m. Dos números a menos de 800 m entre" in markup
    assert "periodo: del 01/12/2026 al 04/12/2026" in markup
    assert re.search(r"Del\s+01/12/2026\s+al\s+04/12/2026", text)
    assert re.search(r"Radio\s+de\s+coincidencia:\s+800\s+m", text)


async def test_un_periodo_sin_consultas_lo_dice(renderer: ReportRenderer) -> None:
    data = await _case_data(period=TrackPeriod(date(2026, 12, 2), None))

    markup = renderer.pdf_markup(data)

    assert "Sin consultas en el periodo (desde el 02/12/2026)." in markup


async def test_el_html_lleva_el_periodo_y_el_radio(renderer: ReportRenderer) -> None:
    data = await _case_data(period=TrackPeriod(None, date(2026, 12, 4)), coincidence_m=2000)

    page = renderer.html(data)

    content = _payload(page)
    assert "Periodo: hasta el 04/12/2026 · Radio de coincidencia: 2,000 m" in page
    assert content["subtitle"] == subtitle(data)
    assert content["coincidences"]["radiusM"] == 2000
    assert content["coincidences"]["rule"].startswith("Radio de coincidencia: 2,000 m. ")
    assert "period" not in content


async def test_los_colores_son_mate_y_sin_brillos(renderer: ReportRenderer) -> None:
    # Benji, 04/12/2026 (por su jefe): «que no sean tan IA o tan
    # brillosos… un poquito más mate».
    data = await _case_data()

    content = _payload(renderer.html(data))
    single = _payload(renderer.html(replace(data, numbers=data.numbers[:1])))

    assert PALETTE == (
        "#4a90b8",
        "#b0607e",
        "#8f9e45",
        "#8170b8",
        "#c06a52",
        "#c4a443",
        "#5a74b0",
        "#4f9a7c",
        "#c57f3e",
    )
    # Por su orden de alta: el de abajo («B») entró primero, en azul acero.
    assert [number["color"] for number in content["numbers"]] == ["#b0607e", "#4a90b8"]
    # La ruta de un solo número va en azul acero.
    assert single["numbers"][0]["color"] == "#4a90b8"
    # Sin las capas de brillo de la ruta (el halo y el núcleo blanco de antes).
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    assert "-glow" not in script
    assert "-core" not in script
    assert 'var LANE_BLUE = "#4a90b8";' in script


def _located(data: ReportData) -> list[tuple[float, float]]:
    return [
        (stop.point.lat, stop.point.lng)
        for view in number_views(data)
        for stop in view.stops
        if stop.point.lat is not None and stop.point.lng is not None
    ]


def _noise_tile(seed: str, size: int) -> bytes:
    """Una MVT válida de ``size`` bytes que no se deja comprimir.

    Una sola calle cuyo ``kind`` es texto que parece al azar (siempre el
    mismo para la misma semilla) y cuyo nombre pide tres bloques de letras
    («ő» del 256-511 y «’» del 8192-8447, además del 0-255).
    """
    text = base64.b64encode(hashlib.shake_256(seed.encode()).digest(size)).decode()

    def tile(kind: str) -> bytes:
        props = {"name": "Calle Kőrösi’", "kind": kind}
        return encode_tile({"roads": [FakeFeature(LINESTRING, props, [[(0, 0), (9, 9)]])]})

    # Lo que sobra del tope (llaves, geometría, largos) se quita del texto.
    return tile(text[: len(text) - (len(tile(text)) - size)])


def _csp(page: str) -> str:
    found = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', page)
    assert found is not None
    return found.group(1)


async def test_sin_red_el_html_lleva_las_calles_del_mapa_base(tmp_path: Path) -> None:
    data = await _case_data()
    basemap = Basemap.open(make_basemap_dir(tmp_path, town_tiles(_located(data))))
    assert basemap is not None

    page = ReportRenderer(basemap=basemap).html(data)
    basemap.close()

    payload = _payload(page)
    streets = payload["basemap"]
    assert streets is not None
    assert streets["tiles"]
    assert streets["gzip"] is True
    # Las capas, colores y letras del globo de noche (basemap-style.json).
    assert streets["layers"] == basemap_style()["layers"]
    assert "Noto Sans Regular/0-255" in streets["glyphs"]
    assert set(streets["sprites"]) == {"1", "2"}
    assert streets["maxZoom"] == 14
    assert streets["minZoom"] < streets["maxZoom"]
    assert streets["credit"] == BASEMAP_CREDIT
    assert payload["mapColors"] == basemap_style()["flavors"]["dark"]
    # Las teselas son de la zona de la carpeta: sus puntos caen adentro.
    west, south, east, north = streets["bounds"]
    assert all(west < lng < east and south < lat < north for lat, lng in _located(data))
    # Sin capa en vivo la página no se conecta a nadie.
    assert payload["live"] is None
    assert "http" not in _csp(page)
    assert "tiles.openfreemap.org" not in page
    assert BASEMAP_CREDIT in page


async def test_con_red_el_html_suma_la_capa_en_vivo(tmp_path: Path) -> None:
    data = await _case_data()
    basemap = Basemap.open(make_basemap_dir(tmp_path, town_tiles(_located(data))))
    assert basemap is not None

    page = ReportRenderer(basemap=basemap, live_tiles_url=LIVE_URL).html(data)
    basemap.close()

    payload = _payload(page)
    assert payload["basemap"]["tiles"]
    assert payload["live"] == {"url": LIVE_URL, "credit": LIVE_CREDIT}
    # La única conexión que deja la CSP: el origen de la capa en vivo.
    csp = _csp(page)
    assert "connect-src data: https://tiles.openfreemap.org;" in csp
    assert re.findall(r"https?://[^\s;]+", csp) == ["https://tiles.openfreemap.org"]
    assert LIVE_CREDIT in page


def test_la_capa_en_vivo_solo_por_https() -> None:
    assert live_origin(LIVE_URL) == "https://tiles.openfreemap.org"
    assert live_origin("https://mapas.example.org:8443/tiles.json") == (
        "https://mapas.example.org:8443"
    )
    assert live_origin("http://tiles.openfreemap.org/planet") is None
    assert live_origin("") is None
    assert live_origin(None) is None


async def test_sin_mapa_base_la_capa_en_vivo_va_sola() -> None:
    data = await _case_data()

    page = ReportRenderer(live_tiles_url=LIVE_URL).html(data)

    payload = _payload(page)
    assert payload["basemap"] is None
    assert payload["live"]["url"] == LIVE_URL
    assert payload["numbers"][0]["stops"]


async def test_el_html_con_el_tope_de_calles_no_pasa_de_8_mb(tmp_path: Path) -> None:
    data = await _case_data()
    keys = et.wanted_tiles(_located(data), 14)
    # Teselas que no se comprimen (bytes que parecen al azar, siempre los
    # mismos) y del tamaño justo para llenar el tope con diez; letras e
    # íconos del tamaño de los de verdad.
    size = et.MAX_EMBEDDED_BYTES // 10
    tiles = {key: _noise_tile(repr(key), size) for key in keys[:12]}
    folder = make_basemap_dir(
        tmp_path, tiles, compress=False, blocks=REAL_GLYPH_BLOCKS, asset_padding=REAL_ASSET_BYTES
    )
    basemap = Basemap.open(folder)
    assert basemap is not None

    page = ReportRenderer(basemap=basemap, live_tiles_url=LIVE_URL).html(data)
    basemap.close()

    streets = _payload(page)["basemap"]
    assert len(streets["tiles"]) == 10
    assert sum(len(base64.b64decode(t)) for t in streets["tiles"].values()) <= (
        et.MAX_EMBEDDED_BYTES
    )
    assert len(page.encode("utf-8")) <= MAX_HTML_BYTES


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
    assert "addProtocol:" in script


def test_maplibre_del_vendor_arranca_un_worker_clasico_si_la_url_acaba_en_cjs() -> None:
    # interactive.js (WORKER_SUFFIX) se apoya en estas tres cosas de MapLibre
    # 6: una URL que acaba en «.cjs» pide un worker clásico, si no es del
    # mismo origen la baja con fetch y la vuelve blob:. Desde file:// Chrome
    # no arranca un worker módulo. Si una versión nueva lo cambia, esto falla
    # antes de que el mapa se quede en blanco.
    module = MAPLIBRE_MODULE.read_text(encoding="utf-8")

    assert ".endsWith(`.cjs`)" in module
    assert "falling back to classic worker" in module
    assert "Failed to fetch worker script" in module


def test_el_worker_del_vendor_se_vuelve_script_clasico() -> None:
    worker = classic_worker(MAPLIBRE_WORKER.read_text(encoding="utf-8"))

    assert "export" not in worker[-200:]
    assert "import.meta" not in worker
    assert "sourceMappingURL" not in worker


def test_classic_worker_quita_el_export_y_rechaza_imports() -> None:
    assert classic_worker("class W{};self.w=new W;export{W as default};") == (
        "class W{};self.w=new W;"
    )
    with pytest.raises(ValueError, match="export"):
        classic_worker("self.a=1;")
    with pytest.raises(ValueError, match="import"):
        classic_worker('import{x}from"./y.js";self.a=x;export{x};')
    with pytest.raises(ValueError, match="import"):
        classic_worker("self.u=import.meta.url;export{u};")


def _css_block(page: str, opening: str) -> str:
    """Devuelve el bloque CSS que abre ``opening`` hasta su llave de cierre.

    Args:
        page: El HTML con la hoja de estilo en línea.
        opening: El inicio exacto del bloque, con su llave (``"@media print {"``).

    Returns:
        El texto entre la llave que abre y la que la cierra (llaves anidadas
        incluidas).

    Raises:
        AssertionError: Si el bloque no se cierra.
    """
    start = page.index(opening) + len(opening)
    depth = 1
    for index in range(start, len(page)):
        if page[index] == "{":
            depth += 1
        elif page[index] == "}":
            depth -= 1
            if depth == 0:
                return page[start:index]
    raise AssertionError(f"bloque sin cerrar: {opening}")


async def test_la_foto_del_equipo_se_abre_en_un_visor_accesible(
    renderer: ReportRenderer,
) -> None:
    # Benji, 03/12/2026: al darle clic a la foto del equipo se ve en grande.
    page = renderer.html(await _case_data())

    viewer = re.search(r'<div class="visor" id="viewer"[^>]*>', page)
    assert viewer is not None
    tag = viewer.group(0)
    assert 'role="dialog"' in tag
    assert 'aria-modal="true"' in tag
    assert 'aria-labelledby="viewer-caption"' in tag
    # Cerrado al abrir la página; la X tiene nombre para el lector.
    assert tag.endswith(" hidden>")
    assert re.search(r'id="viewer-close"[^>]*aria-label="Cerrar la foto ampliada"', page)
    assert 'id="viewer-img"' in page
    # Lo abre el botón de la foto y se cierra con Esc o con clic en el velo,
    # sin nada de fuera (el archivo sigue sin scripts externos).
    assert '"equipo-foto"' in page
    assert "Ampliar la foto de " in page
    assert 'event.key === "Escape"' in page
    assert "event.target === viewer" in page
    assert "<script src" not in page
    # Impreso no sale.
    assert ".visor," in _css_block(page, "@media print {")


async def test_las_cifras_son_una_banda_delgada(renderer: ReportRenderer) -> None:
    # Benji, 03/12/2026: las seis cifras de arriba eran muy grandes; ahora
    # una banda de chips con rayas finas, la cifra en Orbitron.
    page = renderer.html(await _case_data())

    kpis = _css_block(page, "\n.kpis {")
    assert "display: flex" in kpis
    assert "grid-template-columns" not in kpis
    assert "--kpi-alto: 52px" in kpis
    assert "border-left: 1px solid" in _css_block(page, ".kpi + .kpi {")
    value = _css_block(page, ".kpi-valor {")
    assert "var(--head)" in value
    assert "1.45rem" not in value


async def test_las_animaciones_respetan_reducir_movimiento_y_la_impresion(
    renderer: ReportRenderer,
) -> None:
    page = renderer.html(await _case_data())

    # Las entradas y barridos solo con movimiento permitido…
    allowed = _css_block(page, "@media (prefers-reduced-motion: no-preference) {")
    assert "animation: entra " in allowed
    assert "animation: barre " in allowed
    assert "transform: scale(0.96)" in allowed
    # …con «Reducir movimiento» nada se anima ni transiciona…
    reduced = _css_block(page, "@media (prefers-reduced-motion: reduce) {")
    assert "animation: none !important" in reduced
    assert "transition: none !important" in reduced
    # …y en papel tampoco.
    printed = _css_block(page, "@media print {")
    assert "animation: none !important" in printed
    # Sobrio, como pidió Benji: ningún brillo de neón en el texto.
    assert re.findall(r"text-shadow:\s*([^;]+);", page) == ["none"]


async def test_elegir_un_lugar_o_una_consulta_lleva_el_mapa_a_nivel_de_calle(
    renderer: ReportRenderer,
) -> None:
    # Benji, 03/12/2026: como en «Casos», al tocar un lugar del calor, un
    # pin o una fila, el mapa vuela a esa zona a nivel de calle; con
    # «Reducir movimiento» salta sin animar.
    page = renderer.html(await _case_data())

    # Benji, 04/12/2026: ni tan cerca ni tan lejos (14.5 una parada, 15 una
    # zona de calor) y, al cerrar la ficha con la ✕, regresa a la vista de antes.
    assert "var STOP_ZOOM = 14.5;" in page
    assert "var HEAT_ZOOM = 15;" in page
    helper = _css_block(page, "function flyToZone(lng, lat, zoom) {")
    assert "zoom || STOP_ZOOM" in helper
    assert "savedView = {" in helper
    assert "if (reduceMotion) map.jumpTo(target);" in helper
    assert "map.flyTo(" in helper
    # La lista de lugares, el pin del calor, el clic en el mapa de calor y
    # la consulta elegida (fila, barra o pin) pasan por ahí.
    assert page.count("flyToZone(place.lng, place.lat, HEAT_ZOOM);") == 3
    assert "flyToZone(stop.lng, stop.lat);" in page
    # Las dos fichas regresan con su ✕; tocar fuera solo cierra.
    assert page.count("returnOnClose(popup);") == 2
    assert "function returnToSavedView() {" in page
    # Ninguna otra ruta se queda en el zoom de antes.
    assert "FOCUS_ZOOM" not in page


async def test_el_panel_de_datos_es_vertical_y_dice_lo_primordial(
    renderer: ReportRenderer,
) -> None:
    # Benji, 05/12/2026, como en «Casos» (TrajectoryHud): «de manera vertical
    # pegada al lado izquierdo del mapa… sin ocupar tanto espacio… lo más
    # primordial». La tira de la parada (arriba) y la del HUD con la
    # velocidad (abajo) se juntan en un solo panel.
    page = renderer.html(await _case_data())

    panel = re.search(r'<section class="trayecto-hud" id="hud"[^>]*>(.*?)</section>', page, re.S)
    assert panel is not None
    assert 'aria-label="Panel de datos"' in panel.group(0)
    body = panel.group(1)
    # La cabeza: la cuenta del color del número, el número y su etiqueta.
    assert 'class="color-3d trayecto-hud-cuenta" id="hud-color"' in body
    # De arriba abajo: la parada con su compañía, la hora y la fecha, el
    # lugar con su radio, y lo recorrido con el total.
    parts = (
        "hud-number",
        "hud-label",
        "hud-stop-n",
        "hud-marks",
        "hud-time",
        "hud-day",
        "hud-date",
        "hud-place",
        "hud-radius",
        "hud-traveled",
        "hud-total",
    )
    spots = [body.index(f'id="{part}"') for part in parts]
    assert spots == sorted(spots)
    # A la vista lo dice el ícono; el rótulo, el lector de pantalla.
    labels = re.findall(r'<span class="solo-lector">([^<]+)</span>', body)
    assert labels == ["Hora", "Lugar", "Recorrido"]
    # Sin velocidad en el panel: sigue en la gráfica, las cifras y 1×…8×.
    assert "elocidad" not in body
    assert 'aria-label="Velocidad por tramo"' in page
    assert '"Velocidad media"' in page
    assert 'aria-label="Velocidad de la reproducción"' in page
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    fill = _css_block(script, "function renderHud(lane, frame, clock) {")
    assert "speed" not in fill
    assert "elocidad" not in fill
    # Los chips de arriba y los medidores de abajo ya no existen (la palabra
    # queda en los comentarios que cuentan cómo era antes).
    assert 'id="stop-chips"' not in page
    assert 'class="hud"' not in page
    assert ".medidor" not in page
    assert '"medidor' not in script
    assert "renderStopChips" not in script
    # «Parada N de M» con las paradas del número, su compañía y sus avisos.
    stop = _css_block(script, "function renderHudStop(lane, stop) {")
    assert '"Parada " + (lane.stops.indexOf(stop) + 1) + " de " + lane.stops.length' in stop
    assert "carrierLogo(stop.source, stop.sourceName)" in stop
    assert '"Sin coordenadas"' in stop
    assert '"Automática"' in stop
    # Con varios números, el panel es el del número que sigue la cámara.
    assert "renderHud(lead, leadFrame, clock);" in script
    assert "renderHudStop(lead, leadStop);" in script
    assert "chase(lead, leadFrame);" in script
    # La cuenta, mate y del color con que el mapa pinta su marcador.
    assert "multi ? number.color : marker ? stopColor(marker) : LANE_BLUE" in fill
    bead = _css_block(page, "\n.color-3d {")
    assert "var(--color-3d, var(--numero))" in bead
    assert "inset 0 0 0 1px rgb(2 6 23 / 0.35)" in bead


async def test_toda_la_cabeza_pliega_el_panel(renderer: ReportRenderer) -> None:
    # Benji, 04/12/2026: el panel se pliega y, plegado, queda solo la cabeza.
    page = renderer.html(await _case_data())

    button = re.search(r'<button[^>]*id="hud-toggle"[^>]*>', page)
    assert button is not None
    for attribute in (
        'aria-expanded="true"',
        'aria-controls="hud-body"',
        'aria-label="Plegar el panel de datos"',
    ):
        assert attribute in button.group(0)
    assert 'id="hud-body"' in page
    # El ::after del botón cubre todo el renglón de la cabeza.
    assert "position: relative" in _css_block(page, "\n.trayecto-hud-cabeza {")
    assert "inset: 0" in _css_block(page, "\n.trayecto-hud-plegar::after {")
    # Plegado, el cuerpo se cierra (grid-template-rows de 1fr a 0fr), con
    # animación que «Reducir movimiento» quita (la regla de todo el reporte).
    closed = '.trayecto-hud[data-collapsed="true"] .trayecto-hud-cuerpo {'
    assert "grid-template-rows: 0fr" in _css_block(page, closed)
    assert "transition: grid-template-rows" in _css_block(page, "\n.trayecto-hud-cuerpo {")
    reduced = _css_block(page, "@media (prefers-reduced-motion: reduce) {")
    assert "transition: none !important" in reduced
    # El script dice el estado al lector y cambia el nombre del botón.
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    toggle = _css_block(script, "function setHudCollapsed(collapsed) {")
    assert 'hud.toggle.setAttribute("aria-expanded", String(!collapsed));' in toggle
    assert 'hud.body.setAttribute("aria-hidden", String(collapsed));' in toggle
    assert 'var HUD_EXPAND = "Desplegar el panel de datos";' in script
    # La elección no se guarda en el navegador.
    assert "localStorage." not in script
    assert "sessionStorage." not in script
    # Para el dedo, la cabeza mide 44 px (especificación 9.6).
    touch = _css_block(page, "@media (max-width: 767px), (pointer: coarse) {")
    assert ".trayecto-hud-cabeza {\n    min-height: 44px;" in touch


async def test_el_panel_no_se_encima_ni_se_imprime(renderer: ReportRenderer) -> None:
    page = renderer.html(await _case_data())

    # Arriba a la izquierda dentro del mapa: 188 px; 152 en un trayecto
    # angosto (celular, con letra más chica) y 212 en uno ancho.
    panel = _css_block(page, "\n.trayecto-hud {")
    assert "top: var(--trayecto-hud-orilla)" in panel
    assert "left: var(--trayecto-hud-orilla)" in panel
    assert "width: var(--trayecto-hud-ancho)" in panel
    assert "--trayecto-hud-ancho: 188px" in page
    narrow = _css_block(page, "@container trayecto (max-width: 639px) {")
    assert "--trayecto-hud-ancho: 152px" in narrow
    assert ".trayecto-hud-hora {\n    font-size: 13px;" in narrow
    wide = _css_block(page, "@container trayecto (min-width: 1100px) {")
    assert "--trayecto-hud-ancho: 212px" in wide
    # Las cámaras de arriba van a su derecha, no encima.
    cameras = _css_block(page, ".escena:has(> .trayecto-hud:not([hidden])) > .arriba {")
    assert "var(--trayecto-hud-orilla) + var(--trayecto-hud-ancho)" in cameras
    # En el calor se esconde (queda la leyenda) y sin consultas también.
    assert "hud.box.hidden = heat || !timeline.stops.length;" in page
    # Abajo ya no se reserva la tira: escala, zoom y avisos van en su orilla.
    assert "--hud-reserva" not in page
    assert ".escena .maplibregl-ctrl-bottom-right," not in page
    # En papel no sale.
    assert ".trayecto-hud," in _css_block(page, "@media print {")


def test_la_camara_encuadra_en_lo_que_el_panel_no_tapa() -> None:
    # Benji, 05/12/2026 (como TrajectoryMap): la vista general, seguir e ir
    # a una parada dejan la ruta en lo que el panel y los mandos no tapan.
    # Antes eran dos números fijos: la tira del HUD (70 px abajo) y los
    # chips (56 px arriba), que no sabían del panel ni de si estaba plegado.
    script = WEB_SCRIPT.read_text(encoding="utf-8")

    assert "HUD_COVER_PX" not in script
    assert "TOP_COVER_PX" not in script
    for constant in (
        "var MAX_COVER_SHARE = 0.3;",
        "var MAX_SIDE_COVER_SHARE = 0.5;",
        "var COVER_GAP_PX = 16;",
        "var RESIZE_TOLERANCE_PX = 2;",
        "var FIT_MIN_FREE_SHARE = 0.25;",
    ):
        assert constant in script
    # El panel cuenta del lado que menos mapa quita: a la izquierda
    # desplegado en un mapa ancho; arriba plegado o en el celular.
    side = _css_block(script, "function panelCover(width, height, panel) {")
    assert "if (left * height <= top * width)" in side
    assert "Math.min(left, width * MAX_SIDE_COVER_SHARE)" in side
    assert "Math.min(top, height * MAX_SIDE_COVER_SHARE)" in side
    # Escondido no tapa; en el calor tapa la leyenda y, sin calles, el aviso
    # de la esquina (abajo al centro, encima de la ruta).
    insets = _css_block(script, "function coverInsets(width, height) {")
    assert "hud.box.hidden ? null : hud.box" in insets
    assert 'state.mode === "heat" ? coveredBelow(height, heatLegend) : 0' in insets
    assert "coveredBelow(height, cornerNotice())" in insets
    notice = _css_block(script, "function cornerNotice() {")
    assert 'mapStatus.classList.contains("esquina") && mapStatus.textContent' in notice
    # La leyenda del reporte (con su nota) mide más que la de «Casos»: abajo
    # cuenta completa, sin el tope de las cámaras; fitPadding deja lugar.
    below = _css_block(script, "function coveredBelow(height, cover) {")
    assert "MAX_COVER_SHARE" not in below
    assert "COVER_GAP_PX" in below
    # Cada encuadre usa lo medido, achicado si no cabe (fitPadding).
    assert "padding: overviewPadding()," in _css_block(script, "function overview(duration) {")
    assert "padding: overviewPadding()" in _css_block(script, "function intro() {")
    chase = _css_block(script, "function chase(lane, frame) {")
    assert "left: layout.left," in chase
    assert "bottom: layout.bottom," in chase
    fly = _css_block(script, "function flyToZone(lng, lat, zoom) {")
    assert "padding: fitPadding(layout.width, layout.height, {" in fly
    # Se mide al cambiar de tamaño (no en cada cuadro), también el aviso, y,
    # en la vista general, se vuelve a encuadrar sin cortar un vuelo: si la
    # cámara va en camino, al llegar.
    assert "new ResizeObserver(onCoversResize)" in script
    assert "[mapBox, hud.box, sceneTop, heatLegend, mapStatus].forEach(" in script
    resize = _css_block(script, "function onCoversResize() {")
    assert "RESIZE_TOLERANCE_PX" in resize
    assert "requestAnimationFrame(refitOverview)" in resize
    refit = _css_block(script, "function refitOverview() {")
    assert "if (!overviewShown) return;" in refit
    assert "if (!map.isMoving()) {" in refit
    assert 'map.once("moveend", function () {' in refit
    # El calor se encuadra ya sin el panel y con la leyenda.
    mode = _css_block(script, "function setMode(mode) {")
    assert mode.index("applyMode();") < mode.index("overview(OVERVIEW_MS)")


async def test_sin_coordenadas_no_hay_mapa() -> None:
    data = await _case_data()
    empty = replace(
        data,
        numbers=tuple(replace(number, points=(), legs=()) for number in data.numbers),
    )

    assert track_svg(number_views(empty)) is None


async def test_cada_equipo_dice_de_que_numero_es(renderer: ReportRenderer) -> None:
    # Benji, 03/12/2026: «especifica a qué número de teléfono pertenece cada
    # equipo», con la letra y el color del número.
    data = await _case_data()

    devices = {device["tac"]: device for device in _payload(renderer.html(data))["devices"]}

    letters = {view.number.query: view for view in number_views(data)}
    demo, other = letters[DEMO_NUMBER], letters[OTHER_NUMBER]
    assert devices[DEMO_TAC]["numbers"] == [
        {
            "letter": demo.letter,
            "color": demo.color,
            "phone": "55 5000 6666",
            "label": "Sospechoso 1",
        }
    ]
    assert [n["letter"] for n in devices[OTHER_TAC]["numbers"]] == [other.letter]


async def test_un_equipo_que_usan_varios_numeros_los_lista_todos(
    renderer: ReportRenderer,
) -> None:
    data = await _case_data()
    shared = tuple(
        replace(number, points=tuple(replace(p, imei=DEMO_IMEI) for p in number.points))
        for number in data.numbers
    )

    payload = _payload(renderer.html(replace(data, numbers=shared)))

    (device,) = [d for d in payload["devices"] if d["tac"] == DEMO_TAC]
    assert [n["phone"] for n in device["numbers"]] == [n["phone"] for n in payload["numbers"]]


async def test_el_color_elegido_en_la_pantalla_va_en_el_pdf_y_en_el_html(
    renderer: ReportRenderer,
) -> None:
    # Benji, 05/12/2026: el mismo número, del mismo color en la pantalla y
    # en el reporte, también si se le cambió el de fábrica.
    world = await sample_world()
    await world.reports().case(
        ANA, None, world.case_id, ReportFormat.PDF, colors={OTHER_NUMBER: "#c06a52"}
    )
    data = world.documents.seen[-1]

    colors = {view.number.query: view.color for view in number_views(data)}
    content = _payload(renderer.html(data))

    assert colors == {DEMO_NUMBER: PALETTE[1], OTHER_NUMBER: "#c06a52"}
    assert {n["query"]: n["color"] for n in content["numbers"]} == colors
    assert "#c06a52" in renderer.pdf_markup(data)
    # El de fábrica del que se cambió (entró primero) ya no sale.
    assert PALETTE[0] not in renderer.pdf_markup(data)


async def test_agregar_un_numero_no_cambia_el_color_de_los_demas(
    renderer: ReportRenderer,
) -> None:
    # Revisión del 05/12/2026 (Benji eligió el orden de alta): el color de
    # fábrica sale del orden en que entró cada número, igual que en «Casos».
    # Antes salía de su lugar en la lista (el más reciente arriba) y, al
    # agregar uno, los demás cambiaban de color en la pantalla y el reporte.
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.HTML)
    before = {view.number.query: view.color for view in number_views(world.documents.seen[-1])}

    await add_newest(world, NEW_NUMBER, "Chofer")
    await world.reports().case(ANA, None, world.case_id, ReportFormat.HTML)
    data = world.documents.seen[-1]
    views = number_views(data)

    assert before == {DEMO_NUMBER: PALETTE[1], OTHER_NUMBER: PALETTE[0]}
    # El nuevo va arriba, con la «A» y el color siguiente; los demás, igual.
    assert [(view.letter, view.number.query) for view in views] == [
        ("A", NEW_NUMBER),
        ("B", DEMO_NUMBER),
        ("C", OTHER_NUMBER),
    ]
    assert {view.number.query: view.color for view in views} == before | {NEW_NUMBER: PALETTE[2]}
    # El HTML y el PDF, con los mismos colores.
    content = _payload(renderer.html(data))
    assert [n["color"] for n in content["numbers"]] == [PALETTE[2], PALETTE[1], PALETTE[0]]
    markup = renderer.pdf_markup(data)
    assert all(color in markup for color in PALETTE[:3])


def test_los_colores_de_fabrica_se_repiten_al_acabarse() -> None:
    count = len(PALETTE) + 1
    # El primero que entró (abajo) y el último (arriba) comparten el primero.
    assert lane_color(count - 1, count) == PALETTE[0]
    assert lane_color(0, count) == PALETTE[0]
