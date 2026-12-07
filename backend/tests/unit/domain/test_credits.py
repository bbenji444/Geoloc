"""Las reglas de los créditos de consulta (``app/domain/credits.py``, ADR-0010)."""

import pytest

from app.domain.access import AuthUser, Role
from app.domain.credits import (
    CREDIT_NOTE_MAX_CHARS,
    MAX_CREDIT_BALANCE,
    MAX_CREDIT_REQUEST,
    InsufficientCreditsError,
    InvalidCreditBalanceError,
    InvalidCreditRequestError,
    check_balance,
    check_enough,
    check_request,
    is_unlimited,
)


def test_solo_los_superusuarios_son_ilimitados() -> None:
    assert is_unlimited(AuthUser(1, "benji", "Benji", Role.SUPERUSER))
    assert not is_unlimited(AuthUser(3, "prueba", "Prueba", Role.USER))


def test_una_solicitud_limpia_su_nota() -> None:
    assert check_request(50, "  Caso 1  ") == "Caso 1"
    assert check_request(MAX_CREDIT_REQUEST, "x" * 500) == "x" * CREDIT_NOTE_MAX_CHARS


@pytest.mark.parametrize("amount", [0, -5, MAX_CREDIT_REQUEST + 1])
def test_una_solicitud_fuera_de_rango_no_sirve(amount: int) -> None:
    with pytest.raises(InvalidCreditRequestError) as error:
        check_request(amount, "")
    assert error.value.code == "invalid_credit_request"
    assert "100,000" in error.value.message


def test_un_saldo_va_de_0_al_tope() -> None:
    assert check_balance(0) == 0
    assert check_balance(MAX_CREDIT_BALANCE) == MAX_CREDIT_BALANCE
    for bad in (-1, MAX_CREDIT_BALANCE + 1):
        with pytest.raises(InvalidCreditBalanceError):
            check_balance(bad)


def test_alcanza_si_hay_uno_por_consulta() -> None:
    check_enough(1, 1)
    check_enough(10, 10)


def test_sin_creditos_lo_dice_y_responde_409() -> None:
    with pytest.raises(InsufficientCreditsError) as error:
        check_enough(0, 1)
    assert error.value.code == "insufficient_credits"
    assert "sin créditos" in error.value.message


def test_si_no_alcanzan_dice_cuantos_quedan() -> None:
    with pytest.raises(InsufficientCreditsError) as error:
        check_enough(3, 4)
    assert "te quedan 3" in error.value.message
