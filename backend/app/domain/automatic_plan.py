"""Cuándo corre una búsqueda automática: su regla y sus corridas (ADR-0006).

Benji, 02/12/2026: «quiero también opciones como intervalo de cada 20
minutos, cada 30, etcétera, y que pongamos un intervalo de fechas, por
ejemplo, desde el 4 de diciembre hasta el 8 de diciembre». Su ejemplo: «6
geolocalizaciones del día jueves cada 30 minutos a partir de las 2 de la
tarde», es decir, los jueves a las 14:00, 14:30, 15:00, 15:30, 16:00 y 16:30.

Una búsqueda automática elige sus horas de una de dos formas
(``ScheduleMode``):

- **Horas fijas** (``times``): las de la F6 (``domain/schedule.py``, copiado
  del monitor), hasta 8 al día y con al menos 60 minutos entre ellas.
- **Cada X minutos** (``interval``, ``IntervalRule``): una hora de inicio,
  cada cuánto y hasta cuándo, por cantidad («6 consultas») o por hora de fin
  («hasta las 16:30»).

En las dos valen los días de la semana (vacío = todos) y las fechas: «desde»
(opcional; sin ella corre desde que se guarda) y «hasta» (obligatoria).

``RunPlan`` junta todo y dice qué corridas tocan: la siguiente, las que
faltan, la más reciente que ya llegó y cuántas caen en una fecha. Lo usan la
tarjeta (próximas y cuántas faltan), las consultas al día de la lista y el reloj.

Reglas del calendario:

- Cada día que pasa el filtro de días arranca una **serie**: sus horas fijas,
  o la de inicio y las que siguen cada X minutos. Una serie de «cada X
  minutos» puede pasar de la medianoche (desde las 23:30 cada 30 minutos, 3
  veces: 23:30, 00:00 y 00:30); sigue siendo del día en que empezó: «los
  jueves» son las series que arrancan en jueves.
- El rango de fechas vale para la **fecha de cada corrida**: antes del
  «desde» o después del «hasta» no corre ninguna, aunque su serie haya
  empezado el día anterior. Así, pasado el «hasta» ya no queda nada por
  correr y la búsqueda se apaga sola, como en la F6.
- Una serie cabe en un día (cantidad × intervalo ≤ 24 horas): nunca alcanza a
  la del día siguiente.

Las horas son de la Ciudad de México y se arman como hora de pared (fecha y
hora del reloj, sin sumar segundos), así que un cambio de horario (la Ciudad
de México ya no tiene desde 2022) no corre ni repite una serie.

No hace: no lee ni guarda nada, no sabe de personas ni de topes por rol
(``automatic_lookups.py``) ni lanza corridas (``automatic_clock.py``).
"""

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, tzinfo
from enum import StrEnum
from itertools import islice

from app.domain.errors import ScheduleValidationError
from app.domain.schedule import (
    DAYS_PER_WEEK,
    FIRST_DAY,
    LAST_DAY,
    MINUTES_PER_DAY,
    MINUTES_PER_HOUR,
    RunSchedule,
    parse_time,
)

# Las opciones de «Cada X minutos» en la pantalla (Benji, 02/12/2026: «cada
# 20 minutos, cada 30, etcétera»); también se puede escribir otro valor.
INTERVAL_CHOICES: tuple[int, ...] = (10, 15, 20, 30, 45, 60, 90, 120)
# El intervalo más corto: un minuto, lo que revisa el reloj (Benji,
# 04/12/2026: con «Otro» se puede «cualquier intervalo», p. ej. cada 4
# minutos). El reloj corre la última hora vencida de cada minuto, así que no
# lanza dos juntas; el tope de consultas al día sigue cuidando el gasto.
MIN_INTERVAL_MINUTES = 1
# El más largo: 12 horas, como «Seguir cada X minutos» de los casos (60 a 720).
MAX_INTERVAL_MINUTES = 720
# Una sola búsqueda no hace más consultas al día que el tope más alto, el del
# superusuario (DAILY_LIMITS de automatic_lookups.py); el tope de cada rol
# se revisa aparte, sumando todas sus búsquedas.
MAX_INTERVAL_RUNS = 48
# Hacia atrás, una semana y un día alcanzan para hallar la corrida más reciente
# de una regla con cualquier día (igual que RunSchedule.slot_at_or_before).
LOOKBACK_DAYS = DAYS_PER_WEEK + 1
_ONE_DAY = timedelta(days=1)


