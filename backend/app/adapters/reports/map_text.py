"""Las letras de los mapas del PDF: Orbitron, como el resto del reporte (ADR-0005).

Desde el 03/12/2026 todo el texto del PDF va en Orbitron (``case-report.css``)
y, a partir de este módulo, también las etiquetas de los mapas que se arman
en SVG (``track_map.py`` y ``street_svg.py``): nombres de calles y colonias,
escala, crédito, leyenda del calor (Orbitron 400) y las marcas «A1», los
lugares del calor y la «N» del norte (Orbitron 700). Benji: «ponle también
Orbitron a las etiquetas de los mapas».

Orbitron es ~30 % más ancha que Roboto (medido con sus archivos: «Avenida
Juárez» ocupa 8.93 letras de ancho contra 6.83), así que el ancho de un
texto ya no se adivina con un promedio por letra: ``text_width`` lo suma con
el avance real de cada letra, leído de los mismos WOFF2 que incrusta el PDF
(``fonts/``) con fontTools, la librería con la que WeasyPrint ya lee y
recorta esas fuentes (no es una dependencia nueva). Las letras que Orbitron
no trae (·, «, », ©) salen en el PDF con Noto Sans, y aquí se miden con
Noto Sans también. No se descuenta el *kerning*: el ancho calculado queda
igual o un poco más largo que el impreso, del lado seguro.

No hace: no acomoda los nombres (``street_svg.py``) ni dibuja nada.
"""

from enum import IntEnum
from functools import cache
from pathlib import Path

from fontTools.ttLib import TTFont

FONTS_DIR = Path(__file__).parent / "fonts"
# La familia de los ``<svg>`` de los mapas: la misma ``@font-face`` del PDF
# (``case-report.css``) y Noto Sans para las letras que Orbitron no trae.
MAP_FONT_FAMILY = "Orbitron Reporte, Noto Sans Reporte, sans-serif"


class Weight(IntEnum):
    """Los dos gruesos de Orbitron que incrusta el PDF."""

    # Nombres de calles y colonias, escala, crédito y leyenda.
    REGULAR = 400
    # Marcas «A1», lugares del mapa de calor y la «N» del norte.
    BOLD = 700


# Los archivos de cada grueso: Orbitron y su respaldo (Noto Sans), en ese orden.
_FONT_FILES: dict[Weight, tuple[str, str]] = {
    Weight.REGULAR: ("orbitron-400.woff2", "NotoSans-Regular.ttf"),
    Weight.BOLD: ("orbitron-700.woff2", "NotoSans-Bold.ttf"),
}


class _Advances:
    """El avance de cada letra de una fuente, en fracciones de su tamaño."""

    def __init__(self, path: Path) -> None:
        font = TTFont(path, lazy=True)
        try:
            units = float(font["head"].unitsPerEm)
            metrics = font["hmtx"]
            self._em: dict[int, float] = {
                code: metrics[glyph][0] / units for code, glyph in font.getBestCmap().items()
            }
            # Lo que mide una letra que ninguna fuente trae: el hueco de la «?»
            # o, si ni eso, la de «.notdef», que es lo que pinta Pango.
            fallback = self._em.get(ord("?"))
            self.missing = fallback if fallback is not None else metrics[".notdef"][0] / units
        finally:
            font.close()

    def get(self, char: str) -> float | None:
        return self._em.get(ord(char))


@cache
def _advances(weight: Weight) -> tuple[_Advances, _Advances]:
    main, backup = _FONT_FILES[weight]
    return _Advances(FONTS_DIR / main), _Advances(FONTS_DIR / backup)


def text_width(
    text: str, size: float, weight: Weight = Weight.REGULAR, letter_spacing: float = 0.0
) -> float:
    """Lo que mide un texto de los mapas a lo ancho, en unidades del lienzo.

    Args:
        text: El texto tal como se escribe (ya en mayúsculas si lo va).
        size: El tamaño de la letra (``font-size`` del SVG).
        weight: El grueso de Orbitron.
        letter_spacing: El espacio extra entre letras (``letter-spacing``).

    Returns:
        La suma del avance de cada letra (con Noto Sans las que Orbitron no
        trae) más el espaciado entre ellas.

    Example:
        >>> round(text_width("A1", 10, Weight.BOLD), 1)
        12.3
    """
    orbitron, noto = _advances(weight)
    em = 0.0
    for char in text:
        found = orbitron.get(char)
        if found is None:
            found = noto.get(char)
        em += found if found is not None else noto.missing
    return em * size + letter_spacing * max(len(text) - 1, 0)
