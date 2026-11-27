"""Una consulta de ``lookups`` puede quedar como ``cancelled``.

Revisión: 0003
Anterior: 0002
Fecha: 2026-11-27

Desde la F3 la persona puede cancelar una consulta en curso, y en modo
automático la compañía que no ganó se deja de esperar. Las dos cosas quedan
en la bitácora como ``cancelled``. Solo cambia el ``CHECK`` de
``lookups.status``; las filas existentes ya cumplen el nuevo.

No hace: no toca las demás columnas ni las políticas.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_CONSTRAINT = "lookups_status"
STATUSES_BEFORE = ("found", "found_without_coordinates", "not_found", "invalid", "source_error")
STATUSES_AFTER = (*STATUSES_BEFORE, "cancelled")


def _check(values: Sequence[str]) -> str:
    # Valores fijos de esta migración, no datos de nadie.
    quoted = ", ".join(f"'{value}'" for value in values)
    return f"status IN ({quoted})"


def upgrade() -> None:
    """Acepta ``cancelled``."""
    op.drop_constraint(_CONSTRAINT, "lookups", type_="check")
    op.create_check_constraint(_CONSTRAINT, "lookups", _check(STATUSES_AFTER))


def downgrade() -> None:
    """Regresa a los estados anteriores (falla si ya hay consultas canceladas)."""
    op.drop_constraint(_CONSTRAINT, "lookups", type_="check")
    op.create_check_constraint(_CONSTRAINT, "lookups", _check(STATUSES_BEFORE))
