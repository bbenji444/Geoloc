"""La regla de cada búsqueda automática y sus corridas (ADR-0006)."""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.application.clock import MEXICO_CITY
from app.domain.automatic_plan import (
    INTERVAL_CHOICES,
    MAX_INTERVAL_RUNS,
    MIN_INTERVAL_MINUTES,
    IntervalRequest,
    IntervalRule,
    RunPlan,
    clean_days,
    parse_clock,
)
from app.domain.errors import ScheduleValidationError
from app.domain.schedule import RunSchedule

# Miércoles 02/12/2026, 22:16: cuando Benji lo pidió. El jueves es el 03/12.
ASKED = datetime(2026, 12, 2, 22, 16, tzinfo=MEXICO_CITY)
THURSDAY = 4
FAR = date(2026, 12, 31)


def cdmx(day: int, hour: int, minute: int = 0, month: int = 12) -> datetime:
    return datetime(2026, month, day, hour, minute, tzinfo=MEXICO_CITY)


# Como los dice la vista previa de la pantalla, sin depender del idioma del sistema.
WEEKDAYS = ("lun", "mar", "mié", "jue", "vie", "sáb", "dom")


def clocks(slots: list[datetime]) -> list[str]:
    return [f"{WEEKDAYS[slot.weekday()]} {slot:%d/%m %H:%M}" for slot in slots]


def rule(
    start: int, every: int, count: int | None = None, until: int | None = None
) -> IntervalRule:
    return IntervalRule.validated(IntervalRequest(start, every, count, until))


def plan(
    interval: IntervalRule,
    days: tuple[int, ...] = (),
    ends_on: date = FAR,
    starts_on: date | None = None,
) -> RunPlan:
    return RunPlan.of(RunSchedule(interval.times_of_day(), days), interval, ends_on, starts_on)


def problem(error: pytest.ExceptionInfo[ScheduleValidationError]) -> tuple[object, str]:
    problems = error.value.details["problemas"]
    assert isinstance(problems, list)
    return problems[0]["campo"], str(error.value)


# --- El ejemplo de Benji -------------------------------------------------------


def test_el_ejemplo_de_benji_seis_los_jueves_cada_30_minutos_desde_las_dos() -> None:
    thursdays = plan(rule(14 * 60, 30, count=6), days=(THURSDAY,))

    assert clocks(thursdays.upcoming(ASKED, 7)) == [
        "jue 03/12 14:00",
        "jue 03/12 14:30",
        "jue 03/12 15:00",
        "jue 03/12 15:30",
        "jue 03/12 16:00",
        "jue 03/12 16:30",
        "jue 10/12 14:00",
    ]
    assert thursdays.runs_per_series() == 6


def test_terminar_a_las_1630_es_lo_mismo_que_seis_consultas() -> None:
    by_count = rule(840, 30, count=6)

    assert rule(840, 30, until=990) == IntervalRule(840, 30, 6, until=990)
    assert rule(840, 30, until=990).offsets() == by_count.offsets()
    # La de las 16:45 no cabe entera: la última sigue siendo 16:30.
    assert rule(840, 30, until=1005).count == 6
    assert rule(840, 30, until=989).count == 5


def test_rango_del_4_al_8_cada_20_minutos() -> None:
    nine_to_one = rule(9 * 60, 20, until=13 * 60)
    ranged = plan(nine_to_one, starts_on=date(2026, 12, 4), ends_on=date(2026, 12, 8))

    assert nine_to_one.count == 13
    assert clocks(ranged.upcoming(ASKED, 4)) == [
        "vie 04/12 09:00",
        "vie 04/12 09:20",
        "vie 04/12 09:40",
        "vie 04/12 10:00",
    ]
    # Cinco días por 13: nada antes del 4 ni después del 8.
    assert ranged.remaining(ASKED) == 65
    assert ranged.next_after(cdmx(8, 13)) is None
    assert ranged.runs_on(date(2026, 12, 3)) == 0
    assert ranged.runs_on(date(2026, 12, 9)) == 0
    assert ranged.runs_on(date(2026, 12, 6)) == 13


# --- Cruce de medianoche --------------------------------------------------------


def test_una_serie_que_pasa_de_la_medianoche_es_del_dia_en_que_empezo() -> None:
    late = rule(23 * 60 + 30, 30, count=3)
    thursdays = plan(late, days=(THURSDAY,))

    assert late.crosses_midnight() is True
    assert late.times_of_day() == (0, 30, 1410)
    # Las 00:00 y 00:30 son del viernes, no de la madrugada del jueves.
    assert clocks(thursdays.upcoming(ASKED, 4)) == [
        "jue 03/12 23:30",
        "vie 04/12 00:00",
        "vie 04/12 00:30",
        "jue 10/12 23:30",
    ]
    assert thursdays.runs_on(date(2026, 12, 3)) == 1
    assert thursdays.runs_on(date(2026, 12, 4)) == 2


