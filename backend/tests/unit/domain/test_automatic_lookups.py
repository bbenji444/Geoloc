"""Reglas de las búsquedas automáticas (F6, ADR-0002 y ADR-0006)."""

from dataclasses import replace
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
    check_runs_left,
    clean_phone,
    daily_runs,
    masked_phone,
    remaining_runs,
    run_key,
)
from app.domain.automatic_plan import IntervalRequest, IntervalRule, ScheduleMode
from app.domain.errors import ScheduleValidationError
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.schedule import RunSchedule

TODAY = date(2026, 12, 1)  # martes
SEVEN_FIFTEEN_ELEVEN = (420, 900, 1380)
# El tope se cuenta desde un momento (no un día): así no suma una que ya no correrá.
START = datetime(2026, 12, 1, 0, 0, tzinfo=MEXICO_CITY)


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

    assert daily_runs([every_day, mondays, paused, ended], START) == 4


def test_un_usuario_no_pasa_de_12_al_dia_y_el_superusuario_de_48() -> None:
    eight = draft(times=tuple(range(0, 8 * 60, 60)))  # 8 al día
    four = draft(times=(600, 720, 840, 960))

    check_daily_limit(four, [eight], Role.USER, START)  # 12: justo el tope
    with pytest.raises(ScheduleValidationError) as error:
        check_daily_limit(draft(), [eight, four], Role.USER, START)
    assert "12" in str(error.value)
    assert "serían 15" in str(error.value)

    check_daily_limit(draft(), [eight, four], Role.SUPERUSER, START)


def test_pausar_nunca_choca_con_el_tope() -> None:
    eight = draft(times=tuple(range(0, 8 * 60, 60)))

    check_daily_limit(draft(is_active=False), [eight, eight], Role.USER, START)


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


# --- Cada X minutos y rango de fechas (ADR-0006) -------------------------------

THURSDAY = 4
SIX_THURSDAYS = IntervalRequest(840, 30, count=6)  # 14:00 a 16:30
NINE_TO_ONE = IntervalRequest(540, 20, until=780)  # 09:00 a 13:00, 13 consultas


def interval_draft(
    interval: IntervalRequest | None = SIX_THURSDAYS,
    days: tuple[int, ...] = (THURSDAY,),
    ends_on: date = date(2026, 12, 31),
    starts_on: date | None = None,
) -> AutomaticLookupDraft:
    return AutomaticLookupDraft.validated(
        query="5550000001",
        source=LookupSource.A,
        note="",
        times=(),
        days=days,
        ends_on=ends_on,
        notify_email=False,
        is_active=True,
        today=TODAY,
        mode=ScheduleMode.INTERVAL,
        interval=interval,
        starts_on=starts_on,
    )


def test_cada_30_minutos_guarda_la_regla_y_las_horas_del_dia() -> None:
    result = interval_draft()

    assert result.mode is ScheduleMode.INTERVAL
    assert result.interval == IntervalRule(840, 30, 6)
    assert result.schedule.times == (840, 870, 900, 930, 960, 990)
    assert result.schedule.days == (THURSDAY,)
    assert result.runs_per_day() == 6
    assert result.limit_field() == "intervalCount"


def test_cada_x_minutos_no_pide_60_minutos_entre_horas_ni_tope_de_8() -> None:
    every_twenty = interval_draft(NINE_TO_ONE, days=())

    assert every_twenty.runs_per_day() == 13


def test_cada_x_minutos_sin_regla_dice_que_falta() -> None:
    with pytest.raises(ScheduleValidationError) as error:
        interval_draft(None)
    assert problem_field(error) == "intervalStart"


def test_con_horas_fijas_la_regla_de_intervalo_no_cuenta() -> None:
    fixed = draft()

    assert fixed.mode is ScheduleMode.TIMES
    assert fixed.interval is None
    assert fixed.limit_field() == "times"


def test_el_rango_de_fechas_va_en_orden() -> None:
    with pytest.raises(ScheduleValidationError) as error:
        interval_draft(starts_on=date(2026, 12, 9), ends_on=date(2026, 12, 8))
    assert problem_field(error) == "startsOn"
    assert "09/12/2026" in str(error.value)
    assert "08/12/2026" in str(error.value)

    same_day = interval_draft(days=(), starts_on=date(2026, 12, 4), ends_on=date(2026, 12, 4))
    assert same_day.starts_on == date(2026, 12, 4)


def test_un_rango_sin_los_dias_elegidos_se_explica() -> None:
    # Del viernes 4 al domingo 6 no hay jueves.
    with pytest.raises(ScheduleValidationError) as error:
        interval_draft(starts_on=date(2026, 12, 4), ends_on=date(2026, 12, 6))
    assert problem_field(error) == "days"
    assert "04/12/2026" in str(error.value)


def test_la_fecha_de_inicio_puede_haber_pasado() -> None:
    # Se edita una que ya empezó: su «desde» quedó atrás.
    started = interval_draft(days=(), starts_on=TODAY - timedelta(days=3))

    assert started.starts_on == date(2026, 11, 28)


