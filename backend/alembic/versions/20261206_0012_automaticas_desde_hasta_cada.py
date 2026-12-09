"""Búsquedas automáticas «desde, hasta y cada cuánto», sin topes (ADR-0009).

Revisión: 0012
Anterior: 0011
Fecha: 2026-12-06

Benji, 06/12/2026: «nada más va a haber una fecha inicial, una fecha final y
cada cuánto tiempo […] no hay un mínimo, ni un máximo, ni nada». Se agrega el
modo ``every`` sin columnas nuevas:

- inicio = ``starts_on`` + ``interval_start`` (minuto del día);
- fin = ``ends_on`` + ``interval_end``;
- cada cuánto = ``interval_minutes``, que pasa a ``integer`` (cada 30 días
  son 43,200 minutos, más de lo que cabe en ``smallint``) y no tiene tope;
- ``interval_count`` va vacío y ``times`` lleva solo la hora del inicio.

Las reglas de horas fijas y cada X minutos no cambian (las ya guardadas
siguen igual).

El ``downgrade`` falla si ya hay alguna en modo ``every`` o con un intervalo
que no cabe en ``smallint``, a propósito (no se borran datos de nadie).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "automatic_lookups"
_MODE = "automatic_lookups_schedule_mode"
_INTERVAL = "automatic_lookups_interval_rule"
_TIMES_COUNT = "automatic_lookups_times_count"
# Los de domain/automatic_plan.py (ScheduleMode).
PREVIOUS_MODES = ("times", "interval")
MODES = (*PREVIOUS_MODES, "every")
# Las reglas de la 0010 para horas fijas y cada X minutos, sin cambios.
MAX_RUNS_PER_DAY = 8
MIN_INTERVAL_MINUTES = 1
MAX_INTERVAL_MINUTES = 720
MAX_INTERVAL_RUNS = 48
MINUTES_PER_DAY = 1440
LAST_MINUTE = MINUTES_PER_DAY - 1
# Desde, hasta y cada cuánto: el piso es el minuto del reloj; no hay techo.
MIN_EVERY_MINUTES = 1


def _modes(modes: tuple[str, ...]) -> str:
    # Valores fijos de esta migración, no datos de nadie.
    quoted = ", ".join(f"'{mode}'" for mode in modes)
    return f"schedule_mode IN ({quoted})"


def _previous_rules() -> str:
    # Las de la 0010, tal cual.
    return (
        "(schedule_mode = 'times' AND interval_start IS NULL AND interval_minutes IS NULL "
        "AND interval_count IS NULL AND interval_end IS NULL) "
        "OR (schedule_mode = 'interval' "
        f"AND interval_start BETWEEN 0 AND {LAST_MINUTE} "
        f"AND interval_minutes BETWEEN {MIN_INTERVAL_MINUTES} AND {MAX_INTERVAL_MINUTES} "
        f"AND interval_count BETWEEN 1 AND {MAX_INTERVAL_RUNS} "
        f"AND CAST(interval_minutes AS integer) * interval_count <= {MINUTES_PER_DAY} "
        f"AND (interval_end IS NULL OR interval_end BETWEEN 0 AND {LAST_MINUTE}))"
    )


def _every_rule() -> str:
    # Inicio y fin completos, el fin no antes del inicio y al menos 1 minuto.
    return (
        "(schedule_mode = 'every' "
        f"AND interval_start BETWEEN 0 AND {LAST_MINUTE} "
        f"AND interval_end BETWEEN 0 AND {LAST_MINUTE} "
        f"AND interval_minutes >= {MIN_EVERY_MINUTES} "
        "AND interval_count IS NULL AND starts_on IS NOT NULL "
        "AND (starts_on, interval_start) <= (ends_on, interval_end))"
    )


def _times_count(with_every: bool) -> str:
    rule = (
        f"(schedule_mode = 'times' AND cardinality(times) BETWEEN 1 AND {MAX_RUNS_PER_DAY}) "
        f"OR (schedule_mode = 'interval' AND cardinality(times) BETWEEN 1 AND {MAX_INTERVAL_RUNS})"
    )
    return f"{rule} OR (schedule_mode = 'every' AND cardinality(times) = 1)" if with_every else rule


def upgrade() -> None:
    """Agrega el modo ``every`` y deja el intervalo sin techo en ese modo."""
    op.alter_column(TABLE, "interval_minutes", type_=sa.Integer(), existing_nullable=True)
    for name in (_MODE, _INTERVAL, _TIMES_COUNT):
        op.drop_constraint(name, TABLE, type_="check")
    op.create_check_constraint(_MODE, TABLE, _modes(MODES))
    op.create_check_constraint(_INTERVAL, TABLE, f"{_previous_rules()} OR {_every_rule()}")
    op.create_check_constraint(_TIMES_COUNT, TABLE, _times_count(with_every=True))


def downgrade() -> None:
    """Regresa a las reglas de la 0010 (falla si ya hay alguna ``every``)."""
    for name in (_MODE, _INTERVAL, _TIMES_COUNT):
        op.drop_constraint(name, TABLE, type_="check")
    op.create_check_constraint(_MODE, TABLE, _modes(PREVIOUS_MODES))
    op.create_check_constraint(_INTERVAL, TABLE, _previous_rules())
    op.create_check_constraint(_TIMES_COUNT, TABLE, _times_count(with_every=False))
    op.alter_column(TABLE, "interval_minutes", type_=sa.SmallInteger(), existing_nullable=True)