def test_hora_de_fin_antes_que_la_de_inicio_es_del_dia_siguiente() -> None:
    overnight = rule(22 * 60, 60, until=2 * 60)

    assert overnight.count == 5
    assert clocks(plan(overnight).upcoming(cdmx(3, 21), 5)) == [
        "jue 03/12 22:00",
        "jue 03/12 23:00",
        "vie 04/12 00:00",
        "vie 04/12 01:00",
        "vie 04/12 02:00",
    ]


def test_el_rango_de_fechas_corta_en_la_medianoche() -> None:
    late = rule(23 * 60 + 30, 30, count=3)

    # «Hasta el jueves»: las del viernes ya no corren.
    ends_thursday = plan(late, ends_on=date(2026, 12, 3))
    assert clocks(ends_thursday.upcoming(ASKED, 5)) == [
        "mié 02/12 23:30",
        "jue 03/12 00:00",
        "jue 03/12 00:30",
        "jue 03/12 23:30",
    ]
    # «Desde el viernes»: las de la madrugada del viernes sí, aunque la serie
    # empezó el jueves.
    from_friday = plan(late, starts_on=date(2026, 12, 4))
    assert clocks(from_friday.upcoming(ASKED, 3)) == [
        "vie 04/12 00:00",
        "vie 04/12 00:30",
        "vie 04/12 23:30",
    ]


def test_la_corrida_mas_reciente_tambien_cruza_la_medianoche() -> None:
    thursdays = plan(rule(23 * 60 + 30, 30, count=3), days=(THURSDAY,))

    assert thursdays.slot_at_or_before(cdmx(4, 0, 10)) == cdmx(4, 0)
    assert thursdays.slot_at_or_before(cdmx(4, 0, 30)) == cdmx(4, 0, 30)
    # Antes de la de las 23:30, la más reciente es la madrugada del viernes pasado.
    assert thursdays.slot_at_or_before(cdmx(3, 23, 29)) == cdmx(27, 0, 30, month=11)


# --- La corrida más reciente (la que usa el reloj) ----------------------------


def test_la_corrida_mas_reciente_es_la_que_ya_llego() -> None:
    thursdays = plan(rule(840, 30, count=6), days=(THURSDAY,))

    assert thursdays.slot_at_or_before(cdmx(3, 14, 40)) == cdmx(3, 14, 30)
    assert thursdays.slot_at_or_before(cdmx(3, 14, 0)) == cdmx(3, 14)
    assert thursdays.slot_at_or_before(cdmx(3, 20)) == cdmx(3, 16, 30)
    # El jueves anterior (26/11) también cuenta: el plan no sabe cuándo se creó.
    assert thursdays.slot_at_or_before(cdmx(2, 9)) == cdmx(26, 16, 30, month=11)


def test_antes_del_rango_no_hay_corrida_reciente() -> None:
    ranged = plan(rule(540, 20, count=3), starts_on=date(2026, 12, 4), ends_on=date(2026, 12, 8))

    assert ranged.slot_at_or_before(cdmx(3, 23)) is None
    assert ranged.slot_at_or_before(cdmx(4, 9, 25)) == cdmx(4, 9, 20)


# --- Horas fijas: igual que el horario de la F6 -------------------------------


def test_con_horas_fijas_da_lo_mismo_que_el_horario_del_monitor() -> None:
    schedule = RunSchedule((420, 900, 1380), (1, 3))
    fixed = RunPlan.of(schedule, None, FAR)
    moment = cdmx(1, 0)
    # Cada 37 minutos durante dos semanas: la siguiente y la más reciente.
    while moment < cdmx(15, 0):
        assert fixed.next_after(moment) == schedule.next_after(moment)
        assert fixed.slot_at_or_before(moment) == schedule.slot_at_or_before(moment)
        moment += timedelta(minutes=37)


def test_cuantas_faltan_cuenta_solo_las_que_no_han_pasado() -> None:
    fixed = RunPlan.of(RunSchedule((420, 900, 1380)), None, date(2026, 12, 7))

    assert fixed.remaining(cdmx(1, 8)) == 20
    assert fixed.remaining(cdmx(1, 15, 0)) == 19  # la de las 15:00 ya llegó
    assert fixed.remaining(cdmx(7, 23, 30)) == 0


# --- Validaciones con mensajes claros -----------------------------------------


@pytest.mark.parametrize("every", [0, MIN_INTERVAL_MINUTES - 1, -5, 721])
def test_el_intervalo_va_de_1_a_720_minutos(every: int) -> None:
    with pytest.raises(ScheduleValidationError) as error:
        rule(840, every, count=3)
    field, message = problem(error)
    assert field == "intervalEvery"
    assert "de 1 a 720 minutos" in message


def test_con_otro_vale_cualquier_intervalo_como_cada_4_minutos() -> None:
    # Benji, 04/12/2026: «lo quería poner cada 4 minutos».
    assert rule(1125, 4, count=19).every == 4
    assert rule(0, MIN_INTERVAL_MINUTES, count=3).every == MIN_INTERVAL_MINUTES


