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