class ScheduleMode(StrEnum):
    """Cómo se eligen las horas (``automatic_lookups.schedule_mode``)."""

    TIMES = "times"
    INTERVAL = "interval"
    # Desde, hasta y cada cuánto (ADR-0009): lo único que ofrece la pantalla.
    EVERY = "every"


def _invalid(field: str, message: str) -> ScheduleValidationError:
    # La misma forma que los errores del horario (domain/schedule.py).
    return ScheduleValidationError(message, {"problemas": [{"campo": field, "mensaje": message}]})


def parse_clock(value: str, field: str) -> int:
    """Convierte «14:30» en minutos del día (870), con el error en ``field``.

    Es ``parse_time`` del horario, pero el problema se anota en el campo que
    lo trajo («intervalStart», «intervalUntil»), no en «times».

    Args:
        value: Hora «HH:MM» de 24 horas.
        field: El campo del formulario.

    Returns:
        Minutos desde la medianoche.

    Raises:
        ScheduleValidationError: Si no es una hora válida.

    Example:
        >>> parse_clock("14:30", "intervalStart")
        870
    """
    try:
        return parse_time(value)
    except ScheduleValidationError as error:
        raise _invalid(field, error.message) from error


def clean_days(days: tuple[int, ...]) -> tuple[int, ...]:
    """Los días ISO en orden y sin repetir; los siete juntos son «todos» (vacío).

    Es la regla de días de ``RunSchedule.validated``, que en «cada X minutos»
    no se puede usar entera (pide 60 minutos entre horas).

    Raises:
        ScheduleValidationError: Si algún día no es de 1 (lunes) a 7 (domingo).

    Example:
        >>> clean_days((4, 1, 4))
        (1, 4)
    """
    clean = tuple(sorted(set(days)))
    if any(not FIRST_DAY <= day <= LAST_DAY for day in clean):
        raise _invalid("days", "Los días van de 1 (lunes) a 7 (domingo).")
    return () if len(clean) == DAYS_PER_WEEK else clean


@dataclass(frozen=True, slots=True)
class IntervalRequest:
    """«Cada X minutos» como lo pidió la persona, sin revisar.

    Attributes:
        start: Minuto del día de la primera (14:00 = 840).
        every: Minutos entre una y otra.
        count: Cuántas consultas, si terminó por cantidad.
        until: Minuto del día de la hora de fin, si terminó por hora.
    """

    start: int
    every: int
    count: int | None = None
    until: int | None = None


def _count_until(start: int, until: int, every: int) -> int:
    # Una hora de fin antes que la de inicio es del día siguiente
    # (de 22:00 a 02:00).
    span = (until - start) % MINUTES_PER_DAY
    return span // every + 1


