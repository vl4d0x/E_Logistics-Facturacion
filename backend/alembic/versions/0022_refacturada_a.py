"""factura.refacturada_a_id: factura reemplazada por otra a otra razón social del cliente

"Refacturar a AERZEN RENTAL" timbra la nueva aunque AERZEN no haya aceptado la cancelación. La
factura vieja (en espera) deja de contar como la factura vigente del servicio, así que el único
parcial `uq_factura_servicio_vigente` la excluye.

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-09

"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0022"
down_revision: str | None = "0021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_VIGENTE = "estado IN ('timbrada', 'cancelacion_pendiente')"


def _indice(where: str) -> None:
    op.create_index(
        "uq_factura_servicio_vigente",
        "factura",
        ["servicio_id"],
        unique=True,
        postgresql_where=sa.text(where),
        sqlite_where=sa.text(where),
    )


def upgrade() -> None:
    op.add_column("factura", sa.Column("refacturada_a_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_factura_refacturada_a", "factura", "cliente", ["refacturada_a_id"], ["id"])
    op.drop_index("uq_factura_servicio_vigente", table_name="factura")
    _indice(f"{_VIGENTE} AND refacturada_a_id IS NULL")


def downgrade() -> None:
    op.drop_index("uq_factura_servicio_vigente", table_name="factura")
    _indice(_VIGENTE)
    op.drop_constraint("fk_factura_refacturada_a", "factura", type_="foreignkey")
    op.drop_column("factura", "refacturada_a_id")
