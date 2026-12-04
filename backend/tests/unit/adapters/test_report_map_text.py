"""``map_text``: el ancho de las letras de los mapas del PDF, en Orbitron.

Lee los mismos WOFF2 que incrusta el PDF; las cifras de referencia se
midieron con esos archivos el 03/12/2026 (``fontTools``).
"""

import pytest

from app.adapters.reports.map_text import MAP_FONT_FAMILY, Weight, text_width

# Lo que medía «Avenida Juárez» en Roboto 400 (6.83 letras) y en Orbitron
# 400 (8.93), en fracciones del tamaño de la letra.
ROBOTO_AVENIDA_EM = 6.83
ORBITRON_AVENIDA_EM = 8.93
# Los nombres ya no se miden con un promedio por letra: el de antes era
# 0.55 del tamaño (con Roboto).
OLD_CHAR_WIDTH_EM = 0.55
SIZE = 10.0


def test_la_familia_de_los_mapas_es_orbitron_con_noto_de_respaldo() -> None:
    assert MAP_FONT_FAMILY.split(",")[0] == "Orbitron Reporte"
    assert "Noto Sans Reporte" in MAP_FONT_FAMILY
    assert "Roboto" not in MAP_FONT_FAMILY


def test_el_ancho_es_el_de_orbitron_mas_ancho_que_roboto() -> None:
    width = text_width("Avenida Juárez", SIZE)

    assert width == pytest.approx(ORBITRON_AVENIDA_EM * SIZE, abs=0.1)
    assert width > ROBOTO_AVENIDA_EM * SIZE
    # Con el promedio de antes este nombre se quedaba corto.
    assert width > len("Avenida Juárez") * OLD_CHAR_WIDTH_EM * SIZE


def test_cada_letra_mide_lo_suyo() -> None:
    # Mismo número de letras, anchos distintos: no es un promedio.
    assert text_width("MMMM", SIZE) > 2 * text_width("iiii", SIZE)
    # Proporcional al tamaño.
    assert text_width("Xola", 2 * SIZE) == pytest.approx(2 * text_width("Xola", SIZE))
    assert text_width("", SIZE) == 0


def test_la_negrita_y_el_espaciado_cuentan() -> None:
    regular = text_width("COLONIA CENTRO", SIZE)
    spaced = text_width("COLONIA CENTRO", SIZE, letter_spacing=0.5)

    assert text_width("COLONIA CENTRO", SIZE, Weight.BOLD) >= regular
    # El espacio va entre letras: una vez menos que las letras.
    assert spaced == pytest.approx(regular + 0.5 * (len("COLONIA CENTRO") - 1))


def test_las_letras_que_orbitron_no_trae_se_miden_con_noto() -> None:
    # «·», «ő» y «©» salen en Noto Sans en el PDF: también ocupan lugar aquí.
    assert text_width("A3·A5", SIZE, Weight.BOLD) > text_width("A3A5", SIZE, Weight.BOLD)
    assert text_width("Kőrösi", SIZE) > text_width("Krösi", SIZE)
    assert text_width("©", SIZE) > 0
