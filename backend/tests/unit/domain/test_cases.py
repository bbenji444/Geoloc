"""Reglas de las carpetas de casos y del resumen de un trayecto (F7)."""

from datetime import UTC, datetime, timedelta

import pytest

from app.domain.cases import (
    MAX_LABEL_CHARS,
    MAX_LINK_LOOKUPS,
    MAX_NAME_CHARS,
    MAX_NOTES_CHARS,
    CaseDraft,
    CaseStatus,
    TrackPoint,
    case_label,
    case_phone,
    distance_m,
    follow_times,
    history_prefix,
    link_ids,
    summarize,
)
from app.domain.errors import CaseValidationError
from app.domain.lookup import LookupSource, LookupStatus

T0 = datetime(2026, 12, 1, 16, 0, tzinfo=UTC)
# Puntos ficticios alrededor del Zócalo (no son datos de nadie).
ZOCALO = (19.4326, -99.1332)
BELLAS_ARTES = (19.4352, -99.1412)


def _point(minutes: int, coords: tuple[float, float] | None, *, in_case: bool = True) -> TrackPoint:
    lat, lng = coords if coords else (None, None)
    return TrackPoint(
        lookup_id=minutes + 1,
        at=T0 + timedelta(minutes=minutes),
        source=LookupSource.A,
        status=LookupStatus.FOUND if coords else LookupStatus.FOUND_WITHOUT_COORDINATES,
        lat=lat,
        lng=lng,
        radius_m=800.0,
        cell_id="1001",
        in_case=in_case,
        automatic=False,
    )


def _campo(error: pytest.ExceptionInfo[CaseValidationError]) -> str:
    problems = error.value.details["problemas"]
    assert isinstance(problems, list)
    return str(problems[0]["campo"])


def test_el_nombre_se_limpia_y_la_carpeta_queda_como_se_pidio() -> None:
    draft = CaseDraft.validated("  Robo   en  Centro ", "  notas  ", CaseStatus.CLOSED)

    assert draft == CaseDraft("Robo en Centro", "notas", CaseStatus.CLOSED)


def test_sin_nombre_o_demasiado_largo_dice_el_campo() -> None:
    with pytest.raises(CaseValidationError) as empty:
        CaseDraft.validated("   ", "", CaseStatus.OPEN)
    with pytest.raises(CaseValidationError) as long_name:
        CaseDraft.validated("x" * (MAX_NAME_CHARS + 1), "", CaseStatus.OPEN)
    with pytest.raises(CaseValidationError) as long_notes:
        CaseDraft.validated("Caso", "x" * (MAX_NOTES_CHARS + 1), CaseStatus.OPEN)

    assert _campo(empty) == "name"
    assert _campo(long_name) == "name"
    assert _campo(long_notes) == "notes"


def test_el_numero_se_limpia_como_en_el_buscador() -> None:
    assert case_phone("+52 55 5000-0001") == "5550000001"
    with pytest.raises(CaseValidationError) as error:
        case_phone("555")
    assert _campo(error) == "query"
    assert error.value.code == "invalid_case"


def test_la_etiqueta_tiene_tope() -> None:
    assert case_label("  Sospechoso   1 ") == "Sospechoso 1"
    with pytest.raises(CaseValidationError):
        case_label("x" * (MAX_LABEL_CHARS + 1))


def test_la_distancia_entre_el_zocalo_y_bellas_artes() -> None:
    meters = distance_m(*ZOCALO, *BELLAS_ARTES)

    # ~0.9 km en línea recta (medido en un mapa).
    assert 850 < meters < 950
    assert distance_m(*ZOCALO, *ZOCALO) == 0


def test_el_resumen_salta_los_puntos_sin_coordenadas() -> None:
    points = [_point(0, ZOCALO), _point(5, None), _point(10, BELLAS_ARTES), _point(20, ZOCALO)]

    summary = summarize(points)

    assert summary.points == 4
    assert summary.located == 3
    expected = 2 * distance_m(*ZOCALO, *BELLAS_ARTES)
    assert summary.distance_m == pytest.approx(expected)
    assert summary.started_at == T0
    assert summary.ended_at == T0 + timedelta(minutes=20)
    # ~1.8 km en 20 minutos: unos 5.4 km/h.
    assert summary.average_kmh == pytest.approx(expected / 1000 * 3)


def test_un_trayecto_vacio_o_de_un_instante_no_tiene_velocidad() -> None:
    assert summarize([]).average_kmh is None
    assert summarize([]).started_at is None
    assert summarize([_point(0, ZOCALO), _point(0, BELLAS_ARTES)]).average_kmh is None


def test_seguimiento_cada_x_minutos_da_horas_fijas() -> None:
    assert follow_times(540, 60, 3) == (540, 600, 660)
    # Pasa de la medianoche y da la vuelta al día, ordenado.
    assert follow_times(1380, 120, 3) == (60, 180, 1380)
    # Cada 3 horas, 8 veces: el día completo.
    assert follow_times(0, 180, 8) == (0, 180, 360, 540, 720, 900, 1080, 1260)


def test_seguimiento_con_reglas_del_horario() -> None:
    with pytest.raises(CaseValidationError) as too_often:
        follow_times(540, 30, 3)
    with pytest.raises(CaseValidationError) as too_many:
        follow_times(540, 60, 9)
    with pytest.raises(CaseValidationError) as bad_start:
        follow_times(1440, 60, 2)
    # Cada 4 horas, 8 veces: darían la vuelta al día y se repetirían.
    with pytest.raises(CaseValidationError) as wraps:
        follow_times(0, 240, 8)

    assert _campo(too_often) == "everyMinutes"
    assert _campo(too_many) == "count"
    assert _campo(bad_start) == "start"
    assert _campo(wraps) == "count"
    assert "caben 6" in wraps.value.message


def test_el_principio_de_un_numero_para_buscar_en_el_historial() -> None:
    assert history_prefix("55") == "55"
    assert history_prefix(" +52 (55) 50-00 ") == "555000"
    assert history_prefix("5550000001") == "5550000001"
    with pytest.raises(CaseValidationError) as short:
        history_prefix("+52 5")
    with pytest.raises(CaseValidationError) as long:
        history_prefix("55500000011")

    assert _campo(short) == "prefix"
    assert _campo(long) == "prefix"


def test_el_numero_completo_con_52_sin_mas_se_busca_como_al_agregarlo() -> None:
    # «Agregar número» acepta «52 55 5000 0001» (``case_phone``); el
    # desplegable del historial no debe rechazar lo mismo con un 422.
    pasted = "52 55 5000 0001"

    assert case_phone(pasted) == "5550000001"
    assert history_prefix(pasted) == "5550000001"


def test_las_consultas_a_ligar_sin_repetir_y_con_tope() -> None:
    assert link_ids([9, 4, 9, 1]) == (9, 4, 1)
    assert link_ids(range(1, MAX_LINK_LOOKUPS + 1))[-1] == MAX_LINK_LOOKUPS
    with pytest.raises(CaseValidationError) as too_many:
        link_ids(range(MAX_LINK_LOOKUPS + 1))

    assert _campo(too_many) == "lookupIds"