@dataclass(frozen=True, slots=True)
class IntervalRule:
    """«Cada X minutos»: desde una hora, cada cuánto y cuántas veces.

    Attributes:
        start: Minuto del día de la primera (14:00 = 840).
        every: Minutos entre una y otra.
        count: Cuántas en cada serie (si se eligió hora de fin, las que caben).
        until: La hora de fin que eligió la persona (minuto del día), o
            ``None`` si eligió cantidad. Solo sirve para volver a mostrar el
            formulario como lo dejó.
    """

    start: int
    every: int
    count: int
    until: int | None = None

    @classmethod
    def validated(cls, request: IntervalRequest) -> "IntervalRule":
        """Revisa lo que pidió la persona y explica qué falla.

        Args:
            request: Inicio, intervalo y cantidad u hora de fin (una de las dos).

        Returns:
            La regla, con la cantidad ya calculada si terminó por hora.

        Raises:
            ScheduleValidationError: Inicio fuera del día; intervalo de menos
                de ``MIN_INTERVAL_MINUTES`` o más de ``MAX_INTERVAL_MINUTES``;
                sin cantidad ni hora de fin, o con las dos; cantidad menor que
                1 o mayor que ``MAX_INTERVAL_RUNS``; hora de fin igual a la de
                inicio, o una serie que no cabe en un día.

        Example:
            >>> IntervalRule.validated(IntervalRequest(840, 30, count=6)).count
            6
            >>> IntervalRule.validated(IntervalRequest(840, 30, until=990)).count
            6
        """
        start, every, count, until = request.start, request.every, request.count, request.until
        if not 0 <= start < MINUTES_PER_DAY:
            raise _invalid("intervalStart", "La hora de inicio debe estar entre 00:00 y 23:59.")
        if not MIN_INTERVAL_MINUTES <= every <= MAX_INTERVAL_MINUTES:
            raise _invalid(
                "intervalEvery",
                f"El intervalo va de {MIN_INTERVAL_MINUTES} a {MAX_INTERVAL_MINUTES} minutos.",
            )
        if count is not None and until is not None:
            raise _invalid(
                "intervalCount", "Elige cuántas consultas hacer o a qué hora terminar, no las dos."
            )
        if until is not None:
            if not 0 <= until < MINUTES_PER_DAY:
                raise _invalid("intervalUntil", "La hora de fin debe estar entre 00:00 y 23:59.")
            if until == start:
                raise _invalid("intervalUntil", "La hora de fin debe ser distinta de la de inicio.")
            runs, field = _count_until(start, until, every), "intervalUntil"
        elif count is not None:
            runs, field = count, "intervalCount"
        else:
            raise _invalid("intervalCount", "Elige cuántas consultas hacer o a qué hora terminar.")
        if runs < 1:
            raise _invalid("intervalCount", "Haz al menos una consulta.")
        if runs > MAX_INTERVAL_RUNS:
            raise _invalid(
                field,
                f"Una búsqueda hace hasta {MAX_INTERVAL_RUNS} consultas al día "
                f"(con esta regla serían {runs}).",
            )
        if runs * every > MINUTES_PER_DAY:
            raise _invalid(
                field,
                f"Cada {every} minutos caben hasta {MINUTES_PER_DAY // every} consultas en un "
                f"día (con esta regla serían {runs}): más se encimarían con las del día "
                "siguiente.",
            )
        return cls(start, every, runs, until)

    def offsets(self) -> tuple[int, ...]:
        """Minutos desde la medianoche del día en que empieza la serie.

        Pasan de 1440 si la serie cruza la medianoche.

        Example:
            >>> IntervalRule(1410, 30, 3).offsets()
            (1410, 1440, 1470)
        """
        return tuple(self.start + self.every * step for step in range(self.count))

    def last(self) -> int:
        """Minuto del día de la última corrida de la serie.

        Example:
            >>> IntervalRule(840, 30, 6).last()  # 16:30
            990
        """
        return (self.start + self.every * (self.count - 1)) % MINUTES_PER_DAY

    def crosses_midnight(self) -> bool:
        """Si la serie termina al día siguiente de empezar."""
        return self.start + self.every * (self.count - 1) >= MINUTES_PER_DAY

    def times_of_day(self) -> tuple[int, ...]:
        """Las horas del día en que corre, ordenadas (lo que guarda ``times``).

        Así lo de antes que lee ``automatic_lookups.times`` (la carpeta de un
        caso, sus reportes) sigue viendo a qué horas corre.

        Example:
            >>> IntervalRule(1410, 30, 3).times_of_day()
            (0, 30, 1410)
        """
        return tuple(sorted(offset % MINUTES_PER_DAY for offset in self.offsets()))


