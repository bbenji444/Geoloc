"""Búsquedas automáticas «desde, hasta y cada cuánto», sin topes (ADR-0009).

Benji, 06/12/2026: su jefe quiso programar una a las 23:19 y otra a las 23:23
y la pantalla dijo que el mínimo entre horas era de 60 minutos. «Nada más va
a haber una fecha inicial, una fecha final y cada cuánto tiempo […] no hay un
mínimo, ni un máximo, ni nada».
"""

from dataclasses import replace
from datetime import date, datetime, timedelta

import pytest

from app.application.clock import MEXICO_CITY
from app.domain.automatic_lookups import (
    DUE_GRACE,
    AutomaticLookupDraft,
    EveryRequest,
    ScheduledLookup,
    check_runs_left,
    daily_runs,
)
from app.domain.automatic_plan import EveryPlan, EveryRule, ScheduleMode
from app.domain.errors import ScheduleValidationError
from app.domain.lookup import LookupSource

TODAY = date(2026, 12, 6)


def wall(day: int, hour: int, minute: int = 0, second: int = 0, *, year: int = 2026) -> datetime:
    # Hora de pared de la Ciudad de México, sin zona (como la guarda la regla).
    return datetime(year, 12, day, hour, minute, second, tzinfo=MEXICO_CITY).replace(tzinfo=None)


def cdmx(day: int, hour: int, minute: int = 0, second: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, second, tzinfo=MEXICO_CITY)


def every_draft(
    start: datetime, end: datetime, minutes: int, *, is_active: bool = True
) -> AutomaticLookupDraft:
    return AutomaticLookupDraft.validated(
        query="5550006666",
        source=LookupSource.A,
        note="",
        times=(),
        days=(),
        ends_on=None,
        notify_email=False,
        is_active=is_active,
        today=TODAY,
        mode=ScheduleMode.EVERY,
        every=EveryRequest(start, end, minutes),
    )


def problem_field(error: pytest.ExceptionInfo[ScheduleValidationError]) -> object:
    problems = error.value.details["problemas"]
    assert isinstance(problems, list)
    return problems[0]["campo"]


def test_el_caso_del_jefe_23_19_y_23_23_se_puede() -> None:
    result = every_draft(wall(6, 23, 19), wall(6, 23, 23), 4)

    assert result.mode is ScheduleMode.EVERY
    plan = result.plan()
    assert plan.upcoming(cdmx(6, 23, 0), 10) == [cdmx(6, 23, 19), cdmx(6, 23, 23)]
    assert plan.remaining(cdmx(6, 23, 0)) == 2
    assert result.starts_on == date(2026, 12, 6)
    assert result.ends_on == date(2026, 12, 6)


def test_cada_minuto_durante_un_dia() -> None:
    result = every_draft(wall(7, 0, 0), wall(7, 23, 59), 1)

    assert result.plan().remaining(cdmx(6, 12)) == 1440
    assert result.runs_per_day() == 1440


def test_sin_tope_de_dias_ni_de_intervalo() -> None:
    # Un año, cada 30 días: ni el fin ni el intervalo tienen techo.
    result = every_draft(wall(7, 9), wall(7, 9, year=2027), 30 * 24 * 60)

    assert result.every is not None
    assert result.every.total() == 13


def test_varias_de_cada_minuto_no_chocan_con_ningun_tope() -> None:
    a = every_draft(wall(7, 0), wall(8, 0), 1)
    b = every_draft(wall(7, 0), wall(8, 0), 1)

    assert daily_runs([a, b], cdmx(6, 12)) == 2 * 1440


def test_inicio_y_fin_iguales_es_una_sola_consulta() -> None:
    result = every_draft(wall(7, 10, 30), wall(7, 10, 30), 15)

    assert result.plan().upcoming(cdmx(6, 12), 5) == [cdmx(7, 10, 30)]


def test_el_fin_no_puede_ser_antes_del_inicio() -> None:
    with pytest.raises(ScheduleValidationError) as error:
        every_draft(wall(7, 10), wall(7, 9), 5)
    assert problem_field(error) == "endsAt"
    assert "07/12/2026 09:00" in str(error.value)


@pytest.mark.parametrize("minutes", [0, -5])
def test_cada_cuanto_es_al_menos_un_minuto(minutes: int) -> None:
    with pytest.raises(ScheduleValidationError) as error:
        every_draft(wall(7, 10), wall(7, 11), minutes)
    assert problem_field(error) == "everyMinutes"


