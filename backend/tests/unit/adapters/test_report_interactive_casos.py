"""El reporte HTML interactivo se ve y se maneja como la pantalla «Casos».

Benji (05/12/2026): «los colores y los cambios de diseño también aplican
para el html». Estas pruebas cuidan lo que el HTML copia del reproductor de
«Casos» (frontend/src/components/Cases/): la cámara con «Vista general» de
entrada y «Seguir» solo si se pide (Play no la cambia), «Cámara:» para
elegir al principal, «Todo el trazado», la leyenda del calor en geos, la
ficha de una coincidencia y los colores en cuentas mate. También que el
reporte de un solo número (el historial) siga armándose.

No revisan colores por posición: el de cada número lo decide la vista
(view.py, por orden de alta) y aquí solo se exige que venga válido.
"""

from __future__ import annotations

import json
import re
from typing import Any

import pytest

from app.adapters.reports.render import WEB_SCRIPT, ReportRenderer
from app.application.ports.reports import ReportData
from app.domain.access import AuthUser, Role
from app.domain.reports import ReportFormat
from tests.unit.fake_reports import LOOKUP_ID, sample_world

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)
_PAYLOAD = re.compile(r'<script type="application/json" id="report-data">(.*?)</script>', re.S)
_HEX = re.compile(r"^#[0-9a-f]{6}$", re.I)


@pytest.fixture(scope="module")
def renderer() -> ReportRenderer:
    return ReportRenderer()


async def _case_data() -> ReportData:
    world = await sample_world()
    await world.reports().case(ANA, None, world.case_id, ReportFormat.PDF)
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


def _function(script: str, name: str) -> str:
    """El cuerpo de una función del script, hasta la siguiente del mismo nivel."""
    start = script.index(f"  function {name}(")
    end = script.find("\n  function ", start + 1)
    return script[start : end if end > 0 else len(script)]


async def test_la_carpeta_abre_con_la_vista_general_marcada(renderer: ReportRenderer) -> None:
    page = renderer.html(await _case_data())

    # Los mandos van fuera del mapa, antes de la escena (CameraControls).
    assert page.index('id="camera-bar"') < page.index('id="scene"')
    assert re.search(r'id="cam-overview" aria-pressed="true"', page)
    assert re.search(r'id="cam-follow" aria-pressed="false"', page)
    assert ">Vista general<" in page
    assert ">Seguir<" in page
    # «Cámara:» con su selector; el script lo muestra con dos números o más.
    assert ">Cámara:<" in page
    assert '<select id="camera-target"' in page
    assert re.search(r'id="camera-target-box" hidden', page)
    # La pantalla completa queda a la derecha, con «Todo el trazado».
    end = page.index('class="trayecto-mandos-fin"')
    assert end < page.index('id="full-route"') < page.index('id="cam-full"')


async def test_todo_el_trazado_viene_encendido(renderer: ReportRenderer) -> None:
    page = renderer.html(await _case_data())

    assert ">Todo el trazado<" in page
    assert re.search(r'class="hud-switch" id="full-route" role="switch" aria-checked="true"', page)
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    assert "fullRoute: true," in script
    # Apagado, la ruta, las paradas y los radios salen conforme llega el reloj.
    assert "var reached = state.fullRoute ? null : index;" in script
    # Sin guardar nada en el navegador.
    assert "localStorage." not in script


async def test_la_leyenda_del_calor_dice_geos_como_casos(renderer: ReportRenderer) -> None:
    page = renderer.html(await _case_data())

    assert ">Geos por zona<" in page
    assert "<span>Menos geos</span><span>Más geos</span>" in page
    assert ">Toca una zona para acercarte y ver su detalle<" in page
    assert 'id="heat-note"' not in page
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    # Las marcas: 1 geo, la mitad del tope y el tope de lo que se ve
    # (heatLegendMarks de ui/trajectoryHeat.ts).
    assert "[1, Math.round(top / 2), top]" in _function(script, "renderHeatLegend")
    places = _function(script, "renderPlaces")
    assert "heatMaxGeos = currentPlaces.length ? currentPlaces[0].geos : 1;" in places
    # La ficha de una zona (HeatSiteCard).
    card = _function(script, "placeContent")
    assert '"Detalle de la zona"' in card
    assert '"calor-ficha-total"' in card


async def test_play_no_cambia_el_modo_de_la_camara() -> None:
    script = WEB_SCRIPT.read_text(encoding="utf-8")

    playing = _function(script, "setPlaying")
    assert "setCamera(" not in playing
    assert "markCamera(" not in playing
    assert "follow" not in playing
    # De entrada, la vista general; solo «Seguir» persigue al principal.
    assert 'camera: "overview",' in script
    frame = _function(script, "renderFrame")
    assert 'if (state.camera === "follow" && state.mode === "route"' in frame
    # Elegir en «Cámara:» es pedir «Seguir».
    assert 'followNumber(Number(cameraSelect.value));\n    setCamera("follow");' in script


async def test_la_coincidencia_elegida_se_ve_en_el_mapa(renderer: ReportRenderer) -> None:
    page = renderer.html(await _case_data())

    assert re.search(r'id="coinc-dock" hidden', page)
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    focus = _function(script, "focusCoincidence")
    assert "setPlaying(false);" in focus
    assert 'markCamera("free");' in focus
    assert "pitch: 0," in focus
    assert "bearing: 0," in focus
    card = _function(script, "coincidenceCard")
    assert '"Cerrar la coincidencia"' in card
    assert '"Detalle de la coincidencia "' in card
    # ✕ o Esc regresan a la vista de antes; Play la cierra sin regresar.
    assert "closeCoincidence(true);" in script
    assert "closeCoincidence(false);" in _function(script, "setPlaying")