@dataclass(frozen=True, slots=True)
class RunPlan:
    """Las corridas de una regla completa: horas, días y fechas.

    Attributes:
        offsets: Minutos desde la medianoche del día en que arranca cada
            serie, en orden (pueden pasar de 1440 en «cada X minutos»).
        days: Días ISO en que arranca una serie (vacío = todos).
        ends_on: Último día en que corre (incluido).
        starts_on: Primer día en que corre (incluido), o ``None``: desde que
            se guardó (eso lo cuida ``active_since``, no el plan).
    """

    offsets: tuple[int, ...]
    days: tuple[int, ...]
    ends_on: date
    starts_on: date | None = None

    @classmethod
    def of(
        cls,
        schedule: RunSchedule,
        interval: IntervalRule | None,
        ends_on: date,
        starts_on: date | None = None,
    ) -> "RunPlan":
        """El plan de unas horas fijas o de «cada X minutos».

        Args:
            schedule: Horas y días (con ``interval``, solo cuentan sus días).
            interval: La regla de «cada X minutos», o ``None`` para horas fijas.
            ends_on: Último día.
            starts_on: Primer día, si lo hay.

        Returns:
            El plan.
        """
        offsets = interval.offsets() if interval is not None else schedule.times
        return cls(tuple(offsets), schedule.days, ends_on, starts_on)

    def runs_per_series(self) -> int:
        """Corridas de cada serie (las de un día en que corre)."""
        return len(self.offsets)

    def _starts_series(self, day: date) -> bool:
        return not self.days or day.isoweekday() in self.days

    def _in_range(self, day: date) -> bool:
        return (self.starts_on is None or day >= self.starts_on) and day <= self.ends_on

    def _series(self, day: date) -> list[tuple[date, int]]:
        # Las corridas de la serie que arranca ``day`` que caen dentro de las
        # fechas, como (fecha, minuto del día).
        if not self._starts_series(day):
            return []
        slots: list[tuple[date, int]] = []
        for offset in self.offsets:
            spill, minute = divmod(offset, MINUTES_PER_DAY)
            slot_day = day + timedelta(days=spill)
            if self._in_range(slot_day):
                slots.append((slot_day, minute))
        return slots

    @staticmethod
    def _at(day: date, minute: int, zone: tzinfo | None) -> datetime:
        # Hora de pared: fecha y hora del reloj, en la zona de quien pregunta.
        hour, rest = divmod(minute, MINUTES_PER_HOUR)
        return datetime.combine(day, time(hour, rest), tzinfo=zone)

    def _slots_from(self, moment: datetime) -> Iterator[datetime]:
        # Desde la serie de ayer (puede pasar de la medianoche) hasta la del
        # último día; en orden, porque cada serie cabe en un día.
        day = moment.date() - _ONE_DAY
        if self.starts_on is not None:
            day = max(day, self.starts_on - _ONE_DAY)
        while day <= self.ends_on:
            for slot_day, minute in self._series(day):
                yield self._at(slot_day, minute, moment.tzinfo)
            day += _ONE_DAY

    def _after(self, moment: datetime) -> Iterator[datetime]:
        return (slot for slot in self._slots_from(moment) if slot > moment)

    def next_after(self, moment: datetime) -> datetime | None:
        """La siguiente corrida después de ``moment``, o ``None`` si ya no hay.

        Example:
            >>> plan = RunPlan((840, 870), (4,), date(2026, 12, 31))
            >>> plan.next_after(datetime(2026, 12, 2, 22, 0))
            datetime.datetime(2026, 12, 3, 14, 0)
        """
        return next(self._after(moment), None)

    def upcoming(self, moment: datetime, count: int) -> list[datetime]:
        """Las siguientes ``count`` corridas después de ``moment`` (o las que queden)."""
        return list(islice(self._after(moment), count))

    def remaining(self, moment: datetime) -> int:
        """Cuántas corridas faltan después de ``moment`` hasta el final del plan.

        Es el gasto que se confirma antes de guardar («6 consultas en total»).
        """
        return sum(1 for _ in self._after(moment))

    def slot_at_or_before(self, moment: datetime) -> datetime | None:
        """La corrida más reciente que ya llegó (``moment`` incluido).

        Una corrida que el reloj lanzó a las 14:30:40 o que arrancó tarde
        sigue siendo «la de las 14:30». Busca hasta ``LOOKBACK_DAYS`` atrás.

        Args:
            moment: Este momento (Ciudad de México).

        Returns:
            Su hora programada, o ``None`` si no hubo ninguna en ese tiempo.
        """
        for back in range(LOOKBACK_DAYS):
            day = moment.date() - timedelta(days=back)
            for slot_day, minute in reversed(self._series(day)):
                slot = self._at(slot_day, minute, moment.tzinfo)
                if slot <= moment:
                    return slot
        return None

    def runs_on(self, day: date) -> int:
        """Cuántas corridas caen en esa fecha (también las de la serie de ayer).

        Example:
            >>> RunPlan((1410, 1440, 1470), (), date(2026, 12, 31)).runs_on(date(2026, 12, 3))
            3
        """
        return sum(
            1
            for series_day in (day - _ONE_DAY, day)
            for slot_day, _ in self._series(series_day)
            if slot_day == day
        )

    def has_runs(self) -> bool:
        """Si entre el «desde» y el «hasta» cae al menos una corrida.

        Sin «desde», basta con que haya horas: siempre hay un día que pase el
        filtro antes del «hasta».
        """
        if self.starts_on is None:
            return bool(self.offsets)
        day = self.starts_on - _ONE_DAY
        while day <= self.ends_on:
            if self._series(day):
                return True
            day += _ONE_DAY
        return False


