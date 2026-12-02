"""El correo de una corrida automática: sin ubicación (ADR-0002)."""

from datetime import datetime

from app.application.clock import MEXICO_CITY
from app.domain.automatic_lookups import RunStatus
from app.domain.automatic_notices import (
    MAX_ATTEMPTS,
    next_attempt_at,
    notice_content,
    status_word,
)

SLOT = datetime(2026, 12, 1, 15, 0, tzinfo=MEXICO_CITY)


def test_el_aviso_lleva_el_numero_tapado_el_resultado_y_la_hora() -> None:
    content = notice_content(
        query="5550005088", status=RunStatus.FOUND, slot=SLOT, note="Caso 123", link=None
    )

    assert content.subject == "Búsqueda automática: 55 •••• 5088 · Exitoso"
    assert "01/12/2026, 15:00" in content.html_body
    assert "Caso 123" in content.html_body
    assert "5550005088" not in content.subject + content.html_body


def test_un_error_dice_por_que_sin_datos_del_telefono() -> None:
    content = notice_content(
        query="5550005088", status=RunStatus.NOT_FOUND, slot=SLOT, note="", link=None
    )

    assert content.subject.endswith("· Error")
    assert "fuera de alcance" in content.html_body
    assert "Nota" not in content.html_body


def test_la_nota_y_el_enlace_no_pueden_meter_html() -> None:
    content = notice_content(
        query="5550005088",
        status=RunStatus.FOUND,
        slot=SLOT,
        note="<script>x</script>",
        link='https://ejemplo.test/?a="b"',
    )

    assert "<script>" not in content.html_body
    assert "&lt;script&gt;" in content.html_body
    assert 'href="https://ejemplo.test/?a=&quot;b&quot;"' in content.html_body


def test_cada_estado_tiene_su_palabra() -> None:
    assert [status_word(status) for status in RunStatus] == [
        "En curso",
        "Exitoso",
        "Error",
        "Error",
        "Error",
        "Cancelada",
        "Error",
        "Omitida",
    ]


def test_los_reintentos_esperan_como_en_el_monitor_y_se_acaban() -> None:
    delays = []
    for attempt in range(1, MAX_ATTEMPTS):
        retry = next_attempt_at(attempt, SLOT)
        assert retry is not None
        delays.append((retry - SLOT).total_seconds() / 60)

    assert delays == [1, 5, 15, 30, 60, 120, 240]
    assert next_attempt_at(MAX_ATTEMPTS, SLOT) is None
    assert next_attempt_at(0, SLOT) is None