async def test_cada_numero_trae_su_color_valido_y_va_en_cuentas(renderer: ReportRenderer) -> None:
    payload = _payload(renderer.html(await _case_data()))

    numbers = payload["numbers"]
    assert len(numbers) >= 2
    assert all(_HEX.match(number["color"]) for number in numbers)
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    # Chips, «Cámara:», pistas, coincidencias y fichas usan la cuenta mate.
    beads = (
        "trayecto-carril-cuenta",
        "selector-cuenta",
        "trayecto-coinc-punto",
        "coinc-ficha-cuenta",
    )
    for piece in beads:
        assert piece in script


async def test_el_reporte_de_un_numero_sigue_armandose(renderer: ReportRenderer) -> None:
    page = renderer.html(await _lookup_data())

    payload = _payload(page)
    assert len(payload["numbers"]) == 1
    assert _HEX.match(payload["numbers"][0]["color"])
    # Los mismos mandos; «Cámara:» queda escondido (un solo número).
    assert re.search(r'id="cam-overview" aria-pressed="true"', page)
    assert re.search(r'id="camera-target-box" hidden', page)


async def test_el_panel_dice_el_dia_y_la_fecha_claros(renderer: ReportRenderer) -> None:
    # Benji (05/12/2026): la fecha chica y gris casi no se leía.
    page = renderer.html(await _case_data())

    fecha = re.search(r'<span class="trayecto-hud-fecha">(.*?)</span></span></dd>', page)
    assert fecha is not None
    assert '<span class="trayecto-hud-dia" id="hud-day"></span>' in fecha.group(1)
    assert '<span id="hud-date">' in fecha.group(1)
    # Ya no va como detalle gris.
    assert 'class="trayecto-hud-detalle" id="hud-date"' not in page
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    hud = _function(script, "renderHud")
    assert "setText(hud.day, weekdayText(date));" in hud
    # El día, corto, con mayúscula y en la Ciudad de México (formatHudClock).
    day = _function(script, "weekdayText")
    assert 'replace(".", "")' in day
    assert "toUpperCase()" in day
    assert 'weekday: "short"' in script


async def test_centrar_todos_los_puntos_pide_la_vista_general(renderer: ReportRenderer) -> None:
    page = renderer.html(await _case_data())

    # Dentro del mapa, escondido hasta que el mapa lo pone en su esquina.
    scene = page[page.index('id="scene"') : page.index('id="timeline"')]
    assert re.search(
        r'id="cam-fit" aria-label="Centrar todos los puntos" '
        r'data-tip="Centrar todos los puntos" hidden',
        scene,
    )
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    assert 'camFit.addEventListener("click", function () {\n    setCamera("overview");' in script
    # Abajo a la derecha, como un control más de MapLibre (encima del zoom).
    init = _function(script, "initMap")
    assert init.index("NavigationControl") < init.index("box.appendChild(camFit);")
    assert '"bottom-right",\n    );' in init
    # Sin antenas no hay qué encuadrar; sin mapa, no sale.
    assert "camFit.hidden = !map || !located(timeline.stops).length;" in script


async def test_los_mandos_van_del_inicio_al_final(renderer: ReportRenderer) -> None:
    # Benji (05/12/2026): al inicio, una parada atrás, Play, una adelante y
    # al final, cada uno con su tecla en el globo de ayuda.
    page = renderer.html(await _case_data())

    controls = page[page.index('<div class="mandos">') : page.index('class="barra-marco"')]
    found = re.findall(r'id="(\w+)" aria-label="([^"]+)" data-tip="([^"]+)"', controls)
    assert found == [
        ("first", "Ir al inicio", "Ir al inicio (Inicio)"),
        ("prev", "Parada anterior", "Parada anterior (←)"),
        ("play", "Reproducir", "Reproducir (Espacio)"),
        ("next", "Parada siguiente", "Parada siguiente (→)"),
        ("last", "Ir al final", "Ir al final (Fin)"),
    ]
    script = WEB_SCRIPT.read_text(encoding="utf-8")
    # Los extremos pausan; ninguno toca la cámara.
    for name in ("firstStop", "lastStop"):
        body = _function(script, name)
        assert "setPlaying(false);" in body
        assert "setCamera(" not in body
        assert "markCamera(" not in body
    assert "seek(0);" in _function(script, "firstStop")
    assert "seek(timeline.duration);" in _function(script, "lastStop")
    assert 'getElementById("first").addEventListener("click", firstStop);' in script
    assert 'getElementById("last").addEventListener("click", lastStop);' in script
    # El teclado: ← → una parada, Inicio y Fin, espacio Play/Pausa.
    keys = script[script.index("var PLAYER_KEYS = {") :]
    keys = keys[: keys.index("\n  });\n") + 1]
    for key in ('" ": function', "ArrowRight: function", "ArrowLeft: function"):
        assert key in keys
    assert "Home: firstStop," in keys
    assert "End: lastStop," in keys
    # Los campos y las listas se quedan con sus teclas.
    assert "event.defaultPrevented" in keys
    assert 'event.key !== " "' in keys


async def test_el_aro_de_una_zona_no_le_quita_el_mouse_al_pin() -> None:
    # Benji, 05/12/2026: en el calor la manita parpadeaba y el clic no
    # llegaba a la zona. El aro (.foco, 90 px) va encima del pin; si su caja
    # recibía el mouse, el pin creía que el mouse se fue y quitaba el aro,
    # en un ciclo sin fin.
    script = WEB_SCRIPT.read_text(encoding="utf-8")

    pins = _function(script, "makePins")
    assert "var ringBox = wrapMarker(ring);\n    // El aro solo señala" in pins
    assert 'ringBox.style.pointerEvents = "none";' in pins
    assert "new lib.Marker({ element: ringBox })" in pins
