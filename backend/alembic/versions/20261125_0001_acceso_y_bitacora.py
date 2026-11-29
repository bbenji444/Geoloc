"""Esquema inicial: acceso con llave (copiado del monitor) y bitácora de consultas.

Revisión: 0001
Anterior: ninguna
Fecha: 2026-11-25

Crea de una vez, en el estado en que las dejó el monitor de noticias con sus
migraciones 0006 y 0038 a 0044 (tomado de su base con ``pg_dump --schema-only``
el 25/11/2026), las tablas que usan las piezas de acceso copiadas
(docs/piezas-del-monitor.md):

- ``users``: personas, con su rol (``superuser`` o ``user``);
- ``access_keys``: solo la huella HMAC de cada llave ``orc_live_…``;
- ``auth_settings``: una sola fila con los ajustes de entrada;
- ``audit_log``: bitácora de accesos y cambios (quién, qué, cuándo, IP).

Y la tabla propia del módulo:

- ``lookups``: una fila por consulta al servicio interno (especificación,
  sección 6). Solo se escribe; nadie la puede cambiar ni borrar desde la API.

Seguridad por filas, igual que el monitor (su ADR-0042): cada transacción de
la API dice quién pide (``app.role``, ``app.username``, ver
``adapters/persistence/access_scope.py``). ``users`` y ``access_keys`` solo las
ven el superusuario y el sistema. ``lookups`` la escribe cualquiera que haya
entrado, pero solo la leen el superusuario y el sistema.

No hace: no crea extensiones (el módulo no las usa).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Superusuario inicial, el mismo que siembra el monitor (su migración 0038) y
# el DEV_USER por defecto: en la PC todo queda a nombre de Benji.
SUPERUSER = "benji"
SUPERUSER_NAME = "Benjamin"

# Estados de una consulta (especificación, sección 6).
LOOKUP_STATUSES = ("found", "found_without_coordinates", "not_found", "invalid", "source_error")
# Fuentes del servicio interno (especificación, sección 7.1).
LOOKUP_SOURCES = ("a", "b")

# Funciones de la seguridad por filas, iguales a las de la migración 0039 del
# monitor: sin variable (Alembic, comandos de consola) cuenta como sistema.
_RLS_FUNCTIONS = """
CREATE FUNCTION app_privileged() RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce(current_setting('app.role', true), '') IN ('', 'system', 'superuser')
$$;
CREATE FUNCTION app_username() RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce(current_setting('app.username', true), '')
$$;
"""


def _now() -> sa.TextClause:
    return sa.text("now()")


def _in_list(column: str, values: Sequence[str]) -> str:
    # Valores fijos de esta migración, no datos de nadie.
    quoted = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({quoted})"


def _create_access_tables() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("username", sa.Text(), nullable=False),
        sa.Column("display_name", sa.Text(), nullable=False),
        sa.Column("email", sa.Text(), nullable=True),
        sa.Column("role", sa.Text(), nullable=False, server_default="user"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_by", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("password_hash", sa.Text(), nullable=True),
        sa.Column("must_change_password", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("totp_secret", sa.Text(), nullable=True),
        sa.Column("totp_enrolled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("totp_last_counter", sa.BigInteger(), nullable=True),
        sa.Column("failed_logins", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("password_changed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("role IN ('superuser', 'user')", name="users_role"),
        sa.CheckConstraint("btrim(username) <> ''", name="users_username_not_blank"),
    )
    op.create_index("users_username", "users", ["username"], unique=True)

    op.create_table(
        "access_keys",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column(
            "user_id",
            sa.BigInteger(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("key_prefix", sa.Text(), nullable=False),
        sa.Column("key_hash", sa.Text(), nullable=False),
        sa.Column("label", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_by", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_ip", postgresql.INET(), nullable=True),
        sa.Column("is_api_key", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index("access_keys_prefix", "access_keys", ["key_prefix"], unique=True)
    op.create_index("access_keys_user", "access_keys", ["user_id"])
    # La llave de API vigente de cada persona (una sola, ADR-0124 del monitor).
    op.create_index(
        "access_keys_api_key_active",
        "access_keys",
        ["user_id"],
        postgresql_where=sa.text("is_api_key AND revoked_at IS NULL"),
    )

    op.create_table(
        "auth_settings",
        sa.Column("id", sa.SmallInteger(), primary_key=True, server_default="1"),
        sa.Column("totp_required", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.Column("updated_by", sa.Text(), nullable=True),
        sa.CheckConstraint("id = 1", name="auth_settings_single_row"),
    )

    op.create_table(
        "audit_log",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("entity_type", sa.Text(), nullable=False),
        sa.Column("entity_id", sa.Text(), nullable=False),
        sa.Column(
            "payload",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("ip", postgresql.INET(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
    )
    op.create_index("audit_log_action", "audit_log", ["action", "created_at"])
    op.create_index("audit_log_created_id", "audit_log", ["created_at", "id"])
    op.create_index("audit_log_entity", "audit_log", ["entity_type", "entity_id", "created_at"])
    op.create_index("audit_log_user_created", "audit_log", ["user_id", "created_at"])


def _create_lookups() -> None:
    # Solo created_at: es una bitácora y una fila no cambia después de escribirse.
    op.create_table(
        "lookups",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("query", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        # La ubicación normalizada que vio el analista (decisión pendiente,
        # especificación, sección 15, pregunta 3).
        sa.Column("result", postgresql.JSONB(), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=False),
        sa.Column("via_gateway", sa.Boolean(), nullable=False),
        sa.Column("client_ip", postgresql.INET(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=_now()),
        sa.CheckConstraint(_in_list("source", LOOKUP_SOURCES), name="lookups_source"),
        sa.CheckConstraint(_in_list("status", LOOKUP_STATUSES), name="lookups_status"),
        sa.CheckConstraint("btrim(query) <> ''", name="lookups_query_not_blank"),
        sa.CheckConstraint("duration_ms >= 0", name="lookups_duration_not_negative"),
    )
    # Filtros de la bitácora en «Accesos» (H6), con el id para paginar por cursor.
    op.create_index("lookups_user_id", "lookups", ["user_id", "id"])
    op.create_index("lookups_source_id", "lookups", ["source", "id"])
    op.create_index("lookups_status_id", "lookups", ["status", "id"])
    op.create_index("lookups_created_at", "lookups", ["created_at"])


def _enable_rls(table: str) -> None:
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    # FORCE: también aplica al dueño de la tabla, que es el usuario de la API.
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")


def upgrade() -> None:
    """Crea las tablas, la seguridad por filas y el superusuario inicial."""
    _create_access_tables()
    _create_lookups()
    op.execute(_RLS_FUNCTIONS)
    for table in ("users", "access_keys"):
        _enable_rls(table)
        op.execute(
            f"CREATE POLICY {table}_admin ON {table} "
            "USING (app_privileged()) WITH CHECK (app_privileged())"
        )
    _enable_rls("lookups")
    # Sin políticas de UPDATE ni DELETE: con RLS forzada, nadie puede
    # cambiar ni borrar una consulta ya registrada.
    op.execute("CREATE POLICY lookups_read ON lookups FOR SELECT USING (app_privileged())")
    op.execute("CREATE POLICY lookups_write ON lookups FOR INSERT WITH CHECK (true)")

    op.execute("INSERT INTO auth_settings (id, totp_required) VALUES (1, false)")
    op.execute(
        sa.text(
            "INSERT INTO users (username, display_name, role, created_by) "
            "VALUES (:u, :name, 'superuser', 'migracion-0001')"
        ).bindparams(u=SUPERUSER, name=SUPERUSER_NAME)
    )


def downgrade() -> None:
    """Borra todo lo que crea esta migración."""
    op.drop_table("lookups")
    op.drop_table("audit_log")
    op.drop_table("auth_settings")
    op.drop_table("access_keys")
    op.drop_table("users")
    op.execute("DROP FUNCTION app_username()")
    op.execute("DROP FUNCTION app_privileged()")
