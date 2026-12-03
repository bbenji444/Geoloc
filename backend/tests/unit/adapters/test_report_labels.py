"""``labels``: las cifras del reporte se escriben igual que en la pantalla.

La velocidad sigue a ``formatSpeed`` de ``frontend/src/ui/trajectory.ts``: un
decimal debajo de 100 km/h y entero de ahí para arriba.
"""

import math

import pytest

from app.adapters.reports.labels import speed_text


@pytest.mark.parametrize(
    ("kmh", "text"),
    [
        # 33.2 km en 2 d 3 h: el PDF decía «0 km/h en promedio».
        (0.66, "0.7 km/h"),
        (4.0, "4.0 km/h"),
        (38.44, "38.4 km/h"),
        (99.94, "99.9 km/h"),
        (120.4, "120 km/h"),
        (1234.0, "1,234 km/h"),
    ],
)
def test_speed_text_lleva_un_decimal_debajo_de_100_como_la_pantalla(kmh: float, text: str) -> None:
    assert speed_text(kmh) == text


@pytest.mark.parametrize("kmh", [None, math.nan, math.inf])
def test_speed_text_sin_velocidad_dice_raya(kmh: float | None) -> None:
    assert speed_text(kmh) == "—"
