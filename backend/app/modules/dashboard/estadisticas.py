"""Estadísticas: frecuencia de facturación por cliente ("cada cuántos días les facturan").

Se cuentan **días con factura**, no facturas: dos facturas del mismo día son una sola vez que se
le facturó. La frecuencia es la **mediana** de los días entre un día facturado y el siguiente: el
promedio se infla con un solo hueco largo (con los datos reales de 2026, LESAFFRE sale "cada 10.7
días" en promedio cuando lo normal es cada 6). Solo facturas vigentes (no canceladas), de la app y
del Facturador Electrónico. Solo lectura.
"""
import statistics
import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, time
from typing import Any

from sqlmodel import Session, select

from app.core.tiempo import MX, a_hora_mx, hoy_mx
from app.modules.catalogos.models import Cliente
from app.modules.facturacion.models import EstadoFactura, Factura

_VIGENTES = (EstadoFactura.timbrada, EstadoFactura.cancelacion_pendiente)
MIN_DIAS_PARA_FRECUENCIA = 3  # con menos días facturados no hay una frecuencia fiable: "esporádico"
DIAS_INACTIVO = 90


def _estado(dias_con_factura: int, mediana: float | None, desde_ultima: int) -> str:
    """al_dia · tarde (más del doble de su frecuencia, y al menos una semana más) · inactivo
    (más de 90 días sin factura) · esporadico (muy pocas facturas para medir)."""
    if desde_ultima > DIAS_INACTIVO:
        return "inactivo"
    if dias_con_factura < MIN_DIAS_PARA_FRECUENCIA or mediana is None:
        return "esporadico"
    if desde_ultima > max(2 * mediana, mediana + 7):
        return "tarde"
    return "al_dia"


def frecuencia_por_cliente(session: Session, desde: date | None) -> dict[str, Any]:
    hoy = hoy_mx()
    stmt = select(Factura.cliente_id, Factura.fecha_emision).where(
        Factura.estado.in_(_VIGENTES), Factura.fecha_emision.is_not(None), Factura.cliente_id.is_not(None)
    )
    if desde:
        stmt = stmt.where(Factura.fecha_emision >= datetime.combine(desde, time(), tzinfo=MX).astimezone(UTC))
    dias: dict[uuid.UUID, set[date]] = defaultdict(set)
    facturas: dict[uuid.UUID, int] = defaultdict(int)
    for cliente_id, emision in session.exec(stmt).all():
        dias[cliente_id].add(a_hora_mx(emision).date())
        facturas[cliente_id] += 1

    items = []
    for cliente_id, fechas in dias.items():
        cliente = session.get(Cliente, cliente_id)
        orden = sorted(fechas)
        huecos = [(b - a).days for a, b in zip(orden, orden[1:])]
        mediana = float(statistics.median(huecos)) if huecos else None
        desde_ultima = (hoy - orden[-1]).days
        items.append(
            {
                "cliente_id": cliente_id,
                "cliente": cliente.nombre_comercial if cliente else "—",
                "facturas": facturas[cliente_id],
                "dias_con_factura": len(orden),
                "cada_dias": round(mediana, 1) if mediana is not None else None,
                "promedio_dias": round(statistics.mean(huecos), 1) if huecos else None,
                "min_dias": min(huecos) if huecos else None,
                "max_dias": max(huecos) if huecos else None,
                "primera": orden[0],
                "ultima": orden[-1],
                "dias_desde_ultima": desde_ultima,
                "estado": _estado(len(orden), mediana, desde_ultima),
            }
        )
    # Los más frecuentes primero; los que no tienen frecuencia (esporádicos), al final por última factura.
    items.sort(key=lambda i: (i["cada_dias"] is None, i["cada_dias"] or 0, -i["dias_con_factura"]))
    return {
        "desde": desde,
        "hoy": hoy,
        "items": items,
        "resumen": {
            "clientes": len(items),
            "facturados_30_dias": sum(1 for i in items if i["dias_desde_ultima"] <= 30),
            "tarde": sum(1 for i in items if i["estado"] == "tarde"),
            "inactivos": sum(1 for i in items if i["estado"] == "inactivo"),
        },
    }