def test_las_opciones_de_la_pantalla_valen_todas() -> None:
    for every in INTERVAL_CHOICES:
        assert rule(0, every, count=1).every == every
    assert min(INTERVAL_CHOICES) >= MIN_INTERVAL_MINUTES


def test_cantidad_cero_no_se_guarda() -> None:
    with pytest.raises(ScheduleValidationError) as error:
        rule(840, 30, count=0)
    assert problem(error) == ("intervalCount", "Haz al menos una consulta.")


def test_una_busqueda_no_pasa_de_48_al_dia() -> None:
    assert rule(0, 20, count=MAX_INTERVAL_RUNS).count == 48

    with pytest.raises(ScheduleValidationError) as error:
        rule(0, 20, count=49)
    field, message = problem(error)
    assert field == "intervalCount"
    assert "hasta 48" in message
    assert "serían 49" in message

    with pytest.raises(ScheduleValidationError) as error:
        rule(0, 10, until=23 * 60)
    field, message = problem(error)
    assert field == "intervalUntil"
    assert "serían 139" in message


def test_la_serie_cabe_en_un_dia() -> None:
    assert rule(0, 60, count=24).count == 24

    with pytest.raises(ScheduleValidationError) as error:
        rule(0, 60, count=25)
    field, message = problem(error)
    assert field == "intervalCount"
    assert "caben hasta 24" in message


def test_cantidad_u_hora_de_fin_una_de_las_dos() -> None:
    with pytest.raises(ScheduleValidationError) as neither:
        IntervalRule.validated(IntervalRequest(840, 30))
    with pytest.raises(ScheduleValidationError) as both:
        IntervalRule.validated(IntervalRequest(840, 30, count=6, until=990))

    assert problem(neither)[0] == "intervalCount"
    assert "no las dos" in problem(both)[1]


def test_horas_fuera_del_dia_o_fin_igual_al_inicio() -> None:
    with pytest.raises(ScheduleValidationError) as start:
        rule(1440, 30, count=1)
    with pytest.raises(ScheduleValidationError) as until:
        rule(840, 30, until=-1)
    with pytest.raises(ScheduleValidationError) as same:
        rule(840, 30, until=840)

    assert problem(start)[0] == "intervalStart"
    assert problem(until)[0] == "intervalUntil"
    assert problem(same) == ("intervalUntil", "La hora de fin debe ser distinta de la de inicio.")


def test_una_hora_mal_escrita_se_anota_en_su_campo() -> None:
    assert parse_clock("14:30", "intervalStart") == 870

    with pytest.raises(ScheduleValidationError) as error:
        parse_clock("25:00", "intervalUntil")
    assert problem(error)[0] == "intervalUntil"


def test_los_dias_como_en_el_horario_de_la_f6() -> None:
    assert clean_days((4, 1, 4)) == (1, 4)
    assert clean_days(tuple(range(1, 8))) == ()

    with pytest.raises(ScheduleValidationError) as error:
        clean_days((0,))
    assert problem(error)[0] == "days"


def test_un_rango_sin_ninguno_de_los_dias_elegidos_no_tiene_corridas() -> None:
    thursdays = rule(840, 30, count=6)

    # Del viernes 4 al domingo 6 no hay jueves.
    assert plan(thursdays, (THURSDAY,), date(2026, 12, 6), date(2026, 12, 4)).has_runs() is False
    assert plan(thursdays, (THURSDAY,), date(2026, 12, 10), date(2026, 12, 4)).has_runs() is True
    assert plan(thursdays, (THURSDAY,), date(2026, 12, 6)).has_runs() is True


# --- Zonas horarias -------------------------------------------------------------


def test_la_ciudad_de_mexico_no_cambia_de_horario() -> None:
    every_day = plan(rule(840, 30, count=2), ends_on=date(2027, 11, 30))

    april = every_day.next_after(datetime(2027, 4, 4, 13, tzinfo=MEXICO_CITY))
    october = every_day.next_after(datetime(2027, 10, 31, 13, tzinfo=MEXICO_CITY))

    assert april is not None
    assert october is not None
    assert april.utcoffset() == october.utcoffset() == timedelta(hours=-6)


@pytest.mark.parametrize(
    ("day", "label"),
    [(date(2026, 3, 8), "se adelanta"), (date(2026, 11, 1), "se atrasa")],
)
def test_un_cambio_de_horario_no_corre_ni_repite_una_serie(day: date, label: str) -> None:
    # La CDMX ya no cambia de horario, pero si la zona lo hiciera, las horas
    # son de pared: la serie sale completa, en orden y sin repetirse.
    new_york = ZoneInfo("America/New_York")
    series = plan(rule(60, 30, count=4), ends_on=day)
    before = datetime.combine(day, datetime.min.time(), tzinfo=new_york)

    slots = series.upcoming(before, 10)

    assert [f"{slot:%H:%M}" for slot in slots] == ["01:00", "01:30", "02:00", "02:30"], label
    assert all(slot.date() == day for slot in slots)
    assert series.remaining(before) == 4
    assert series.slot_at_or_before(slots[-1]) == slots[-1]
