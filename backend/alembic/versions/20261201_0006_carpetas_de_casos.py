"""Carpetas de casos: la carpeta, sus números y las consultas ligadas a mano.

Revisión: 0006
Anterior: 0005
Fecha: 2026-12-01

Benji, 01/12/2026: «lo que queremos es tener el rastreo de todo». Lo
decidido está en el ADR-0003 y en la especificación (secciones 6 y 9.8):

- ``cases``: nombre, notas, estado (``open`` o ``closed``), fechas y de
  quién es. Borrar es poner ``deleted_at``: las consultas no se tocan.
- ``case_numbers``: los números de cada carpeta (un número puede estar en
  varias). ``added_at`` dice desde cuándo sus consultas cuentan para el caso;
  ``automatic_lookup_id``, el seguimiento automático que se creó desde ahí.
- ``case_lookups``: consultas de antes que se ligaron a mano («Agregar a
  caso» en el historial o en la ficha).

Las tres llevan ``user_id`` (el dueño de la carpeta) para que la seguridad
por filas sea la misma en todas, como en ``lookups`` (migraciones 0001 y
0004) y en las búsquedas automáticas (0005):

- leer: las propias, o todas para el superusuario y el sistema;
- crear, cambiar y quitar: **solo las propias**. El superusuario ve las de
  todos pero no las cambia (ADR-0003). ``cases`` no tiene política de
  DELETE (se borra con ``deleted_at``); quitar un número o una consulta
  ligada sí borra su fila (la bitácora guarda quién lo hizo).

No hace: no copia consultas ni cambia ``lookups``.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Los de domain/cases.py: la base los vuelve a revisar por si alguien escribe
# sin pasar por la API.
CASE_STATUSES = ("open", "closed")
MAX_NAME_CHARS = 120
MAX_NOTES_CHARS = 4000
MAX_LABEL_CHARS = 80
PHONE_PATTERN = "^[0-9]{10}$"
# Leer: las propias o todas para el superusuario y el sistema (migración 0004).
_READ = "(app_privileged() OR user_id = app_user_id())"
# Escribir: solo las propias, también para el superusuario.
_OWN = "(user_id = app_user_id())"


def _now() -> sa.TextClause:
    return sa.text("now()")


def _in_list(column: str, values: Sequence[str]) -> str:
    # Valores fijos de esta migración, no datos de nadie.
    quoted = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({quoted})"


def _enable_rls(table: str) -> None:
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    # FORCE: también aplica al dueño de la tabla, que es el usuario de la API.
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")


def _create_cases() -> None:
    op.create_table(
        "cases",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.Text(), nullable=False, server_default="open"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(_in_list("status", CASE_STATUSES), name="cases_status"),
        sa.CheckConstraint(
            f"char_length(btrim(name)) BETWEEN 1 AND {MAX_NAME_CHARS}", name="cases_name_length"
        ),
        sa.CheckConstraint(f"char_length(notes) <= {MAX_NOTES_CHARS}", name="cases_notes_length"),
    )
    # La lista de cada persona, por cursor sobre id.
    op.create_index("cases_user_id", "cases", ["user_id", "id"])


def _create_numbers() -> None:
    op.create_table(
        "case_numbers",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("case_id", sa.BigInteger(), sa.ForeignKey("cases.id"), nullable=False),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("query", sa.Text(), nullable=False),
        sa.Column("label", sa.Text(), nullable=False, server_default=""),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column(
            "automatic_lookup_id",
            sa.BigInteger(),
            sa.ForeignKey("automatic_lookups.id"),
            nullable=True,
        ),
        sa.CheckConstraint(f"query ~ '{PHONE_PATTERN}'", name="case_numbers_query_digits"),
        sa.CheckConstraint(
            f"char_length(label) <= {MAX_LABEL_CHARS}", name="case_numbers_label_length"
        ),
    )
    # Un número una sola vez por carpeta; también es el índice de sus números.
    op.create_index("case_numbers_case_query", "case_numbers", ["case_id", "query"], unique=True)
    # «¿En qué carpetas está este número?» (el botón «Agregar a caso»).
    op.create_index("case_numbers_user_query", "case_numbers", ["user_id", "query"])


def _create_links() -> None:
    op.create_table(
        "case_lookups",
        sa.Column("case_id", sa.BigInteger(), sa.ForeignKey("cases.id"), nullable=False),
        sa.Column("lookup_id", sa.BigInteger(), sa.ForeignKey("lookups.id"), nullable=False),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.PrimaryKeyConstraint("case_id", "lookup_id", name="case_lookups_pkey"),
    )
    # De la consulta a sus carpetas.
    op.create_index("case_lookups_lookup_id", "case_lookups", ["lookup_id"])


def _create_policies() -> None:
    _enable_rls("cases")
    # Sin política de DELETE: borrar es poner deleted_at.
    op.execute(f"CREATE POLICY cases_read ON cases FOR SELECT USING {_READ}")
    op.execute(f"CREATE POLICY cases_insert ON cases FOR INSERT WITH CHECK {_OWN}")
    op.execute(f"CREATE POLICY cases_update ON cases FOR UPDATE USING {_OWN} WITH CHECK {_OWN}")
    for table in ("case_numbers", "case_lookups"):
        _enable_rls(table)
        op.execute(f"CREATE POLICY {table}_read ON {table} FOR SELECT USING {_READ}")
        op.execute(f"CREATE POLICY {table}_insert ON {table} FOR INSERT WITH CHECK {_OWN}")
        op.execute(
            f"CREATE POLICY {table}_update ON {table} FOR UPDATE USING {_OWN} WITH CHECK {_OWN}"
        )
        op.execute(f"CREATE POLICY {table}_delete ON {table} FOR DELETE USING {_OWN}")


def upgrade() -> None:
    """Crea las tres tablas y sus políticas."""
    _create_cases()
    _create_numbers()
    _create_links()
    _create_policies()


def downgrade() -> None:
    """Quita todo lo de esta migración (se pierden las carpetas; las consultas no)."""
    op.drop_table("case_lookups")
    op.drop_table("case_numbers")
    op.drop_table("cases")
