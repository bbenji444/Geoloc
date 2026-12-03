"""Reglas del reporte: tramos, totales, expediente, nombre del archivo y TAC (ADR-0005)."""

from datetime import UTC, datetime

import pytest

from app.domain.cases import summarize
from app.domain.reports import (
    MAX_REPORT_DEVICES,
    Leg,
    ReportFormat,
    ReportKind,
    legs,
    report_code,
    report_filename,
    tacs,
    totals,
)
from tests.unit.fake_reports import DEMO_IMEI, DEMO_NUMBER, DEMO_TAC, OTHER_IMEI, OTHER_TAC, point

AT = datetime(2026, 12, 2, 21, 30, tzinfo=UTC)


def test_el_tramo_sale_de_la_parada_anterior_con_coordenadas() -> None:
    track = [point(1, 0, 19.0, -99.0), point(2, 30, None, None), point(3, 60, 19.01, -99.0)]

    result = legs(track)

    assert result[0] is None
    assert result[1] is None
    leg = result[2]
    assert leg is not None
    assert leg.distance_m == pytest.approx(1112, rel=0.01)
    assert leg.seconds == 3600
    assert leg.kmh == pytest.approx(1.112, rel=0.01)


def test_un_tramo_sin_tiempo_no_tiene_velocidad() -> None:
    assert Leg(500, 0).kmh is None


def test_los_totales_suman_cada_numero() -> None:
    first = summarize([point(1, 0, 19.0, -99.0), point(2, 60, 19.01, -99.0)])
    second = summarize([point(3, 30, 19.2, -99.1), point(4, 150, 19.2, -99.1)])

    result = totals([first, second])

    assert result.numbers == 2
    assert result.points == 4
    assert result.located == 4
    assert result.distance_m == pytest.approx(1112, rel=0.01)
    # De la primera (minuto 0) a la última (minuto 150).
    assert result.hours == pytest.approx(2.5)
    # 1.1 km en 3 h de trayecto sumado (1 h + 2 h).
    assert result.average_kmh == pytest.approx(1.112 / 3, rel=0.01)


def test_totales_vacios_no_inventan_horas_ni_velocidad() -> None:
    result = totals([])

    assert result.hours is None
    assert result.average_kmh is None


def test_el_expediente_va_en_hora_de_la_ciudad_de_mexico() -> None:
    assert report_code(ReportKind.CASE, 7, AT) == "LOC-C000007-20261202-1530"
    assert report_code(ReportKind.LOOKUP, 41, AT) == "LOC-Q000041-20261202-1530"


def test_el_nombre_del_archivo_nunca_lleva_el_numero() -> None:
    name = report_filename(ReportKind.CASE, 7, ReportFormat.PDF, AT)

    assert name == "reporte-caso-7-20261202-1530.pdf"
    assert DEMO_NUMBER not in name
    assert report_filename(ReportKind.LOOKUP, 41, ReportFormat.HTML, AT).endswith(".html")


def test_los_tac_salen_sin_repetir_y_sin_imei_malos() -> None:
    track = [
        point(1, 0, 19.0, -99.0, imei=DEMO_IMEI),
        point(2, 10, 19.0, -99.0, imei="no es imei"),
        point(3, 20, 19.0, -99.0, imei=None),
        point(4, 30, 19.0, -99.0, imei=OTHER_IMEI),
        point(5, 40, 19.0, -99.0, imei=DEMO_IMEI),
    ]

    assert tacs(track) == (DEMO_TAC, OTHER_TAC)


def test_los_tac_tienen_tope() -> None:
    track = [point(i, i, 19.0, -99.0, imei=f"{10000000 + i}123456") for i in range(20)]

    assert len(tacs(track)) == MAX_REPORT_DEVICES
