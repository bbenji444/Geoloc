"""El cuadro de Wikipedia: características por grupo y solo las del modelo buscado."""

import json
from pathlib import Path

import pytest

from app.adapters.devices.infobox import MAX_VALUE_CHARS, header_applies, sections_from_infobox

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "devices"


def _parsed_html(fixture: str) -> str:
    body = json.loads((FIXTURES / fixture).read_text(encoding="utf-8"))
    html = body["parse"]["text"]
    assert isinstance(html, str)
    return html


def _s25_html() -> str:
    return _parsed_html("wikipedia_parse_s25.json")


def _values(model: str) -> dict[str, str]:
    return {
        item.label: item.value
        for section in sections_from_infobox(_s25_html(), model)
        for item in section.items
    }


def test_ordena_el_cuadro_en_grupos_en_espanol() -> None:
    sections = sections_from_infobox(_s25_html(), "Samsung Galaxy S25 Ultra")
    assert [section.title for section in sections] == [
        "General",
        "Pantalla",
        "Procesador",
        "Memoria",
        "Cámaras",
        "Batería",
        "Red y conectividad",
        "Sistema",
        "Sensores y sonido",
    ]


def test_se_queda_con_los_valores_del_modelo_buscado() -> None:
    values = _values("Samsung Galaxy S25 Ultra")
    assert values["Batería"] == "Li-ion 5000 mAh"
    assert values["Peso"] == "218 g (7.7 oz)"
    assert values["Chip"] == "Qualcomm Snapdragon 8 Elite For Galaxy (3 nm)"
    assert values["Almacenamiento"] == "256/512 GB, 1 TB\nUFS 4.0"
    assert values["Pantalla"].startswith("Dynamic LTPO AMOLED 2X")
    assert "6.9 in" in values["Pantalla"]
    assert "6.2 in" not in values["Pantalla"]
    assert values["Trasera"].startswith("200 MP")
    assert "S25 Edge" not in values["Trasera"]


def test_lo_que_vale_para_todos_se_conserva() -> None:
    values = _values("Samsung Galaxy S25 Ultra")
    # «All: Qi2…» vale para todos; «S25 & S25 Edge: 25W» no es del Ultra.
    assert "Super fast charging 2.0 at 45W" in values["Carga"]
    assert "Qi2 wireless charging" in values["Carga"]
    assert "at 25W" not in values["Carga"]
    assert values["Redes"] == "2G / 3G / 4G / 5G"
    assert values["Sistema operativo"] == "Android 15 with One UI 7"


def test_quita_lo_que_wikipedia_esconde_y_las_notas() -> None:
    values = _values("Samsung Galaxy S25 Ultra")
    assert values["Lanzamiento"] == "February 7, 2025"
    assert "ago" not in values["Lanzamiento"]
    assert "[" not in values["Fabricante"]


def test_otro_modelo_de_la_serie_recibe_sus_valores() -> None:
    values = _values("Samsung Galaxy S25+")
    assert values["Batería"] == "Li-ion 4900 mAh"
    assert values["Peso"] == "190 g (6.7 oz)"


def test_si_ningun_encabezado_nombra_al_modelo_deja_todo() -> None:
    values = _values("Samsung Galaxy S25 Lite")
    assert "S25 Ultra: Li-ion 5000 mAh" in values["Batería"]
    assert "S25: Li-ion 4000 mAh" in values["Batería"]


def test_sin_cuadro_no_hay_caracteristicas() -> None:
    assert sections_from_infobox("<p>Sin cuadro</p>", "Cualquiera") == ()


def test_corta_los_valores_demasiado_largos() -> None:
    long_value = "x " * MAX_VALUE_CHARS
    html = (
        '<table class="infobox"><tbody><tr><th class="infobox-label">Battery</th>'
        f'<td class="infobox-data">{long_value}</td></tr></tbody></table>'
    )
    (section,) = sections_from_infobox(html, "Teléfono 1")
    assert len(section.items[0].value) == MAX_VALUE_CHARS
    assert section.items[0].value.endswith("…")


def test_solo_lee_el_primer_cuadro() -> None:
    html = (
        '<table class="infobox"><tr><th class="infobox-label">Battery</th>'
        '<td class="infobox-data">4000 mAh</td></tr></table>'
        '<table class="infobox"><tr><th class="infobox-label">GPU</th>'
        '<td class="infobox-data">Otro</td></tr></table>'
    )
    (section,) = sections_from_infobox(html, "Teléfono 1")
    assert section.title == "Batería"


def _iphone_values() -> dict[str, str]:
    html = _parsed_html("wikipedia_parse_iphone_17_pro.json")
    return {
        item.label: item.value
        for section in sections_from_infobox(html, "Apple iPhone 17 Pro")
        for item in section.items
    }


def test_lo_que_sigue_a_una_lista_va_en_su_propio_renglon() -> None:
    # En el cuadro del iPhone 17 Pro, «NVMe» va después de la lista de
    # capacidades; antes salía pegado: «2 TB (Pro Max only)NVMe».
    assert _iphone_values()["Almacenamiento"] == "256 GB\n512 GB\n1 TB\n2 TB (Pro Max only)\nNVMe"


def test_cada_elemento_de_una_lista_es_un_renglon() -> None:
    values = _iphone_values()
    assert values["Colores"] == "Cosmic Orange\nDeep Blue\nSilver"
    assert values["SIM"].startswith("Dual eSIM (US, Guam")
    assert "\nDual nano-SIM (mainland China)\n" in values["SIM"]


def test_los_espacios_raros_y_saltos_del_html_quedan_como_un_espacio() -> None:
    # Wikipedia pinta la muestra de color con un espacio «eme» y parte el
    # texto con saltos de línea del propio HTML; ninguno es un renglón.
    html = (
        '<table class="infobox"><tr><th class="infobox-label">Colors</th>'
        '<td class="infobox-data"><ul><li><span>\N{EM SPACE}</span> Cosmic\n Orange</li>'
        "<li>Deep\N{NO-BREAK SPACE}Blue</li></ul></td></tr></table>"
    )
    (section,) = sections_from_infobox(html, "Teléfono 1")
    assert section.items[0].value == "Cosmic Orange\nDeep Blue"


@pytest.mark.parametrize(
    ("header", "model", "expected"),
    [
        ("S25, S25+ and S25 Ultra", "Samsung Galaxy S25 Ultra", True),
        ("S25 and S25+", "Samsung Galaxy S25 Ultra", False),
        ("S25 and S25+", "Samsung Galaxy S25", True),
        ("S25+/S25 Edge/S25 Ultra", "Samsung Galaxy S25 Ultra", True),
        ("All except S25 FE", "Samsung Galaxy S25 Ultra", True),
        ("All except S25 FE", "Samsung Galaxy S25 FE", False),
        ("All", "Samsung Galaxy S25 FE", True),
        ("Original", "Samsung Galaxy S25 Ultra", None),
        ("Current", "Samsung Galaxy S25 Ultra", None),
    ],
)
def test_reconoce_de_que_modelo_habla_un_encabezado(
    header: str, model: str, expected: bool | None
) -> None:
    assert header_applies(header, model) is expected
