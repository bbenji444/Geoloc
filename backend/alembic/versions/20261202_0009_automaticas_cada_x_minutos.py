"""Búsquedas automáticas cada X minutos y con rango de fechas (ADR-0006).

Revisión: 0009
Anterior: 0008
Fecha: 2026-12-02

Benji, 02/12/2026: «quiero también opciones como intervalo de cada 20
minutos, cada 30, etcétera, y que pongamos un intervalo de fechas». Se
agrega a ``automatic_lookups``, sin tocar lo que ya hay:

- ``schedule_mode``: ``times`` (horas fijas, lo de la F6) o ``interval``
  (cada X minutos). Las que ya existen quedan en ``times``.
- ``interval_start``, ``interval_minutes``, ``interval_count`` e
  ``interval_end``: la regla de cada X minutos (minuto del día de la primera,
  cada cuánto, cuántas y la hora de fin que eligió la persona, si terminó por
  hora). Vacías con horas fijas.
- ``starts_on``: el primer día del rango (vacío = desde que se guarda);
  ``ends_on`` ya era el último.

``times`` se sigue llenando también en cada X minutos, con las horas del día
que salen de la regla: así lo de antes que la lee (la carpeta de un caso, sus
reportes) sigue viendo a qué horas corre. Por eso su tope de la 0005 (1 a 8
horas) se vuelve a crear con el mismo nombre, permitiendo hasta 48 en cada X
minutos.

Ninguna columna nueva lleva índice: nadie filtra, une ni pagina por ellas; el
reloj y la lista las leen junto con la búsqueda (CLAUDE.md §6.3).

Las columnas viven en ``automatic_lookups``, así que las cuidan sus políticas
de la migración 0005.

No hace: no corre nada (el reloj de la API).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "automatic_lookups"
# Los de domain/automatic_plan.py (ScheduleMode).
SCHEDULE_MODES = ("times", "interval")
# Los topes de domain/schedule.py y domain/automatic_plan.py: la base los
# vuelve a revisar por si alguien escribe sin pasar por la API.
MAX_RUNS_PER_DAY = 8
MAX_INTERVAL_RUNS = 48
MIN_INTERVAL_MINUTES = 10
MAX_INTERVAL_MINUTES = 720
MINUTES_PER_DAY = 1440
LAST_MINUTE = MINUTES_PER_DAY - 1

_TIMES_COUNT = "automatic_lookups_times_count"
_MODE = "automatic_lookups_schedule_mode"
_INTERVAL = "automatic_lookups_interval_rule"
_RANGE = "automatic_lookups_date_range"


def _modes() -> str:
    # Valores fijos de esta migración, no datos de nadie.
    quoted = ", ".join(f"'{mode}'" for mode in SCHEDULE_MODES)
    return f"schedule_mode IN ({quoted})"


def _interval_rule() -> str:
    # Con horas fijas, todo vacío; con cada X minutos, una regla que cabe en un
    # día. La multiplicación va en integer: en smallint, 720 × 48 se desborda.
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


def upgrade() -> None:
    """Agrega la regla de cada X minutos y la fecha de inicio, con sus topes."""
    op.add_column(
        TABLE,
        sa.Column("schedule_mode", sa.Text(), nullable=False, server_default="times"),
    )
    for column in ("interval_start", "interval_minutes", "interval_count", "interval_end"):
        op.add_column(TABLE, sa.Column(column, sa.SmallInteger(), nullable=True))
    op.add_column(TABLE, sa.Column("starts_on", sa.Date(), nullable=True))

    op.create_check_constraint(_MODE, TABLE, _modes())
    op.create_check_constraint(_INTERVAL, TABLE, _interval_rule())
    op.create_check_constraint(_RANGE, TABLE, "starts_on IS NULL OR starts_on <= ends_on")
    # El mismo nombre de la 0005, ahora con el tope de cada modo.
    op.drop_constraint(_TIMES_COUNT, TABLE, type_="check")
    op.create_check_constraint(
        _TIMES_COUNT,
        TABLE,
        f"(schedule_mode = 'times' AND cardinality(times) BETWEEN 1 AND {MAX_RUNS_PER_DAY}) "
        f"OR (schedule_mode = 'interval' AND cardinality(times) BETWEEN 1 AND {MAX_INTERVAL_RUNS})",
    )


def downgrade() -> None:
    """Quita la regla nueva; las de cada X minutos o por empezar quedan pausadas.

    El esquema de antes solo sabe de horas fijas desde que se guarda: las de
    cada X minutos se quedan con sus primeras 8 horas del día y, como las que
    tenían una fecha de inicio por venir, se pausan para que nadie las corra
    con una regla que no es la suya.
    """
    op.execute(
        sa.text(
            "UPDATE automatic_lookups SET is_active = false, "
            "times = CASE WHEN schedule_mode = 'interval' "
            "THEN times[1:CAST(:max_times AS integer)] ELSE times END "
            "WHERE schedule_mode = 'interval' "
            "OR starts_on > CAST(now() AT TIME ZONE 'America/Mexico_City' AS date)"
        ).bindparams(max_times=MAX_RUNS_PER_DAY)
    )
    op.drop_constraint(_TIMES_COUNT, TABLE, type_="check")
    op.create_check_constraint(
        _TIMES_COUNT, TABLE, f"cardinality(times) BETWEEN 1 AND {MAX_RUNS_PER_DAY}"
    )
    op.drop_constraint(_RANGE, TABLE, type_="check")
    op.drop_constraint(_INTERVAL, TABLE, type_="check")
    op.drop_constraint(_MODE, TABLE, type_="check")
    for column in (
        "starts_on",
        "interval_end",
        "interval_count",
        "interval_minutes",
        "interval_start",
        "schedule_mode",
    ):
        op.drop_column(TABLE, column)
