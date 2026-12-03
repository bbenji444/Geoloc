"""Búsquedas automáticas: sus reglas (F6, ADR-0002).

Benji (30/11/2026): «Yo como usuario puedo automatizar mis búsquedas que yo
quiero y pues se va a estar haciendo el rastreo cada cierto tiempo que yo
ponga». Cada búsqueda automática repite la consulta de un número a una
compañía a horas fijas (el horario del monitor, ``domain/schedule.py``)
hasta su fecha de fin. Lo que eligió Benji el 01/12/2026:

- fecha de fin obligatoria, a 30 días o menos de hoy;
- tope de corridas al día por persona (12) y por superusuario (48), sumando
  todas las suyas en el día de la semana con más corridas, como el tope de
  los envíos del monitor (``check_daily_limit``);
- cada corrida que llegue tarde más de 10 minutos queda «omitida» y no se
  repite (``DUE_GRACE``, el margen del reloj del monitor).

Todas las horas son de la Ciudad de México (``application/clock.py``).

No hace: no lee ni guarda nada (repositorio), no consulta a las compañías
(``RunLookup``) ni manda correos (``automatic_notices.py``).
"""

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from enum import StrEnum

from app.domain.access import Role
from app.domain.errors import ScheduleValidationError
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.report_emails import clean_report_emails
from app.domain.schedule import DAYS_PER_WEEK, FIRST_DAY, MINUTES_PER_HOUR, RunSchedule

# Benji, 01/12/2026: «Con fecha de fin», máximo 30 días; evita que una
# búsqueda olvidada gaste créditos sin fin.
MAX_DAYS_AHEAD = 30
# Topes de corridas al día (Benji, 01/12/2026: «Todos, con tope diario»).
DAILY_LIMITS: Mapping[Role, int] = {Role.USER: 12, Role.SUPERUSER: 48}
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


@dataclass(frozen=True, slots=True)
class AutomaticLookupDraft:
    """Una búsqueda automática como la pide la persona, ya revisada.

    Attributes:
        query: Los 10 dígitos del número.
        source: La compañía a la que se pregunta (nunca las dos).
        note: Recordatorio opcional («Caso 123»).
        schedule: Horas y días (hora de la Ciudad de México).
        ends_on: Último día en que corre (incluido).
        notify_email: Si cada corrida avisa por correo.
        is_active: Si está prendida (``False`` = pausada).
        report_emails: A qué correos va el reporte PDF de cada corrida
            (``domain/report_emails.py``); vacío = a ninguno.
    """

    query: str
    source: LookupSource
    note: str
    schedule: RunSchedule
    ends_on: date
    notify_email: bool
    is_active: bool
    report_emails: tuple[str, ...] = ()

    @classmethod
    def validated(  # noqa: PLR0913 — son los campos del formulario, uno por argumento.
        cls,
        *,
        query: str,
        source: LookupSource,
        note: str,
        times: tuple[int, ...],
        days: tuple[int, ...],
        ends_on: date,
        notify_email: bool,
        is_active: bool,
        today: date,
        report_emails: tuple[str, ...] = (),
    ) -> "AutomaticLookupDraft":
        """Revisa lo que mandó la pantalla.

        Una búsqueda pausada puede tener su fecha de fin en el pasado (así se
        pausa o se edita una que ya terminó); prendida, no.

        Args:
            query: El número como lo escribió la persona.
            source: La compañía.
            note: La nota (se recortan los espacios).
            times: Minutos del día.
            days: Días ISO (vacío = todos).
            ends_on: Último día.
            notify_email: Si avisa por correo.
            is_active: Si queda prendida.
            today: Hoy en la Ciudad de México.
            report_emails: A qué correos va el reporte (``clean_report_emails``).

        Returns:
            La búsqueda lista para guardar.

        Raises:
            ScheduleValidationError: Con el primer problema y su campo.
        """
        clean_query = clean_phone(query)
        clean_note = note.strip()
        if len(clean_note) > MAX_NOTE_CHARS:
            raise _invalid("note", f"La nota puede tener hasta {MAX_NOTE_CHARS} caracteres.")
        schedule = RunSchedule.validated(times, days)
        last_day = today + timedelta(days=MAX_DAYS_AHEAD)
        if ends_on > last_day:
            raise _invalid(
                "endsOn",
                f"La fecha de fin puede ser hasta {MAX_DAYS_AHEAD} días después de hoy "
                f"({last_day:%d/%m/%Y}).",
            )
        if is_active and ends_on < today:
            raise _invalid("endsOn", "La fecha de fin ya pasó: elige hoy o un día después.")
        emails = clean_report_emails(report_emails)
        return cls(
            clean_query, source, clean_note, schedule, ends_on, notify_email, is_active, emails
        )

    def counts_on(self, today: date) -> bool:
        """Si suma al tope diario: prendida y sin terminar."""
        return self.is_active and self.ends_on >= today

    def runs_per_weekday(self) -> tuple[int, ...]:
        """Corridas de cada día de la semana, de lunes a domingo."""
        runs = len(self.schedule.times)
        return tuple(
            runs if not self.schedule.days or day in self.schedule.days else 0
            for day in range(FIRST_DAY, FIRST_DAY + DAYS_PER_WEEK)
        )

    def runs_per_day(self) -> int:
        """Corridas en un día en que corre (todas las horas)."""
        return len(self.schedule.times)


