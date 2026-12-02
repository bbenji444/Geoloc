"""El buscador del historial: solo cuentan los dígitos, y como máximo diez."""

import pytest

from app.domain.errors import InvalidRequestError
from app.domain.lookup_history import MAX_DIGITS, HistoryQuery, digits_filter


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (" 55 12-34 ", "551234"),
        ("5560000001", "5560000001"),
        # Ningún comodín de LIKE ni nada que no sea número llega a la base.
        ("55%_12", "5512"),
        ("", None),
        ("   ", None),
        ("abc", None),
        (None, None),
    ],
)
def test_solo_cuentan_los_digitos(raw: str | None, expected: str | None) -> None:
    assert digits_filter(raw) == expected


def test_diez_digitos_con_formato_si_se_aceptan() -> None:
    assert digits_filter("(55) 6000-0001") == "5560000001"


def test_mas_de_diez_digitos_es_un_error_claro() -> None:
    with pytest.raises(InvalidRequestError, match=f"{MAX_DIGITS} dígitos; escribiste 11"):
        digits_filter("55600000011")


def test_sin_buscador_no_hay_filtro() -> None:
    assert HistoryQuery().digits is None
