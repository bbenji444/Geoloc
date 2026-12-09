"""Créditos de consulta: el saldo de cada persona y sus solicitudes.

Revisión: 0013
Anterior: 0012
Fecha: 2026-12-07

Lo decidido está en el ADR-0010 (Benji, 07/12/2026):

- ``user_credits``: el saldo de cada persona (una fila por persona; sin fila
  es saldo 0, como alguien recién dado de alta). Nunca baja de 0
  (``CHECK``). Los superusuarios no la usan: tienen créditos ilimitados.
- ``credit_requests``: lo que pide cada persona para tener más créditos;
  un superusuario la aprueba (se suma al saldo) o la rechaza. Cantidad de 1
  a 100 000 y nota de hasta 120 caracteres, los mismos topes de la pantalla
  y del dominio (``app/domain/credits.py``).

Seguridad por filas:

- cada quien **lee** su saldo y sus solicitudes; el superusuario y el
  sistema leen todo (``app_privileged()``);
- cada quien **crea** solo sus propias solicitudes, y solo pendientes;
- **cambiar** saldos y decidir solicitudes es solo del superusuario o del
  sistema (el cobro de cada consulta lo hace el sistema).

No hace: no toca ``users`` ni ``lookups``; no le da saldo a nadie (todas las
personas empiezan en 0).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BALANCES = "user_credits"
REQUESTS = "credit_requests"
REQUEST_STATUSES = ("pending", "approved", "rejected")
# Topes de app/domain/credits.py (MAX_CREDIT_REQUEST, CREDIT_NOTE_MAX_CHARS).
MAX_REQUEST = 100_000
NOTE_MAX_CHARS = 120

_OWN_OR_PRIVILEGED = "(app_privileged() OR user_id = app_user_id())"


def _now() -> sa.TextClause:
    return sa.text("now()")


def _enable_rls(table: str) -> None:
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    # FORCE: también aplica al dueño de la tabla, que es el usuario de la API.
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")


def upgrade() -> None:
    """Crea las dos tablas, sus índices y sus políticas."""
    op.create_table(
        BALANCES,
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("balance", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.CheckConstraint("balance >= 0", name="user_credits_balance_not_negative"),
    )
    statuses = ", ".join(f"'{value}'" for value in REQUEST_STATUSES)
    op.create_table(
        REQUESTS,
        sa.Column("id", sa.BigInteger(), sa.Identity(), primary_key=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("note", sa.String(NOTE_MAX_CHARS), nullable=False, server_default=""),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decided_by", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=True),
        sa.CheckConstraint(
            f"amount BETWEEN 1 AND {MAX_REQUEST}", name="credit_requests_amount_range"
        ),
        sa.CheckConstraint(f"status IN ({statuses})", name="credit_requests_status"),
        # Pendiente = sin decidir; decidida = con fecha.
        sa.CheckConstraint(
            "(status = 'pending') = (decided_at IS NULL)", name="credit_requests_decided"
        ),
    )
    # Las de una persona, de la más nueva a la más vieja («Mis créditos»).
    op.create_index("credit_requests_user_id", REQUESTS, ["user_id", "id"])
    # Las pendientes primero en la lista de los superusuarios.
    op.create_index("credit_requests_status_id", REQUESTS, ["status", "id"])

    _enable_rls(BALANCES)
    op.execute(f"CREATE POLICY {BALANCES}_read ON {BALANCES} FOR SELECT USING {_OWN_OR_PRIVILEGED}")
    op.execute(
        f"CREATE POLICY {BALANCES}_admin ON {BALANCES} "
        "USING (app_privileged()) WITH CHECK (app_privileged())"
    )

    _enable_rls(REQUESTS)
    op.execute(f"CREATE POLICY {REQUESTS}_read ON {REQUESTS} FOR SELECT USING {_OWN_OR_PRIVILEGED}")
    op.execute(
        f"CREATE POLICY {REQUESTS}_insert_own ON {REQUESTS} FOR INSERT "
        "WITH CHECK (user_id = app_user_id() AND status = 'pending')"
    )
    op.execute(
        f"CREATE POLICY {REQUESTS}_admin ON {REQUESTS} "
        "USING (app_privileged()) WITH CHECK (app_privileged())"
    )


def downgrade() -> None:
    """Quita las dos tablas (se pierden saldos y solicitudes; nada más)."""
    op.drop_table(REQUESTS)
    op.drop_table(BALANCES)