def test_el_tope_cuenta_la_fecha_con_mas_corridas() -> None:
    # 13 del 4 al 8 y 13 del 10 al 12: no coinciden, no se suman.
    first = interval_draft(NINE_TO_ONE, (), date(2026, 12, 8), date(2026, 12, 4))
    second = interval_draft(NINE_TO_ONE, (), date(2026, 12, 12), date(2026, 12, 10))
    overlapping = interval_draft(
        IntervalRequest(600, 60, count=2), (), date(2026, 12, 8), date(2026, 12, 8)
    )

    assert daily_runs([first, second], START) == 13
    assert daily_runs([first, second, overlapping], START) == 15
    with pytest.raises(ScheduleValidationError) as error:
        check_daily_limit(first, [], Role.USER, START)
    assert problem_field(error) == "intervalCount"
    assert "serían 13" in str(error.value)
    check_daily_limit(first, [second], Role.SUPERUSER, START)


def test_una_serie_que_cruza_la_medianoche_suma_en_cada_fecha() -> None:
    late = interval_draft(IntervalRequest(23 * 60, 30, count=4), days=(THURSDAY,))
    early_friday = interval_draft(IntervalRequest(60, 60, count=10), days=(5,))

    # Jueves: 23:00 y 23:30. Viernes: 00:00 y 00:30, más las 10 del viernes.
    assert daily_runs([late], START) == 2
    assert daily_runs([late, early_friday], START) == 12


def test_prendida_tiene_que_quedarle_alguna_corrida() -> None:
    today_only = interval_draft(SIX_THURSDAYS, (), date(2026, 12, 1), date(2026, 12, 1))

    check_runs_left(today_only, cdmx(1, 16, 29))
    with pytest.raises(ScheduleValidationError) as error:
        check_runs_left(today_only, cdmx(1, 16, 30))
    assert problem_field(error) == "endsOn"

    paused = replace(today_only, is_active=False)
    check_runs_left(paused, cdmx(1, 22))


def test_una_sin_corridas_por_hacer_no_suma_al_tope() -> None:
    # Hoy es su último día y sus 6 (14:00 a 16:30) ya pasaron: no correrá más.
    done = interval_draft(SIX_THURSDAYS, (), date(2026, 12, 1), date(2026, 12, 1))
    every_day = draft()  # 3 al día

    assert daily_runs([done], cdmx(1, 16, 29)) == 6
    assert daily_runs([done], cdmx(1, 16, 30)) == 0
    assert daily_runs([done, every_day], cdmx(1, 22)) == 3
    # Tampoco cuenta para el tope de otra que se guarda.
    twelve = interval_draft(IntervalRequest(0, 60, count=12), days=())
    check_daily_limit(twelve, [done], Role.USER, cdmx(1, 22))
    with pytest.raises(ScheduleValidationError, match="serían 18"):
        check_daily_limit(twelve, [done], Role.USER, cdmx(1, 16, 29))


def test_misma_regla_no_cuenta_la_fecha_de_fin() -> None:
    base = interval_draft()

    assert base.same_rule(replace(base, ends_on=date(2026, 12, 20), note="otra"))
    assert not base.same_rule(replace(base, starts_on=date(2026, 12, 3)))
    assert not base.same_rule(replace(base, interval=IntervalRule(840, 30, 5)))


def interval_scheduled(
    interval: IntervalRule,
    days: tuple[int, ...] = (THURSDAY,),
    starts_on: date | None = None,
) -> ScheduledLookup:
    return ScheduledLookup(
        lookup_id=8,
        user_id=1,
        query="5550000001",
        source=LookupSource.A,
        note="",
        schedule=RunSchedule(interval.times_of_day(), days),
        ends_on=date(2026, 12, 31),
        notify_email=False,
        active_since=SIX_AM,
        interval=interval,
        starts_on=starts_on,
    )


def test_el_reloj_corre_cada_30_minutos_los_jueves() -> None:
    item = interval_scheduled(IntervalRule(840, 30, 6))

    assert item.due_slot(cdmx(3, 14, 0)) == cdmx(3, 14)
    assert item.due_slot(cdmx(3, 14, 31)) == cdmx(3, 14, 30)
    assert item.due_slot(cdmx(3, 16, 41)) is None
    assert item.missed_slot(cdmx(3, 16, 41)) == cdmx(3, 16, 30)
    # El miércoles no le toca nada.
    assert item.due_slot(cdmx(2, 14, 1)) is None


def test_el_reloj_corre_la_madrugada_de_una_serie_del_jueves() -> None:
    item = interval_scheduled(IntervalRule(23 * 60 + 30, 30, 3))

    assert item.due_slot(cdmx(4, 0, 1)) == cdmx(4, 0)
    # La madrugada del jueves no es de ninguna serie de jueves.
    assert item.due_slot(cdmx(3, 0, 1)) is None


def test_el_reloj_no_corre_antes_del_desde() -> None:
    every_day = interval_scheduled(IntervalRule(540, 20, 13), days=(), starts_on=date(2026, 12, 4))

    assert every_day.due_slot(cdmx(3, 9, 1)) is None
    assert every_day.missed_slot(cdmx(3, 12)) is None
    assert every_day.due_slot(cdmx(4, 9, 1)) == cdmx(4, 9)
