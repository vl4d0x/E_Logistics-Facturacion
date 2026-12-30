"""carga_combustible: odómetro al cargar y tanque lleno (opcionales)

De tanque lleno a tanque lleno sale el rendimiento real (km/L) de cada unidad.

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-29

"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0023"
down_revision: str | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("carga_combustible", sa.Column("odometro_km", sa.Integer(), nullable=True))
    op.add_column("carga_combustible", sa.Column("tanque_lleno", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("carga_combustible", "tanque_lleno")
    op.drop_column("carga_combustible", "odometro_km")
