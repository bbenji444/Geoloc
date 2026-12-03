"""Reporte PDF por correo: a qué correos va el de cada búsqueda automática.

Revisión: 0008
Anterior: 0007
Fecha: 2026-12-02

Benji, 02/12/2026: «al igual que el monitor de noticias, simplemente nosotros
pongamos el correo o los correos a los que queremos que nos llegue el
reporte y ya». Lo guarda ``automatic_lookups.report_emails`` (vacío = a
nadie). No lleva índice: nunca se filtra por un correo, se lee junto con la
búsqueda.

La columna vive en ``automatic_lookups``, así que la cuidan sus políticas de
la migración 0005: cada quien lee y cambia las de sus búsquedas; el
superusuario y el sistema (el reloj), todas.

``case_numbers.automatic_lookup_id`` (migración 0006) no tenía índice
porque nadie filtraba por él; ahora el reloj pregunta «¿de qué carpeta es
seguimiento esta búsqueda?» en cada corrida con reporte, y se le agrega
(CLAUDE.md §6.3).

No hace: no manda correos (el reloj de la API).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# domain/report_emails.py: MAX_REPORT_EMAILS. La base lo vuelve a revisar por
# si alguien escribe sin pasar por la API.
MAX_REPORT_EMAILS = 5


def upgrade() -> None:
    """Agrega la lista de correos y el índice del seguimiento de las carpetas."""
    op.add_column(
        "automatic_lookups",
        sa.Column(
            "report_emails",
            postgresql.ARRAY(sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
    )
    op.create_check_constraint(
        "automatic_lookups_report_emails_count",
        "automatic_lookups",
        f"cardinality(report_emails) <= {MAX_REPORT_EMAILS}",
    )
    op.create_index(
        "case_numbers_automatic_lookup_id",
        "case_numbers",
        ["automatic_lookup_id"],
        postgresql_where=sa.text("automatic_lookup_id IS NOT NULL"),
    )


def downgrade() -> None:
    """Quita la lista (se pierden los correos del reporte) y el índice."""
    op.drop_index("case_numbers_automatic_lookup_id", table_name="case_numbers")
    op.drop_constraint("automatic_lookups_report_emails_count", "automatic_lookups", type_="check")
    op.drop_column("automatic_lookups", "report_emails")
