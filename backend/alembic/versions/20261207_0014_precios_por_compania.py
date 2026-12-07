"""Precios por compañía: cuántos créditos cuesta una consulta en cada una.

Revisión: 0014
Anterior: 0013
Fecha: 2026-12-07

Benji, 07/12/2026: «editar cuánto cuesta cada consulta… cuánto va a costar
una consulta Telcel, una consulta Altán… añadir nuevas compañías por si en
el futuro yo quiero tener AT&T» (ADR-0011).

- ``credit_prices``: una fila por compañía, con su clave (``fuente_a``,
  ``fuente_b`` o la que salga del nombre de una nueva, como ``att``), su
  nombre y su precio en créditos (de 0 a 1 000, el tope de
  ``MAX_LOOKUP_COST`` en ``app/domain/credits.py``). Arranca con Telcel y
  Altán a 1, lo mismo que se cobraba antes.
- El nombre no se repite (sin importar mayúsculas): índice único.

Seguridad por filas:

- **todos leen** los precios (la pantalla dice cuánto va a costar antes de
  confirmar cada consulta);
- **cambiarlos** es solo del superusuario o del sistema (``app_privileged()``).

No hace: no cambia saldos ni consultas ya cobradas.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PRICES = "credit_prices"
# Topes de app/domain/credits.py (COMPANY_CODE_MAX_CHARS,
# COMPANY_NAME_MAX_CHARS y MAX_LOOKUP_COST).
CODE_MAX_CHARS = 40
NAME_MAX_CHARS = 40
MAX_COST = 1_000
# Lo que costaba cada consulta antes de esta migración (CREDITS_PER_LOOKUP).
STARTING_COST = 1
# Las compañías que ya consulta el servicio interno (LookupSource).
STARTING = (("fuente_a", "Telcel"), ("fuente_b", "Altán"))


def _now() -> sa.TextClause:
    return sa.text("now()")


def upgrade() -> None:
    """Crea la tabla, su índice, sus políticas y los dos precios de arranque."""
    table = op.create_table(
        PRICES,
        sa.Column("code", sa.String(CODE_MAX_CHARS), primary_key=True),
        sa.Column("name", sa.String(NAME_MAX_CHARS), nullable=False),
        sa.Column("cost", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.CheckConstraint(f"cost BETWEEN 0 AND {MAX_COST}", name="credit_prices_cost_range"),
        sa.CheckConstraint("code ~ '^[a-z0-9_]+$'", name="credit_prices_code_format"),
        sa.CheckConstraint("length(btrim(name)) > 0", name="credit_prices_name_not_blank"),
    )
    # «Telcel» y «telcel» son la misma compañía.
    op.create_index("credit_prices_name_unique", PRICES, [sa.text("lower(name)")], unique=True)

    op.execute(f"ALTER TABLE {PRICES} ENABLE ROW LEVEL SECURITY")
    # FORCE: también aplica al dueño de la tabla, que es el usuario de la API.
    op.execute(f"ALTER TABLE {PRICES} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY {PRICES}_read ON {PRICES} FOR SELECT USING (true)")
    op.execute(
        f"CREATE POLICY {PRICES}_admin ON {PRICES} "
        "USING (app_privileged()) WITH CHECK (app_privileged())"
    )

    # Con FORCE, el INSERT de arranque también pasa por las políticas; pasa
    # porque la migración no pone ``app.role`` y eso cuenta como el sistema.
    op.bulk_insert(
        table,
        [{"code": code, "name": name, "cost": STARTING_COST} for code, name in STARTING],
    )


def downgrade() -> None:
    """Quita la tabla (las consultas vuelven a costar lo de antes en el código)."""
    op.drop_table(PRICES)
