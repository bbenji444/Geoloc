"""Ficha del equipo por IMEI: la lista TAC y las fichas guardadas.

Revisión: 0007
Anterior: 0006 (carpetas de casos; las dos ramas se juntaron en la F7)
Fecha: 2026-12-01

Benji, 01/12/2026: al tocar el IMEI de una ficha se ve la foto del equipo y
sus características, sacadas de internet gratis (ADR-0004).

- ``device_tac_lists``: un solo renglón con cuándo se cargó la lista TAC y
  cuántos TAC trae (para saber si ya es vieja).
- ``device_tacs``: la lista pública de TAC (marca y modelo de unos 275 000
  TAC), para no preguntar a internet por un TAC.
- ``device_profiles``: la ficha armada de cada TAC, con su foto (``image``,
  bytes) para que la sirva nuestra API y el navegador nunca pida nada a
  otros sitios.

Ninguna tabla guarda un IMEI ni a quién se consultó: solo el TAC, que es el
mismo para millones de equipos. Por eso no llevan seguridad por filas: todo
el que entra ve el mismo catálogo.

No hace: no carga la lista (la API la baja la primera vez que se necesita y
la refresca cada mes).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# domain/devices.py: TAC_LENGTH.
TAC_PATTERN = "^[0-9]{8}$"
# El único renglón de device_tac_lists.
SINGLE_ROW_ID = 1


def _now() -> sa.TextClause:
    return sa.text("now()")


def upgrade() -> None:
    """Crea las tres tablas."""
    op.create_table(
        "device_tac_lists",
        sa.Column("id", sa.SmallInteger(), primary_key=True),
        sa.Column("loaded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("entries", sa.Integer(), nullable=False),
        sa.CheckConstraint(f"id = {SINGLE_ROW_ID}", name="device_tac_lists_single_row"),
    )
    op.create_table(
        "device_tacs",
        # La llave primaria ya es el índice por el que se busca.
        sa.Column("tac", sa.Text(), primary_key=True),
        sa.Column("brand", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("model_code", sa.Text(), nullable=True),
        sa.Column("year", sa.SmallInteger(), nullable=True),
        sa.Column("variant", sa.Text(), nullable=True),
        sa.CheckConstraint(f"tac ~ '{TAC_PATTERN}'", name="device_tacs_tac_digits"),
    )
    op.create_table(
        "device_profiles",
        sa.Column("id", sa.BigInteger(), sa.Identity(), primary_key=True),
        sa.Column("tac", sa.Text(), nullable=False),
        sa.Column("found", sa.Boolean(), nullable=False),
        sa.Column("brand", sa.Text(), nullable=True),
        sa.Column("name", sa.Text(), nullable=True),
        sa.Column("model_code", sa.Text(), nullable=True),
        sa.Column("year", sa.SmallInteger(), nullable=True),
        sa.Column("variant", sa.Text(), nullable=True),
        sa.Column(
            "sections", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")
        ),
        sa.Column(
            "sources", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")
        ),
        sa.Column("image", sa.LargeBinary(), nullable=True),
        sa.Column("image_type", sa.Text(), nullable=True),
        sa.Column("image_credit", postgresql.JSONB(), nullable=True),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.CheckConstraint(f"tac ~ '{TAC_PATTERN}'", name="device_profiles_tac_digits"),
        sa.CheckConstraint(
            "(image IS NULL) = (image_type IS NULL)", name="device_profiles_image_with_type"
        ),
    )
    # Se busca la ficha por TAC (y hay una sola por TAC).
    op.create_index("device_profiles_tac", "device_profiles", ["tac"], unique=True)


def downgrade() -> None:
    """Quita las tablas (se pierden la lista y las fichas; se vuelven a bajar solas)."""
    op.drop_index("device_profiles_tac", table_name="device_profiles")
    op.drop_table("device_profiles")
    op.drop_table("device_tacs")
    op.drop_table("device_tac_lists")