# --- Desde, hasta y cada cuánto (ADR-0009) -----------------------------------
#
# Benji, 06/12/2026: «nada más va a haber una fecha inicial, una fecha final y
# cada cuánto tiempo quieres que se haga la automatización y ya […] no hay un
# mínimo, ni un máximo, ni nada». Las corridas son el inicio y, desde ahí,
# una cada X minutos mientras no pasen del fin. El único piso es 1 minuto:
# el reloj revisa una vez por minuto (no hay corridas más juntas que eso).

# Lo más seguido que puede correr: lo que revisa el reloj (automatic_clock.py).
MIN_EVERY_MINUTES = 1
_ONE_MINUTE = timedelta(minutes=1)


@dataclass(frozen=True, slots=True)
class EveryRule:
    """Desde, hasta y cada cuánto, en hora de pared de la Ciudad de México.

    Attributes:
        start: La primera corrida (fecha y hora, sin zona).
        end: Después de esta ya no corre ninguna (fecha y hora, sin zona).
        every: Minutos entre una corrida y la siguiente.
    """

    start: datetime
    end: datetime
    every: int

    @classmethod
    def validated(cls, start: datetime, end: datetime, every: int) -> "EveryRule":
        """Revisa lo que pidió la persona y explica qué falla.

        Solo hay dos reglas: que el fin no sea antes del inicio y que entre
        una y otra pase al menos un minuto. Inicio y fin iguales es una sola
        consulta.

        Raises:
            ScheduleValidationError: Si el fin es antes del inicio o el
                intervalo es de menos de un minuto.

        Example:
            >>> rule = EveryRule.validated(
            ...     datetime(2026, 12, 6, 23, 19), datetime(2026, 12, 6, 23, 23), 4)
            >>> rule.total()
            2
        """
        start = start.replace(second=0, microsecond=0, tzinfo=None)
        end = end.replace(second=0, microsecond=0, tzinfo=None)
        if every < MIN_EVERY_MINUTES:
            raise _invalid("everyMinutes", "Escribe cada cuánto: al menos cada minuto.")
        if end < start:
            raise _invalid(
                "endsAt",
                f"El fin ({end:%d/%m/%Y %H:%M}) es antes del inicio "
                f"({start:%d/%m/%Y %H:%M}): elige las fechas en orden.",
            )
        return cls(start, end, every)

    def step(self) -> timedelta:
        """El tiempo entre una corrida y la siguiente."""
        return timedelta(minutes=self.every)

    def last_index(self) -> int:
        """El número de la última corrida (la primera es la 0)."""
        return (self.end - self.start) // self.step()

    def total(self) -> int:
        """Cuántas corridas tiene en total."""
        return self.last_index() + 1

    def slot(self, index: int) -> datetime:
        """La corrida número ``index`` (0 = el inicio), sin zona."""
        return self.start + self.step() * index


