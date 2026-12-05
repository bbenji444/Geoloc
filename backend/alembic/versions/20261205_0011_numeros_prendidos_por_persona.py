"""Qué números deja prendidos cada persona en el mapa de cada carpeta.

Revisión: 0011
Anterior: 0010
Fecha: 2026-12-05

Benji, 05/12/2026: «Lo que yo quiero para cada usuario es que si antes de
salir de la carpeta dejaste prendido, por ejemplo, el morado y el rojo,
cuando vuelvas a entrar estén prendidos esos dos». Lo decidido está en el
ADR-0008:

- ``case_shown_numbers``: una fila por número **prendido**, de cada persona
  (``user_id``) en cada carpeta (``case_id``); ``watching`` marca el
  principal (el que sigue la cámara), a lo más uno por persona y carpeta.
  Sin filas es «nunca se guardó»: la pantalla prende solo el principal.
- Apunta al número de la carpeta por su id (``case_numbers.id``), sin
  repetir el teléfono. La llave foránea es doble, ``(case_number_id,
  case_id)``, para que la carpeta de la fila sea la del número; por eso
  ``case_numbers`` gana un índice único ``(id, case_id)``. Quitar un número
  de la carpeta borra sus filas (``ON DELETE CASCADE``), también las de
  otras personas (las acciones de las llaves foráneas no pasan por la
  seguridad por filas).

Seguridad por filas: **cada quien lee y escribe solo las suyas**, también el
superusuario (su vista de una carpeta ajena es suya y no cambia la de la
dueña). Nadie lee la vista de otra persona: no la necesita nadie.

No hace: no toca ``case_numbers`` (fuera del índice nuevo) ni la bitácora.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "case_shown_numbers"
# Leer y escribir: solo las propias, también para el superusuario.
_OWN = "(user_id = app_user_id())"


def _now() -> sa.TextClause:
    return sa.text("now()")


def upgrade() -> None:
    """Crea la tabla, sus índices y sus políticas."""
    # La llave foránea doble necesita un único sobre (id, case_id).
    op.create_index("case_numbers_id_case", "case_numbers", ["id", "case_id"], unique=True)
    op.create_table(
        TABLE,
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("case_id", sa.BigInteger(), nullable=False),
        sa.Column("case_number_id", sa.BigInteger(), nullable=False),
        sa.Column("watching", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.PrimaryKeyConstraint("user_id", "case_number_id", name="case_shown_numbers_pkey"),
        sa.ForeignKeyConstraint(
            ["case_number_id", "case_id"],
            ["case_numbers.id", "case_numbers.case_id"],
            name="case_shown_numbers_number",
            ondelete="CASCADE",
        ),
    )
    # La vista de una persona en una carpeta (leerla y reemplazarla).
    op.create_index("case_shown_numbers_user_case", TABLE, ["user_id", "case_id"])
    # Quitar un número de la carpeta busca sus filas por aquí (la cascada).
    op.create_index("case_shown_numbers_number_id", TABLE, ["case_number_id"])
    # Un solo principal por persona y carpeta.
    op.create_index(
        "case_shown_numbers_one_watching",
        TABLE,
        ["user_id", "case_id"],
        unique=True,
        postgresql_where=sa.text("watching"),
    )
    op.execute(f"ALTER TABLE {TABLE} ENABLE ROW LEVEL SECURITY")
    # FORCE: también aplica al dueño de la tabla, que es el usuario de la API.
    op.execute(f"ALTER TABLE {TABLE} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY {TABLE}_read ON {TABLE} FOR SELECT USING {_OWN}")
    op.execute(f"CREATE POLICY {TABLE}_insert ON {TABLE} FOR INSERT WITH CHECK {_OWN}")
    op.execute(f"CREATE POLICY {TABLE}_update ON {TABLE} FOR UPDATE USING {_OWN} WITH CHECK {_OWN}")
    op.execute(f"CREATE POLICY {TABLE}_delete ON {TABLE} FOR DELETE USING {_OWN}")


def downgrade() -> None:
    """Quita la tabla y el índice (se pierden las vistas guardadas; nada más)."""
    op.drop_table(TABLE)
    op.drop_index("case_numbers_id_case", table_name="case_numbers")