def test_sin_regla_dice_que_falta() -> None:
    with pytest.raises(ScheduleValidationError) as error:
        AutomaticLookupDraft.validated(
            query="5550006666",
            source=LookupSource.A,
            note="",
            times=(),
            days=(),
            ends_on=None,
            notify_email=False,
            is_active=True,
            today=TODAY,
            mode=ScheduleMode.EVERY,
        )
    assert problem_field(error) == "startsAt"


def test_el_fin_no_tiene_que_caer_en_una_corrida() -> None:
    # De 10:00 a 10:50 cada 20: 10:00, 10:20 y 10:40 (la de 11:00 ya pasa del fin).
    plan = EveryPlan(EveryRule(wall(7, 10), wall(7, 10, 50), 20))

    assert plan.upcoming(cdmx(7, 9), 10) == [cdmx(7, 10), cdmx(7, 10, 20), cdmx(7, 10, 40)]
    assert plan.next_after(cdmx(7, 10, 40)) is None


def test_la_siguiente_y_la_mas_reciente() -> None:
    plan = EveryPlan(EveryRule(wall(7, 10), wall(7, 12), 30))

    assert plan.next_after(cdmx(7, 9)) == cdmx(7, 10)
    assert plan.next_after(cdmx(7, 10)) == cdmx(7, 10, 30)
    assert plan.next_after(cdmx(7, 10, 10)) == cdmx(7, 10, 30)
    assert plan.slot_at_or_before(cdmx(7, 9, 59)) is None
    assert plan.slot_at_or_before(cdmx(7, 10, 45)) == cdmx(7, 10, 30)
    assert plan.slot_at_or_before(cdmx(7, 18)) == cdmx(7, 12)
    assert plan.remaining(cdmx(7, 10, 10)) == 4
    assert plan.remaining(cdmx(7, 12)) == 0


def test_cuenta_las_corridas_de_cada_fecha_aunque_cruce_la_medianoche() -> None:
    plan = EveryPlan(EveryRule(wall(7, 23), wall(8, 1), 30))

    assert plan.runs_on(date(2026, 12, 7)) == 2  # 23:00 y 23:30
    assert plan.runs_on(date(2026, 12, 8)) == 3  # 00:00, 00:30 y 01:00
    assert plan.runs_on(date(2026, 12, 9)) == 0


def test_el_reloj_corre_cada_hora_programada_y_no_las_de_antes() -> None:
    draft = every_draft(wall(6, 23, 19), wall(6, 23, 23), 4)
    assert draft.every is not None
    scheduled = ScheduledLookup(
        lookup_id=1,
        user_id=1,
        query=draft.query,
        source=draft.source,
        note="",
        schedule=draft.schedule,
        ends_on=draft.ends_on,
        notify_email=False,
        active_since=cdmx(6, 23, 0),
        every=draft.every,
    )

    assert scheduled.due_slot(cdmx(6, 23, 18, 59)) is None
    assert scheduled.due_slot(cdmx(6, 23, 19, 5)) == cdmx(6, 23, 19)
    assert scheduled.due_slot(cdmx(6, 23, 22)) == cdmx(6, 23, 19)
    assert scheduled.due_slot(cdmx(6, 23, 23, 2)) == cdmx(6, 23, 23)
    # Pasado el margen del reloj ya no toca: queda como omitida.
    late = cdmx(6, 23, 23) + DUE_GRACE
    assert scheduled.due_slot(late) is None
    assert scheduled.missed_slot(late) == cdmx(6, 23, 23)
    # Las de antes de crearla no se corren.
    later = replace(scheduled, active_since=cdmx(6, 23, 20))
    assert later.due_slot(cdmx(6, 23, 21)) is None


def test_prendida_tiene_que_quedarle_alguna() -> None:
    draft = every_draft(wall(6, 23, 19), wall(6, 23, 23), 4)

    check_runs_left(draft, cdmx(6, 23, 22))
    with pytest.raises(ScheduleValidationError):
        check_runs_left(draft, cdmx(6, 23, 23))


def test_mover_solo_el_fin_no_reinicia_la_regla() -> None:
    base = every_draft(wall(7, 10), wall(7, 12), 30)
    longer = every_draft(wall(7, 10), wall(8, 12), 30)
    other_start = every_draft(wall(7, 11), wall(7, 12), 30)

    assert base.same_rule(longer)
    assert not base.same_rule(other_start)


def test_los_segundos_no_cuentan() -> None:
    rule = EveryRule.validated(wall(7, 10, 0, 45), wall(7, 10, 2, 59), 1)

    assert rule.start == wall(7, 10)
    assert rule.total() == 3
    assert rule.step() == timedelta(minutes=1)
