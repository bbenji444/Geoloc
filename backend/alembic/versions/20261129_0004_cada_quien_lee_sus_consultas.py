"""Cada persona puede leer sus propias consultas de ``lookups``.

Revisión: 0004
Anterior: 0003
Fecha: 2026-11-29

Benji, 29/11/2026: «permitas ver el historial de todas mis búsquedas». Hasta
aquí la bitácora solo la leían el superusuario y el sistema (migración 0001);
ahora cada quien lee **las suyas** para la pestaña «Todas» del historial. Las
de otra persona siguen sin verse, salvo para el superusuario.

- ``app_user_id()``: el id en ``users`` de quien pide (``app.username``).
  ``users`` solo la lee el superusuario, así que la función se pone
  ``app.role = system`` solo mientras busca ese id y luego regresa el valor
  de antes. No recibe parámetros: solo puede dar el id propio.
- ``lookups_read_own``: política de lectura ``user_id = app_user_id()``. Se
  suma a ``lookups_read`` (las políticas permisivas se combinan con OR).

El índice ``lookups_user_id (user_id, id)`` de la migración 0001 ya cubre la
lista por persona, paginada por cursor.

No hace: no permite cambiar ni borrar consultas (siguen sin políticas de
UPDATE ni DELETE).
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# No se usa ``SET app.role`` en la definición: PostgreSQL pide superusuario
# para fijar ahí un parámetro propio. ``set_config(…, true)`` sí lo puede
# hacer cualquiera (es lo que hace la API en cada transacción). Se regresa al
# valor de antes antes de salir; si algo falla, la transacción se aborta y el
# valor muere con ella. STABLE: da lo mismo en toda la consulta, y así el
# planificador usa el índice ``(user_id, id)``.
_USER_ID_FUNCTION = """
CREATE FUNCTION app_user_id() RETURNS bigint
LANGUAGE plpgsql STABLE
AS $$
DECLARE
    previous text := coalesce(current_setting('app.role', true), '');
    found_id bigint;
BEGIN
    IF app_username() = '' THEN
        RETURN NULL;
    END IF;
    PERFORM set_config('app.role', 'system', true);
    SELECT id INTO found_id FROM users WHERE username = app_username();
    PERFORM set_config('app.role', previous, true);
    RETURN found_id;
END
$$;
"""


def upgrade() -> None:
    """Crea ``app_user_id()`` y la política de lectura propia."""
    op.execute(_USER_ID_FUNCTION)
    op.execute(
        "CREATE POLICY lookups_read_own ON lookups FOR SELECT USING (user_id = app_user_id())"
    )


def downgrade() -> None:
    """Vuelve a que solo el superusuario y el sistema lean la bitácora."""
    op.execute("DROP POLICY lookups_read_own ON lookups")
    op.execute("DROP FUNCTION app_user_id()")
