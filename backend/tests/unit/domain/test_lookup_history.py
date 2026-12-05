"""El buscador del historial: solo cuentan los dígitos, y como máximo diez."""

import pytest

from app.domain.errors import InvalidRequestError
from app.domain.lookup import LookupStatus
from app.domain.lookup_history import MAX_DIGITS, HistoryOutcome, HistoryQuery, digits_filter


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


def test_exitosa_es_solo_la_que_trajo_un_punto() -> None:
    assert HistoryQuery(outcome=HistoryOutcome.SUCCESS).statuses == {LookupStatus.FOUND}
    assert HistoryQuery(located=True).statuses == {LookupStatus.FOUND}


def test_sin_exito_son_todas_las_demas() -> None:
    failure = HistoryQuery(outcome=HistoryOutcome.FAILURE).statuses

    assert LookupStatus.FOUND not in failure
    assert failure | {LookupStatus.FOUND} == set(LookupStatus)


def test_sin_filtro_de_resultado_entran_todas() -> None:
    assert HistoryQuery().statuses == set(LookupStatus)


def test_con_ubicacion_y_sin_exito_a_la_vez_es_un_error_claro() -> None:
    with pytest.raises(InvalidRequestError, match="no pueden ir juntos"):
        HistoryQuery(located=True, outcome=HistoryOutcome.FAILURE)
