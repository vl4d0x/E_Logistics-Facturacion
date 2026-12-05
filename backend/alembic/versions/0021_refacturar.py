"""factura.refacturar_folios: folios nuevos que esperan a que se acepte la cancelación

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-04

"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0021"
down_revision: str | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("factura", sa.Column("refacturar_folios", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("factura", "refacturar_folios")
