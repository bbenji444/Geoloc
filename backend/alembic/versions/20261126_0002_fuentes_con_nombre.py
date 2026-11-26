"""Las fuentes de ``lookups`` se llaman ``fuente_a`` y ``fuente_b``.

Revisión: 0002
Anterior: 0001
Fecha: 2026-11-26

La F4 fijó los nombres de las fuentes que viajan entre la pantalla, la API y
la bitácora: ``fuente_a`` y ``fuente_b`` en vez de ``a`` y ``b``. Cambia el
``CHECK`` de ``lookups.source`` y traduce las filas que ya existieran.

La tabla tiene la seguridad por filas forzada y sin política de ``UPDATE``
(nadie cambia una consulta registrada). Para traducir las filas viejas la
migración la quita un momento, solo dentro de su transacción, y la vuelve a
poner antes de terminar.

No hace: no toca las demás columnas ni las políticas.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Nombre viejo → nombre nuevo de cada fuente (especificación, sección 7.1).
RENAMES = {"a": "fuente_a", "b": "fuente_b"}
_CONSTRAINT = "lookups_source"


def _check(values: Sequence[str]) -> str:
    # Valores fijos de esta migración, no datos de nadie.
    quoted = ", ".join(f"'{value}'" for value in values)
    return f"source IN ({quoted})"


def _rename_rows(mapping: dict[str, str]) -> None:
    op.execute("ALTER TABLE lookups NO FORCE ROW LEVEL SECURITY")
    for old, new in mapping.items():
        op.execute(
            sa.text("UPDATE lookups SET source = :new WHERE source = :old").bindparams(
                new=new, old=old
            )
        )
    op.execute("ALTER TABLE lookups FORCE ROW LEVEL SECURITY")


def upgrade() -> None:
    """Acepta solo ``fuente_a`` y ``fuente_b``."""
    op.drop_constraint(_CONSTRAINT, "lookups", type_="check")
    _rename_rows(RENAMES)
    op.create_check_constraint(_CONSTRAINT, "lookups", _check(tuple(RENAMES.values())))


def downgrade() -> None:
    """Regresa a ``a`` y ``b``."""
    op.drop_constraint(_CONSTRAINT, "lookups", type_="check")
    _rename_rows({new: old for old, new in RENAMES.items()})
    op.create_check_constraint(_CONSTRAINT, "lookups", _check(tuple(RENAMES)))
