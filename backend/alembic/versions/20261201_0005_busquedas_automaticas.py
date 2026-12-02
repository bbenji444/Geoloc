"""Búsquedas automáticas: la búsqueda, sus corridas y sus avisos por correo.

Revisión: 0005
Anterior: 0004
Fecha: 2026-12-01

Benji, 30/11/2026: «Yo como usuario puedo automatizar mis búsquedas». Lo
decidido está en el ADR-0002 y en la especificación (secciones 6 y 9.7):

- ``automatic_lookups``: qué número, a qué compañía, a qué horas y días y
  hasta cuándo. Borrar es poner ``deleted_at``: sus corridas siguen ahí.
  ``active_since`` es desde cuándo vale su horario (al crearla, cambiarla o
  volver a prenderla); el reloj no corre horas de antes.
- ``automatic_lookup_runs``: una fila por corrida programada. ``run_key``
  (búsqueda y hora) es única: es el candado contra corridas dobles si la
  API se reinicia o hay dos procesos.
- ``automatic_notices``: la bandeja de correos por mandar, con reintentos.
- ``lookups.automatic_lookup_id``: de qué búsqueda automática salió una
  consulta (``null`` = a mano). Sin llave foránea: ``lookups`` es una
  bitácora y no debe depender de que la búsqueda siga existiendo.

Seguridad por filas, como en ``lookups`` (migraciones 0001 y 0004):

- ``automatic_lookups``: cada quien lee, crea y cambia **las suyas**; el
  superusuario y el sistema, todas. Nadie la borra de verdad (sin política
  de DELETE).
- ``automatic_lookup_runs``: cada quien lee las de sus búsquedas; solo el
  sistema (el reloj) las escribe.
- ``automatic_notices``: solo el sistema; el cuerpo del correo no es algo
  que la pantalla necesite.

No hace: no corre nada ni manda correos (eso es del reloj de la API).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

LOOKUP_SOURCES = ("fuente_a", "fuente_b")
# Los de domain/automatic_lookups.py (RunStatus).
RUN_STATUSES = (
    "running",
    "found",
    "found_without_coordinates",
    "not_found",
    "source_error",
    "cancelled",
    "failed",
    "missed",
)
NOTICE_STATUSES = ("pending", "sending", "sent", "failed")
# Los topes de domain/automatic_lookups.py y domain/schedule.py: la base los
# vuelve a revisar por si alguien escribe sin pasar por la API.
MAX_NOTE_CHARS = 80
MAX_RUNS_PER_DAY = 8
PHONE_PATTERN = "^[0-9]{10}$"
# Las filas propias (migración 0004) o todas para el superusuario y el sistema.
_OWN = "(app_privileged() OR user_id = app_user_id())"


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


def _create_automatic_lookups() -> None:
    op.create_table(
        "automatic_lookups",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("query", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=False, server_default=""),
        sa.Column("times", postgresql.ARRAY(sa.SmallInteger()), nullable=False),
        sa.Column(
            "days",
            postgresql.ARRAY(sa.SmallInteger()),
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("notify_email", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column(
            "active_since", sa.DateTime(timezone=True), nullable=False, server_default=_now()
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(_in_list("source", LOOKUP_SOURCES), name="automatic_lookups_source"),
        sa.CheckConstraint(f"query ~ '{PHONE_PATTERN}'", name="automatic_lookups_query_digits"),
        sa.CheckConstraint(
            f"char_length(note) <= {MAX_NOTE_CHARS}", name="automatic_lookups_note_length"
        ),
        sa.CheckConstraint(
            f"cardinality(times) BETWEEN 1 AND {MAX_RUNS_PER_DAY}",
            name="automatic_lookups_times_count",
        ),
    )
    # La lista de cada persona y lo que el reloj revisa cada minuto.
    op.create_index("automatic_lookups_user_id", "automatic_lookups", ["user_id", "id"])
    op.create_index(
        "automatic_lookups_active",
        "automatic_lookups",
        ["ends_on"],
        postgresql_where=sa.text("is_active AND deleted_at IS NULL"),
    )


def _create_runs() -> None:
    op.create_table(
        "automatic_lookup_runs",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column(
            "automatic_lookup_id",
            sa.BigInteger(),
            sa.ForeignKey("automatic_lookups.id"),
            nullable=False,
        ),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("run_key", sa.Text(), nullable=False),
        sa.Column("slot", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="running"),
        # La consulta que hizo (las omitidas no tienen).
        sa.Column("lookup_id", sa.BigInteger(), sa.ForeignKey("lookups.id"), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(_in_list("status", RUN_STATUSES), name="automatic_lookup_runs_status"),
    )
    op.create_index("automatic_lookup_runs_key", "automatic_lookup_runs", ["run_key"], unique=True)
    op.create_index(
        "automatic_lookup_runs_lookup_slot",
        "automatic_lookup_runs",
        ["automatic_lookup_id", "slot"],
    )


def _create_notices() -> None:
    op.create_table(
        "automatic_notices",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column(
            "run_id",
            sa.BigInteger(),
            sa.ForeignKey("automatic_lookup_runs.id"),
            nullable=False,
        ),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("destination", sa.Text(), nullable=False),
        sa.Column("subject", sa.Text(), nullable=False),
        sa.Column("html_body", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "next_attempt_at", sa.DateTime(timezone=True), nullable=True, server_default=_now()
        ),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("provider_ref", sa.Text(), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.CheckConstraint(_in_list("status", NOTICE_STATUSES), name="automatic_notices_status"),
        sa.CheckConstraint("attempts >= 0", name="automatic_notices_attempts_not_negative"),
    )
    op.create_index(
        "automatic_notices_idempotency", "automatic_notices", ["idempotency_key"], unique=True
    )
    # Lo que la bandeja revisa: pendientes cuyo siguiente intento ya llegó.
    op.create_index("automatic_notices_due", "automatic_notices", ["status", "next_attempt_at"])


def _create_policies() -> None:
    _enable_rls("automatic_lookups")
    # Sin política de DELETE: borrar es poner deleted_at.
    op.execute(f"CREATE POLICY automatic_lookups_read ON automatic_lookups FOR SELECT USING {_OWN}")
    op.execute(
        f"CREATE POLICY automatic_lookups_insert ON automatic_lookups FOR INSERT WITH CHECK {_OWN}"
    )
    op.execute(
        "CREATE POLICY automatic_lookups_update ON automatic_lookups FOR UPDATE "
        f"USING {_OWN} WITH CHECK {_OWN}"
    )

    _enable_rls("automatic_lookup_runs")
    op.execute(
        f"CREATE POLICY automatic_lookup_runs_read ON automatic_lookup_runs FOR SELECT USING {_OWN}"
    )
    op.execute(
        "CREATE POLICY automatic_lookup_runs_system ON automatic_lookup_runs "
        "USING (app_privileged()) WITH CHECK (app_privileged())"
    )

    _enable_rls("automatic_notices")
    op.execute(
        "CREATE POLICY automatic_notices_system ON automatic_notices "
        "USING (app_privileged()) WITH CHECK (app_privileged())"
    )


def upgrade() -> None:
    """Crea las tres tablas, sus políticas y la columna de ``lookups``."""
    _create_automatic_lookups()
    _create_runs()
    _create_notices()
    _create_policies()
    op.add_column("lookups", sa.Column("automatic_lookup_id", sa.BigInteger(), nullable=True))
    op.create_index(
        "lookups_automatic_lookup_id",
        "lookups",
        ["automatic_lookup_id", "id"],
        postgresql_where=sa.text("automatic_lookup_id IS NOT NULL"),
    )


def downgrade() -> None:
    """Quita todo lo de esta migración (se pierden las búsquedas automáticas)."""
    op.drop_index("lookups_automatic_lookup_id", table_name="lookups")
    op.drop_column("lookups", "automatic_lookup_id")
    op.drop_table("automatic_notices")
    op.drop_table("automatic_lookup_runs")
    op.drop_table("automatic_lookups")
