"""Reglas de las búsquedas automáticas (F6, ADR-0002)."""

from datetime import date, datetime, timedelta

import pytest

from app.application.clock import MEXICO_CITY
from app.domain.access import Role
from app.domain.automatic_lookups import (
    DUE_GRACE,
    AutomaticLookupDraft,
    RunStatus,
    ScheduledLookup,
    check_daily_limit,
    clean_phone,
    daily_runs,
    masked_phone,
    remaining_runs,
    run_key,
)
from app.domain.errors import ScheduleValidationError
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.schedule import RunSchedule

TODAY = date(2026, 12, 1)  # martes
SEVEN_FIFTEEN_ELEVEN = (420, 900, 1380)


def cdmx(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=MEXICO_CITY)


def draft(
    times: tuple[int, ...] = SEVEN_FIFTEEN_ELEVEN,
    days: tuple[int, ...] = (),
    ends_on: date = date(2026, 12, 7),
    *,
    is_active: bool = True,
    query: str = "5550000001",
    note: str = "",
) -> AutomaticLookupDraft:
    return AutomaticLookupDraft.validated(
        query=query,
        source=LookupSource.A,
        note=note,
        times=times,
        days=days,
        ends_on=ends_on,
        notify_email=True,
        is_active=is_active,
        today=TODAY,
    )


def problem_field(error: pytest.ExceptionInfo[ScheduleValidationError]) -> object:
    problems = error.value.details["problemas"]
    assert isinstance(problems, list)
    return problems[0]["campo"]


def test_limpia_el_numero_como_el_buscador() -> None:
    assert clean_phone("+52 55 5000-0001") == "5550000001"
    assert clean_phone("(55) 5000 0001") == "5550000001"
    assert masked_phone("5550005088") == "55 •••• 5088"


@pytest.mark.parametrize("raw", ["", "55 5000", "1234567890123", "abc"])
def test_sin_diez_digitos_no_se_guarda(raw: str) -> None:
    with pytest.raises(ScheduleValidationError) as error:
        draft(query=raw)
    assert problem_field(error) == "query"


def test_una_busqueda_valida_queda_ordenada_y_con_la_nota_limpia() -> None:
    result = draft(times=(1380, 420, 900), note="  Caso 123 ")

    assert result.schedule.times == SEVEN_FIFTEEN_ELEVEN
    assert result.note == "Caso 123"
    assert result.query == "5550000001"


def test_la_nota_tiene_tope() -> None:
    with pytest.raises(ScheduleValidationError) as error:
        draft(note="x" * 81)
    assert problem_field(error) == "note"


def test_las_reglas_del_horario_son_las_del_monitor() -> None:
    with pytest.raises(ScheduleValidationError) as error:
        draft(times=(420, 450))
    assert "60 minutos" in str(error.value)


def test_la_fecha_de_fin_es_a_lo_mas_en_30_dias() -> None:
    assert draft(ends_on=TODAY + timedelta(days=30)).ends_on == date(2026, 12, 31)

    with pytest.raises(ScheduleValidationError) as error:
        draft(ends_on=TODAY + timedelta(days=31))
    assert problem_field(error) == "endsOn"
    assert "31/12/2026" in str(error.value)


def test_prendida_no_puede_terminar_en_el_pasado_pero_pausada_si() -> None:
    with pytest.raises(ScheduleValidationError) as error:
        draft(ends_on=TODAY - timedelta(days=1))
    assert problem_field(error) == "endsOn"

    paused = draft(ends_on=TODAY - timedelta(days=1), is_active=False)
    assert paused.is_active is False


def test_el_tope_cuenta_el_dia_de_la_semana_con_mas_corridas() -> None:
    every_day = draft()  # 3 al día
    mondays = draft(times=(600,), days=(1,))  # 1 los lunes
    paused = draft(is_active=False)
    ended = AutomaticLookupDraft(
        "5550000001",
        LookupSource.A,
        "",
        RunSchedule((600,)),
        TODAY - timedelta(days=1),
        True,
        True,
    )

    assert daily_runs([every_day, mondays, paused, ended], TODAY) == 4


