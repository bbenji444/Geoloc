"""Búsquedas automáticas: sus reglas (F6, ADR-0002 y ADR-0006).

Benji (30/11/2026): «Yo como usuario puedo automatizar mis búsquedas que yo
quiero y pues se va a estar haciendo el rastreo cada cierto tiempo que yo
ponga». Cada búsqueda automática repite la consulta de un número a una
compañía a horas fijas (el horario del monitor, ``domain/schedule.py``) o
cada X minutos desde una hora (``domain/automatic_plan.py``), los días
elegidos y hasta su fecha de fin, opcionalmente desde una fecha de inicio.
Desde el 06/12/2026 la pantalla solo ofrece «desde, hasta y cada cuánto»
(``EveryRule``, ADR-0009) y no hay topes: ni de días hacia adelante ni de
consultas al día (Benji: «no hay un mínimo, ni un máximo, ni nada»). Las
horas fijas y «cada X minutos» siguen leyéndose para las ya guardadas.
Se conserva:

- la fecha de inicio no puede ser después de la de fin;
- cada corrida que llegue tarde más de 10 minutos queda «omitida» y no se
  repite (``DUE_GRACE``, el margen del reloj del monitor).

Todas las horas son de la Ciudad de México (``application/clock.py``).

No hace: no lee ni guarda nada (repositorio), no consulta a las compañías
(``RunLookup``) ni manda correos (``automatic_notices.py``).
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from enum import StrEnum

from app.domain.automatic_plan import (
    EveryPlan,
    EveryRule,
    IntervalRequest,
    IntervalRule,
    RunPlan,
    ScheduleMode,
    clean_days,
)
from app.domain.errors import ScheduleValidationError
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.report_emails import clean_report_emails
from app.domain.schedule import MINUTES_PER_HOUR, RunSchedule

# Hasta dónde se suman las corridas al día de la lista (``daily_runs``): solo
# evita un ciclo largo; ya no es un tope (ADR-0009).
DAILY_RUNS_DAYS = 30
# El reloj revisa cada minuto; con este margen, un atraso de segundos o un
# reinicio breve no pierde la corrida. Es el DUE_GRACE del monitor.
DUE_GRACE = timedelta(minutes=10)
# La nota es un recordatorio corto («Caso 123»), como el nombre de un envío
# del monitor (80 caracteres).
MAX_NOTE_CHARS = 80
# Un número de México: 10 dígitos (ui/phone.ts del frontend).
PHONE_DIGITS = 10
# Con +52 o 52 delante, el número trae 12 dígitos.
_COUNTRY_CODE = "52"
_NOT_DIGITS = re.compile(r"\D")


class RunStatus(StrEnum):
    """Cómo terminó una corrida (``automatic_lookup_runs.status``).

    Además de los estados de la consulta (``LookupStatus``): ``running``
    mientras se consulta, ``failed`` si no se pudo consultar (por ejemplo, el
    freno por minuto), ``missed`` si el reloj llegó tarde y ``cancelled`` si la
    API se apagó a la mitad.
    """

    RUNNING = "running"
    FOUND = "found"
    FOUND_WITHOUT_COORDINATES = "found_without_coordinates"
    NOT_FOUND = "not_found"
    SOURCE_ERROR = "source_error"
    CANCELLED = "cancelled"
    FAILED = "failed"
    MISSED = "missed"

    @classmethod
    def of(cls, status: LookupStatus) -> "RunStatus":
        """El estado de la corrida que corresponde a una consulta terminada."""
        return cls(status.value)


def _invalid(field: str, message: str) -> ScheduleValidationError:
    # La misma forma que los errores del horario (domain/schedule.py).
    return ScheduleValidationError(message, {"problemas": [{"campo": field, "mensaje": message}]})


def clean_phone(raw: str) -> str:
    """Los 10 dígitos de un número de México.

    Acepta espacios, guiones, paréntesis y +52, como el buscador.

    Raises:
        ScheduleValidationError: Si no quedan 10 dígitos.

    Example:
        >>> clean_phone("+52 55 5000-0001")
        '5550000001'
    """
    digits = _NOT_DIGITS.sub("", raw)
    if len(digits) == PHONE_DIGITS + len(_COUNTRY_CODE) and digits.startswith(_COUNTRY_CODE):
        digits = digits[len(_COUNTRY_CODE) :]
    if len(digits) != PHONE_DIGITS:
        raise _invalid("query", "Escribe los 10 dígitos del número (sin lada de país o con +52).")
    return digits


def masked_phone(query: str) -> str:
    """El número tapado para un correo: «55 •••• 5088».

    Igual que los avisos del navegador: el correo puede verse en una
    pantalla bloqueada o en otro buzón.

    Example:
        >>> masked_phone("5550005088")
        '55 •••• 5088'
    """
    return f"{query[:2]} •••• {query[-4:]}"


def _schedule_of(
    mode: ScheduleMode,
    times: tuple[int, ...],
    days: tuple[int, ...],
    interval: IntervalRequest | None,
) -> tuple[RunSchedule, IntervalRule | None]:
    # Horas fijas: las reglas del monitor. Cada X minutos: su propia regla, y
    # en `times` las horas del día que salen de ella (las lee lo de antes).
    if mode is ScheduleMode.TIMES:
        return RunSchedule.validated(times, days), None
    if interval is None:
        raise _invalid("intervalStart", "Elige la hora de inicio y cada cuánto.")
    rule = IntervalRule.validated(interval)
    return RunSchedule(rule.times_of_day(), clean_days(days)), rule


@dataclass(frozen=True, slots=True)
class EveryRequest:
    """«Desde, hasta y cada cuánto» como lo pidió la persona, sin revisar.

    Attributes:
        starts_at: La primera corrida (Ciudad de México).
        ends_at: Después de esta ya no corre ninguna.
        every: Minutos entre una y otra.
    """

    starts_at: datetime
    ends_at: datetime
    every: int


def _every_schedule(rule: EveryRule) -> RunSchedule:
    # `times` guarda solo la hora del inicio: con «cada cuánto» las horas del
    # día cambian de un día a otro, y lo de antes que lee `times` (la carpeta
    # de un caso) solo necesita alguna.
    return RunSchedule((rule.start.hour * MINUTES_PER_HOUR + rule.start.minute,), ())


@dataclass(frozen=True, slots=True)
class AutomaticLookupDraft:
    """Una búsqueda automática como la pide la persona, ya revisada.

    Attributes:
        query: Los 10 dígitos del número.
        source: La compañía a la que se pregunta (nunca las dos).
        note: Recordatorio opcional («Caso 123»).
        schedule: Horas y días (hora de la Ciudad de México). Con
            ``interval``, sus horas son las del día que salen de la regla.
        ends_on: Último día en que corre (incluido).
        notify_email: Si cada corrida avisa por correo.
        is_active: Si está prendida (``False`` = pausada).
        report_emails: A qué correos va el reporte PDF de cada corrida
            (``domain/report_emails.py``); vacío = a ninguno.
        interval: La regla de «cada X minutos», o ``None`` con horas fijas.
        starts_on: Primer día en que corre (incluido), o ``None``: desde que
            se guarda.
        every: Desde, hasta y cada cuánto (ADR-0009), o ``None`` con las
            reglas de antes.
    """

    query: str
    source: LookupSource
    note: str
    schedule: RunSchedule
    ends_on: date
    notify_email: bool
    is_active: bool
    report_emails: tuple[str, ...] = ()
    interval: IntervalRule | None = None
    starts_on: date | None = None
    every: EveryRule | None = None

    @classmethod
    def validated(  # noqa: PLR0913 — son los campos del formulario, uno por argumento.
        cls,
        *,
        query: str,
        source: LookupSource,
        note: str,
        times: tuple[int, ...],
        days: tuple[int, ...],
        ends_on: date | None,
        notify_email: bool,
        is_active: bool,
        today: date,
        report_emails: tuple[str, ...] = (),
        mode: ScheduleMode = ScheduleMode.TIMES,
        interval: IntervalRequest | None = None,
        starts_on: date | None = None,
        every: EveryRequest | None = None,
    ) -> "AutomaticLookupDraft":
        """Revisa lo que mandó la pantalla.

        Una búsqueda pausada puede tener su fecha de fin en el pasado (así se
        pausa o se edita una que ya terminó); prendida, no. No hay topes de
        fechas ni de consultas (ADR-0009).

        Args:
            query: El número como lo escribió la persona.
            source: La compañía.
            note: La nota (se recortan los espacios).
            times: Minutos del día (solo con horas fijas).
            days: Días ISO (vacío = todos; no aplica a «desde, hasta y cada cuánto»).
            ends_on: Último día (con «desde, hasta y cada cuánto» sale de ``every``).
            notify_email: Si avisa por correo.
            is_active: Si queda prendida.
            today: Hoy en la Ciudad de México.
            report_emails: A qué correos va el reporte (``clean_report_emails``).
            mode: Horas fijas, cada X minutos o desde, hasta y cada cuánto.
            interval: La regla de cada X minutos (solo en ese modo).
            starts_on: Primer día, si se eligió un rango de fechas.
            every: Desde, hasta y cada cuánto (solo en ese modo).

        Returns:
            La búsqueda lista para guardar.

        Raises:
            ScheduleValidationError: Con el primer problema y su campo.
        """
        clean_query = clean_phone(query)
        clean_note = note.strip()
        if len(clean_note) > MAX_NOTE_CHARS:
            raise _invalid("note", f"La nota puede tener hasta {MAX_NOTE_CHARS} caracteres.")
        emails = clean_report_emails(report_emails)
        if mode is ScheduleMode.EVERY:
            if every is None:
                raise _invalid("startsAt", "Elige el inicio, el fin y cada cuánto.")
            rule = EveryRule.validated(every.starts_at, every.ends_at, every.every)
            return cls(
                clean_query,
                source,
                clean_note,
                _every_schedule(rule),
                rule.end.date(),
                notify_email,
                is_active,
                emails,
                None,
                rule.start.date(),
                rule,
            )
        if ends_on is None:
            raise _invalid("endsOn", "Elige la fecha de fin.")
        schedule, interval_rule = _schedule_of(mode, times, days, interval)
        if is_active and ends_on < today:
            raise _invalid("endsOn", "La fecha de fin ya pasó: elige hoy o un día después.")
        if starts_on is not None and starts_on > ends_on:
            raise _invalid(
                "startsOn",
                f"La fecha de inicio ({starts_on:%d/%m/%Y}) es después de la de fin "
                f"({ends_on:%d/%m/%Y}): elige el rango en orden.",
            )
        draft = cls(
            clean_query,
            source,
            clean_note,
            schedule,
            ends_on,
            notify_email,
            is_active,
            emails,
            interval_rule,
            starts_on,
        )
        # Sin «desde» siempre hay alguna (corre desde que se guarda); con un
        # rango corto, los días elegidos pueden no caer en él.
        if starts_on is not None and not draft.plan().has_runs():
            raise _invalid(
                "days",
                f"Del {starts_on:%d/%m/%Y} al {ends_on:%d/%m/%Y} no cae ninguno de los días "
                "elegidos: agrega días o cambia las fechas.",
            )
        return draft

    @property
    def mode(self) -> ScheduleMode:
        """Horas fijas, cada X minutos o desde, hasta y cada cuánto."""
        if self.every is not None:
            return ScheduleMode.EVERY
        return ScheduleMode.TIMES if self.interval is None else ScheduleMode.INTERVAL

    def plan(self) -> RunPlan | EveryPlan:
        """Sus corridas (``RunPlan`` o, con «desde, hasta y cada cuánto», ``EveryPlan``)."""
        if self.every is not None:
            return EveryPlan(self.every)
        return RunPlan.of(self.schedule, self.interval, self.ends_on, self.starts_on)

    def same_rule(self, other: "AutomaticLookupDraft") -> bool:
        """Si corre a las mismas horas, días y desde la misma fecha que ``other``.

        Cambiar la fecha de fin no cuenta: no mueve ninguna hora. Con «desde,
        hasta y cada cuánto», mover solo el fin tampoco.
        """
        mine = (self.every.start, self.every.every) if self.every else None
        theirs = (other.every.start, other.every.every) if other.every else None
        return (self.schedule, self.interval, self.starts_on, mine) == (
            other.schedule,
            other.interval,
            other.starts_on,
            theirs,
        )

    def counts_on(self, now: datetime) -> bool:
        """Si suma a las consultas al día: prendida y con alguna corrida por hacer.

        Una que termina hoy y cuyas horas ya pasaron no correrá más: no
        suma (Benji, 03/12/2026).
        """
        return self.is_active and self.plan().next_after(now) is not None

    def runs_per_day(self) -> int:
        """Corridas en un día en que corre (en su día con más)."""
        return self.plan().runs_per_series()


def daily_runs(drafts: Iterable[AutomaticLookupDraft], now: datetime) -> int:
    """Corridas de la fecha con más, de hoy a 30 días, sumando las que cuentan.

    Solo informa (la lista la muestra); ya no es un tope (ADR-0009). Cuenta
    cada corrida en su fecha y solo dentro del rango de fechas de cada
    búsqueda. Solo suman las prendidas a las que todavía les queda alguna
    corrida después de ``now`` (``counts_on``).

    Example:
        >>> from app.domain.schedule import RunSchedule
        >>> a = AutomaticLookupDraft(
        ...     "5550000001", LookupSource.A, "", RunSchedule((420, 900)),
        ...     date(2026, 12, 5), True, True)
        >>> daily_runs([a, a], datetime(2026, 12, 1, 8, 0))
        4
    """
    today = now.date()
    plans = [draft.plan() for draft in drafts if draft.counts_on(now)]
    if not plans:
        return 0
    last = min(max(plan.ends_on for plan in plans), today + timedelta(days=DAILY_RUNS_DAYS))
    best = 0
    day = today
    while day <= last:
        best = max(best, sum(plan.runs_on(day) for plan in plans))
        day += timedelta(days=1)
    return best


def check_runs_left(draft: AutomaticLookupDraft, now: datetime) -> None:
    """Revisa que una búsqueda prendida todavía tenga alguna corrida por hacer.

    Por ejemplo, una que termina hoy a las 16:30 y se guarda a las 22:00:
    prendida no haría nada.

    Args:
        draft: La búsqueda que se guarda.
        now: Este momento en la Ciudad de México.

    Raises:
        ScheduleValidationError: Si está prendida y ya no le queda ninguna.
    """
    if draft.is_active and draft.plan().next_after(now) is None:
        raise _invalid(
            "endsOn",
            "Con esta regla ya no queda ninguna consulta por hacer (la última ya pasó): "
            "cambia las horas o la fecha de fin.",
        )


def remaining_runs(schedule: RunSchedule, ends_on: date, now: datetime) -> int:
    """Cuántas corridas de unas horas fijas faltan desde ``now`` hasta ``ends_on``.

    Es el gasto que se confirma antes de guardar («21 consultas en total»).
    Para una regla completa (cada X minutos, rango de fechas) se usa
    ``AutomaticLookupDraft.plan().remaining``.

    Example:
        >>> from datetime import datetime
        >>> remaining_runs(RunSchedule((420, 900, 1380)), date(2026, 12, 7),
        ...                datetime(2026, 12, 1, 8, 0))
        20
    """
    return RunPlan.of(schedule, None, ends_on).remaining(now)


@dataclass(frozen=True, slots=True)
class ScheduledLookup:
    """Una búsqueda automática prendida, como la ve el reloj.

    Attributes:
        lookup_id: Su id en ``automatic_lookups``.
        user_id: Id de quien la creó.
        query: El número.
        source: La compañía.
        note: Su nota.
        schedule: Horas y días.
        ends_on: Último día.
        notify_email: Si avisa por correo.
        active_since: Desde cuándo vale su horario (al crearla, cambiarla o
            volver a prenderla): las horas de antes no se corren.
        report_emails: A qué correos va el reporte PDF de cada corrida.
        interval: La regla de «cada X minutos», o ``None`` con horas fijas.
        starts_on: Primer día en que corre, o ``None``.
        every: Desde, hasta y cada cuánto (ADR-0009), o ``None``.
    """

    lookup_id: int
    user_id: int
    query: str
    source: LookupSource
    note: str
    schedule: RunSchedule
    ends_on: date
    notify_email: bool
    active_since: datetime
    report_emails: tuple[str, ...] = ()
    interval: IntervalRule | None = None
    starts_on: date | None = None
    every: EveryRule | None = None

    def plan(self) -> RunPlan | EveryPlan:
        """Sus corridas (``RunPlan`` o ``EveryPlan``)."""
        if self.every is not None:
            return EveryPlan(self.every)
        return RunPlan.of(self.schedule, self.interval, self.ends_on, self.starts_on)

    def _latest(self, now: datetime) -> datetime | None:
        # La corrida más reciente que ya llegó y que le toca: no las de antes
        # de crearla o cambiarla (las fechas ya las cuida el plan).
        slot = self.plan().slot_at_or_before(now)
        return slot if slot is not None and slot >= self.active_since else None

    def due_slot(self, now: datetime) -> datetime | None:
        """La hora programada que toca correr ahora, si la hay.

        Args:
            now: Este momento en la Ciudad de México.

        Returns:
            La hora (sin segundos), o ``None``.
        """
        slot = self._latest(now)
        return slot if slot is not None and now - slot < DUE_GRACE else None

    def missed_slot(self, now: datetime) -> datetime | None:
        """La última hora programada que ya no se alcanzó a correr.

        Solo la más reciente: si la API estuvo apagada varios días, las
        anteriores no se anotan una por una.

        Args:
            now: Este momento en la Ciudad de México.

        Returns:
            La hora que pasó hace ``DUE_GRACE`` o más, o ``None``.
        """
        slot = self._latest(now)
        return slot if slot is not None and now - slot >= DUE_GRACE else None


def run_key(lookup_id: int, slot: datetime) -> str:
    """La llave única de una corrida: la búsqueda y su hora programada.

    Es el candado contra corridas dobles (``automatic_lookup_runs.run_key``).

    Example:
        >>> from datetime import datetime
        >>> run_key(7, datetime(2026, 12, 1, 15, 0))
        '7|2026-12-01T15:00'
    """
    return f"{lookup_id}|{slot:%Y-%m-%dT%H:%M}"
