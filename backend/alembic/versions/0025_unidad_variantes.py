"""unidad.variantes y servicio.unidad_variante: qué camioneta fue, para estadísticas

Las RAM comparten los mismos datos en el catálogo (una sola unidad). `variantes` son los nombres que
se pueden elegir al registrar y `unidad_variante` guarda cuál se usó. NO es un dato fiscal: la
Carta Porte sigue usando los datos de la unidad.

También quita tres cargas de gasolina que Vlad confirmó como el mismo ticket anotado dos veces.

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-31

"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0025"
down_revision: str | None = "0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_RAM = "69BD7K"
_AMARILLA, _BLANCA = "RAM AMARILLA", "RAM BLANCA"
# Cotejado con el Excel de gastos (misma fecha, cliente y operador o destino). Los demás servicios de
# RAM se quedan sin especificar.
_SERVICIOS = {
    _AMARILLA: (55, 87, 99, 107, 112, 126, 134, 138, 141, 143, 149, 155, 164, 170),
    _BLANCA: (71, 102, 117, 131, 144, 159, 165, 168),
}
_REPETIDAS = (("NOV-26 fila 16", "1871.91"), ("DIC-26 fila 18", "862.33"), ("DIC-26 fila 130", "6977.63"))


def upgrade() -> None:
    op.add_column("unidad", sa.Column("variantes", sa.JSON(), nullable=True))
    op.add_column("servicio", sa.Column("unidad_variante", sa.String(), nullable=True))
    con = op.get_bind()
    unidad = sa.table("unidad", sa.column("placa"), sa.column("variantes", sa.JSON()))
    con.execute(unidad.update().where(unidad.c.placa == _RAM).values(variantes=[_AMARILLA, _BLANCA]))
    for variante, numeros in _SERVICIOS.items():
        for n in numeros:
            con.execute(
                sa.text(
                    "UPDATE servicio SET unidad_variante = :v WHERE numero = :n "
                    "AND unidad_id IN (SELECT id FROM unidad WHERE placa = :p)"
                ),
                {"v": variante, "n": n, "p": _RAM},
            )
    for fila, importe in _REPETIDAS:
        con.execute(
            sa.text("DELETE FROM carga_combustible WHERE fuente = :f AND importe = CAST(:i AS NUMERIC)"),
            {"f": f"GASTOS ELOG. 2026 · {fila}", "i": importe},
        )


def downgrade() -> None:
    op.drop_column("servicio", "unidad_variante")
    op.drop_column("unidad", "variantes")