def daily_runs(drafts: Iterable[AutomaticLookupDraft], today: date) -> int:
    """Corridas del día de la semana con más, sumando las que cuentan.

    Example:
        >>> from app.domain.schedule import RunSchedule
        >>> a = AutomaticLookupDraft(
        ...     "5550000001", LookupSource.A, "", RunSchedule((420, 900)),
        ...     date(2026, 12, 5), True, True)
        >>> daily_runs([a, a], date(2026, 12, 1))
        4
    """
    totals = [0] * DAYS_PER_WEEK
    for draft in drafts:
        if not draft.counts_on(today):
            continue
        for day, runs in enumerate(draft.runs_per_weekday()):
            totals[day] += runs
    return max(totals)


def check_daily_limit(
    draft: AutomaticLookupDraft,
    others: Iterable[AutomaticLookupDraft],
    role: Role,
    today: date,
) -> None:
    """Revisa que la persona no pase de su tope de corridas al día.

    Args:
        draft: La búsqueda que se guarda.
        others: Las demás búsquedas de la misma persona.
        role: Su rol (cada uno tiene su tope, ``DAILY_LIMITS``).
        today: Hoy en la Ciudad de México.

    Raises:
        ScheduleValidationError: Si con esta pasaría de su tope.
    """
    limit = DAILY_LIMITS[role]
    total = daily_runs([draft, *others], today)
    if draft.counts_on(today) and total > limit:
        raise _invalid(
            "times",
            f"Puedes tener hasta {limit} consultas automáticas al día sumando todas tus "
            f"búsquedas (con esta serían {total}). Cada corrida es una consulta real.",
        )


def remaining_runs(schedule: RunSchedule, ends_on: date, now: datetime) -> int:
    """Cuántas corridas faltan desde ``now`` hasta el final de ``ends_on``.

    Es el gasto que se confirma antes de guardar («21 consultas en total»).

    Example:
        >>> from datetime import datetime
        >>> remaining_runs(RunSchedule((420, 900, 1380)), date(2026, 12, 7),
        ...                datetime(2026, 12, 1, 8, 0))
        20
    """
    minute = now.hour * MINUTES_PER_HOUR + now.minute
    total = 0
    day = now.date()
    while day <= ends_on:
        if schedule.runs_on(day):
            total += sum(1 for t in schedule.times if day > now.date() or t > minute)
        day += timedelta(days=1)
    return total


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

    def _counts(self, slot: datetime) -> bool:
        return slot.date() <= self.ends_on and slot >= self.active_since

    def due_slot(self, now: datetime) -> datetime | None:
        """La hora programada que toca correr ahora, si la hay.

        Args:
            now: Este momento en la Ciudad de México.

        Returns:
            La hora (sin segundos), o ``None``.
        """
        slot = self.schedule.due(now, DUE_GRACE)
        return slot if slot is not None and self._counts(slot) else None

    def missed_slot(self, now: datetime) -> datetime | None:
        """La última hora programada que ya no se alcanzó a correr.

        Solo la más reciente: si la API estuvo apagada varios días, las
        anteriores no se anotan una por una.

        Args:
            now: Este momento en la Ciudad de México.

        Returns:
            La hora que pasó hace ``DUE_GRACE`` o más, o ``None``.
        """
        slot = self.schedule.slot_at_or_before(now)
        if now - slot < DUE_GRACE:
            return None
        return slot if self._counts(slot) else None


def run_key(lookup_id: int, slot: datetime) -> str:
    """La llave única de una corrida: la búsqueda y su hora programada.

    Es el candado contra corridas dobles (``automatic_lookup_runs.run_key``).

    Example:
        >>> from datetime import datetime
        >>> run_key(7, datetime(2026, 12, 1, 15, 0))
        '7|2026-12-01T15:00'
    """
    return f"{lookup_id}|{slot:%Y-%m-%dT%H:%M}"
