"""carga_combustible: cargas sin servicio en la app (historial importado de Excel)

El historial de gasolina empieza antes que la app y usa vehículos que no están en el catálogo, así que
esas cargas guardan sus propios datos del viaje en texto en vez de apuntar a un servicio/unidad.

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-31

"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0024"
down_revision: str | None = "0023"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TEXTOS = ("unidad_texto", "operador_texto", "cliente_texto", "destino_texto", "fuente", "nota")


def upgrade() -> None:
    op.alter_column("carga_combustible", "unidad_id", existing_type=sa.Uuid(), nullable=True)
    for c in _TEXTOS:
        op.add_column("carga_combustible", sa.Column(c, sa.String(), nullable=True))
    op.add_column("carga_combustible", sa.Column("km", sa.Float(), nullable=True))
    op.add_column("carga_combustible", sa.Column("estimado", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("carga_combustible", "estimado")
    op.drop_column("carga_combustible", "km")
    for c in reversed(_TEXTOS):
        op.drop_column("carga_combustible", c)
    op.execute("DELETE FROM carga_combustible WHERE unidad_id IS NULL")
    op.alter_column("carga_combustible", "unidad_id", existing_type=sa.Uuid(), nullable=False)
