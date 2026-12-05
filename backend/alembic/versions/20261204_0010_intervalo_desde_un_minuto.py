"""El intervalo de «Cada X minutos» baja a 1 minuto en la base.

Revisión: 0010
Anterior: 0009
Fecha: 2026-12-04

Benji, 04/12/2026: con «Otro» quiso programar cada 4 minutos. El dominio y
la pantalla ya aceptan desde 1 minuto (``MIN_INTERVAL_MINUTES``), pero la
regla de la base (``automatic_lookups_interval_rule``, de la 0009) seguía
pidiendo 10 o más y el guardado fallaba con un error inesperado. Se rehace
la misma regla con el nuevo mínimo; nada más cambia.

El ``downgrade`` vuelve al mínimo de 10: falla si ya hay alguna guardada
con menos, a propósito (no se borran datos de nadie).
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "automatic_lookups"
_INTERVAL = "automatic_lookups_interval_rule"
# Los topes de domain/automatic_plan.py, repetidos en la base por si alguien
# escribe sin pasar por la API.
MIN_INTERVAL_MINUTES = 1
PREVIOUS_MIN_INTERVAL_MINUTES = 10
MAX_INTERVAL_MINUTES = 720
MAX_INTERVAL_RUNS = 48
MINUTES_PER_DAY = 1440
LAST_MINUTE = MINUTES_PER_DAY - 1


def _interval_rule(min_minutes: int) -> str:
    # La misma regla de la 0009, con el mínimo como parámetro.
    return (
        "(schedule_mode = 'times' AND interval_start IS NULL AND interval_minutes IS NULL "
        "AND interval_count IS NULL AND interval_end IS NULL) "
        "OR (schedule_mode = 'interval' "
        f"AND interval_start BETWEEN 0 AND {LAST_MINUTE} "
        f"AND interval_minutes BETWEEN {min_minutes} AND {MAX_INTERVAL_MINUTES} "
        f"AND interval_count BETWEEN 1 AND {MAX_INTERVAL_RUNS} "
        f"AND CAST(interval_minutes AS integer) * interval_count <= {MINUTES_PER_DAY} "
        f"AND (interval_end IS NULL OR interval_end BETWEEN 0 AND {LAST_MINUTE}))"
    )


def upgrade() -> None:
    """Rehace la regla del intervalo con mínimo de 1 minuto."""
    op.drop_constraint(_INTERVAL, TABLE, type_="check")
    op.create_check_constraint(_INTERVAL, TABLE, _interval_rule(MIN_INTERVAL_MINUTES))


def downgrade() -> None:
    """Regresa al mínimo de 10 minutos."""
    op.drop_constraint(_INTERVAL, TABLE, type_="check")
    op.create_check_constraint(_INTERVAL, TABLE, _interval_rule(PREVIOUS_MIN_INTERVAL_MINUTES))