def test_un_usuario_no_pasa_de_12_al_dia_y_el_superusuario_de_48() -> None:
    eight = draft(times=tuple(range(0, 8 * 60, 60)))  # 8 al día
    four = draft(times=(600, 720, 840, 960))

    check_daily_limit(four, [eight], Role.USER, TODAY)  # 12: justo el tope
    with pytest.raises(ScheduleValidationError) as error:
        check_daily_limit(draft(), [eight, four], Role.USER, TODAY)
    assert "12" in str(error.value)
    assert "serían 15" in str(error.value)

    check_daily_limit(draft(), [eight, four], Role.SUPERUSER, TODAY)


def test_pausar_nunca_choca_con_el_tope() -> None:
    eight = draft(times=tuple(range(0, 8 * 60, 60)))

    check_daily_limit(draft(is_active=False), [eight, eight], Role.USER, TODAY)


def test_cuantas_corridas_faltan_hasta_la_fecha_de_fin() -> None:
    schedule = RunSchedule(SEVEN_FIFTEEN_ELEVEN)

    # Hoy quedan las de 15:00 y 23:00; del 2 al 7, tres diarias.
    assert remaining_runs(schedule, date(2026, 12, 7), cdmx(1, 8)) == 20
    assert remaining_runs(schedule, date(2026, 12, 1), cdmx(1, 23, 30)) == 0
    # Solo los lunes (el 7 de diciembre de 2026 es lunes).
    assert remaining_runs(RunSchedule((600,), (1,)), date(2026, 12, 7), cdmx(1, 8)) == 1


SIX_AM = cdmx(1, 6)


def scheduled(
    active_since: datetime = SIX_AM, ends_on: date = date(2026, 12, 7)
) -> ScheduledLookup:
    return ScheduledLookup(
        lookup_id=7,
        user_id=1,
        query="5550000001",
        source=LookupSource.A,
        note="",
        schedule=RunSchedule(SEVEN_FIFTEEN_ELEVEN),
        ends_on=ends_on,
        notify_email=True,
        active_since=active_since,
    )


def test_toca_correr_dentro_del_margen_de_10_minutos() -> None:
    item = scheduled()

    assert item.due_slot(cdmx(1, 15, 0)) == cdmx(1, 15)
    assert item.due_slot(cdmx(1, 15, 9)) == cdmx(1, 15)
    assert item.due_slot(cdmx(1, 15, 10)) is None
    assert item.due_slot(cdmx(1, 14, 59)) is None
    assert timedelta(minutes=10) == DUE_GRACE


def test_pasado_el_margen_la_corrida_queda_omitida() -> None:
    item = scheduled()

    assert item.missed_slot(cdmx(1, 15, 5)) is None
    assert item.missed_slot(cdmx(1, 16, 0)) == cdmx(1, 15)


def test_no_corre_horas_de_antes_de_crearla_ni_despues_de_su_fin() -> None:
    created_late = scheduled(active_since=cdmx(1, 15, 3))
    assert created_late.due_slot(cdmx(1, 15, 4)) is None
    assert created_late.missed_slot(cdmx(1, 16)) is None
    assert created_late.due_slot(cdmx(1, 23, 1)) == cdmx(1, 23)

    ended = scheduled(ends_on=date(2026, 12, 1))
    assert ended.due_slot(cdmx(2, 7, 1)) is None


def test_la_llave_de_la_corrida_es_la_busqueda_y_su_hora() -> None:
    assert run_key(7, cdmx(1, 15)) == "7|2026-12-01T15:00"


def test_el_estado_de_la_corrida_sale_de_la_consulta() -> None:
    assert RunStatus.of(LookupStatus.FOUND) is RunStatus.FOUND
    assert RunStatus.of(LookupStatus.CANCELLED) is RunStatus.CANCELLED