@dataclass(frozen=True, slots=True)
class EveryPlan:
    """Las corridas de ``EveryRule``, con lo mismo que ofrece ``RunPlan``.

    Recibe y regresa momentos con la zona de quien pregunta (la Ciudad de
    México); por dentro cuenta en hora de pared.

    Attributes:
        rule: Desde, hasta y cada cuánto.
    """

    rule: EveryRule

    @property
    def starts_on(self) -> date:
        """El día de la primera corrida."""
        return self.rule.start.date()

    @property
    def ends_on(self) -> date:
        """El día del fin."""
        return self.rule.end.date()

    @staticmethod
    def _wall(moment: datetime) -> datetime:
        return moment.replace(tzinfo=None)

    def _first_after(self, moment: datetime) -> int:
        # El número de la primera corrida después de ``moment``.
        wall = self._wall(moment)
        if wall < self.rule.start:
            return 0
        # Pasado el fin ya no hay más: el número no sigue creciendo.
        return min((wall - self.rule.start) // self.rule.step() + 1, self.rule.total())

    def _slots(self, first: int, zone: tzinfo | None) -> Iterator[datetime]:
        for index in range(first, self.rule.last_index() + 1):
            yield self.rule.slot(index).replace(tzinfo=zone)

    def next_after(self, moment: datetime) -> datetime | None:
        """La siguiente corrida después de ``moment``, o ``None`` si ya no hay.

        Example:
            >>> plan = EveryPlan(EveryRule(datetime(2026, 12, 6, 23, 19),
            ...                            datetime(2026, 12, 6, 23, 23), 4))
            >>> plan.next_after(datetime(2026, 12, 6, 23, 20))
            datetime.datetime(2026, 12, 6, 23, 23)
        """
        return next(self._slots(self._first_after(moment), moment.tzinfo), None)

    def upcoming(self, moment: datetime, count: int) -> list[datetime]:
        """Las siguientes ``count`` corridas después de ``moment`` (o las que queden)."""
        return list(islice(self._slots(self._first_after(moment), moment.tzinfo), count))

    def remaining(self, moment: datetime) -> int:
        """Cuántas corridas faltan después de ``moment``."""
        return max(0, self.rule.last_index() + 1 - self._first_after(moment))

    def slot_at_or_before(self, moment: datetime) -> datetime | None:
        """La corrida más reciente que ya llegó (``moment`` incluido)."""
        wall = self._wall(moment)
        if wall < self.rule.start:
            return None
        index = min((wall - self.rule.start) // self.rule.step(), self.rule.last_index())
        return self.rule.slot(index).replace(tzinfo=moment.tzinfo)

    def runs_on(self, day: date) -> int:
        """Cuántas corridas caen en esa fecha."""
        midnight = datetime.combine(day, time())
        first = self._first_after(midnight - _ONE_MINUTE)
        after_day = self._first_after(midnight + timedelta(days=1) - _ONE_MINUTE)
        return max(0, after_day - first)

    def runs_per_series(self) -> int:
        """Corridas en su día con más (para la tarjeta: «N al día»)."""
        day, best = self.starts_on, 0
        # Con dos días basta: desde el segundo, todos los días completos
        # tienen las mismas (o una más o menos); el último puede ser menor.
        for offset in range(min(2, (self.ends_on - day).days + 1)):
            best = max(best, self.runs_on(day + timedelta(days=offset)))
        return best

    def has_runs(self) -> bool:
        """Siempre tiene al menos una: el inicio (el fin no es antes)."""
        return True
