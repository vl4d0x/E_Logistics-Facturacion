"""Estadísticas: facturas por mes contra monto facturado ("si suben los viajes pero no el dinero, se
cobra menos por viaje"). Monto = subtotal (sin IVA: el IVA y la retención cambian por cliente).
Solo facturas vigentes con monto (sin canceladas ni la vieja de una refacturada a otra razón social),
de la app y del Facturador. No considera km ni unidades. Solo lectura.
"""
from datetime import UTC, date, datetime, time
from decimal import Decimal
from typing import Any

from sqlmodel import Session, select

from app.core.tiempo import MX, a_hora_mx, hoy_mx
from app.modules.facturacion.models import EstadoFactura, Factura

_CENTAVO = Decimal("0.01")


def _mes(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def _sumar_meses(d: date, n: int) -> date:
    total = d.year * 12 + d.month - 1 + n
    return date(total // 12, total % 12 + 1, 1)


def facturas_que_cuentan() -> tuple:
    """Condiciones de lo que cuenta como facturado: vigentes con monto, de la app y del Facturador."""
    return (
        Factura.estado.in_((EstadoFactura.timbrada, EstadoFactura.cancelacion_pendiente)),
        ~((Factura.estado == EstadoFactura.cancelacion_pendiente) & Factura.refacturada_a_id.is_not(None)),
        Factura.fecha_emision.is_not(None),
        Factura.subtotal > 0,
    )


def facturas_por_mes(session: Session, meses: int | None) -> dict[str, Any]:
    """`meses`: los últimos N meses contando el actual; None = desde la primera factura."""
    hoy = hoy_mx()
    actual = date(hoy.year, hoy.month, 1)
    stmt = select(Factura.fecha_emision, Factura.subtotal).where(*facturas_que_cuentan())
    inicio = _sumar_meses(actual, -(meses - 1)) if meses else None
    if inicio:
        stmt = stmt.where(Factura.fecha_emision >= datetime.combine(inicio, time(), tzinfo=MX).astimezone(UTC))
    por_mes: dict[str, list] = {}
    for emision, subtotal in session.exec(stmt).all():
        clave = _mes(a_hora_mx(emision).date())
        fila = por_mes.setdefault(clave, [0, Decimal(0)])
        fila[0] += 1
        fila[1] += subtotal
    if inicio is None:
        primero = min(por_mes) if por_mes else _mes(actual)
        inicio = date(int(primero[:4]), int(primero[5:]), 1)

    items = []
    d = inicio
    while d <= actual:
        n, monto = por_mes.get(_mes(d), [0, Decimal(0)])
        items.append(
            {
                "mes": _mes(d),
                "facturas": n,
                "facturado": str(monto.quantize(_CENTAVO)),
                "promedio": str((monto / n).quantize(_CENTAVO)) if n else None,
                "en_curso": d == actual,
            }
        )
        d = _sumar_meses(d, 1)

    completos = [i for i in items if not i["en_curso"]]
    n_total = sum(i["facturas"] for i in completos)
    monto_total = sum((Decimal(i["facturado"]) for i in completos), Decimal(0))
    return {
        "items": items,
        # Promedio del periodo (sin el mes en curso): total facturado / total de facturas.
        "promedio_periodo": str((monto_total / n_total).quantize(_CENTAVO)) if n_total else None,
        "facturas_promedio_mes": round(n_total / len(completos), 1) if completos else None,
        "facturado_promedio_mes": str((monto_total / len(completos)).quantize(_CENTAVO)) if completos else None,
    }
