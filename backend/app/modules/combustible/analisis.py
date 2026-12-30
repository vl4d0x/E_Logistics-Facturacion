"""Análisis de gasolina: rendimiento, costo por km y peso de la gasolina en lo facturado.

Lo que se carga en un viaje no es lo que ese viaje consume, así que el rendimiento se calcula por
UNIDAD Y MES (km del mes ÷ litros del mes) y el costo de cada servicio se ESTIMA repartiendo el
gasto de su unidad en ese mes según sus km. Un mes en que la unidad no tiene cargas capturadas no
se puede medir: sus km quedan fuera de los promedios (si no, el costo por km saldría más bajo de lo
real). El mes es el del servicio. Solo lectura.
"""
import uuid
from collections import defaultdict
from decimal import Decimal
from typing import Any

from sqlmodel import Session, select

from app.core.tiempo import a_hora_mx, hoy_mx
from app.modules.catalogos.models import Cliente, Lugar, Operador, Unidad
from app.modules.combustible.service import _carga_out, _por_id, filtro_servicios
from app.modules.dashboard.estadisticas import _mes, _sumar_meses
from app.modules.facturacion.models import EstadoFactura, Factura
from app.modules.operacion.models import CargaCombustible
from app.modules.servicios.models import Servicio, Viaje, ViajeMercancia


def _div(a, b, dec: int = 2) -> float | None:
    return round(float(a) / float(b), dec) if b else None


def _tramos_tanque_lleno(cargas: list[CargaCombustible]) -> list[dict]:
    """Tramos entre dos cargas a tanque lleno con odómetro: km ÷ litros que se repusieron."""
    tramos, ancla, litros = [], None, Decimal(0)
    for c in sorted(cargas, key=lambda c: (a_hora_mx(c.cargada_at).date(), c.odometro_km or 0, a_hora_mx(c.created_at))):
        litros += c.litros
        if not c.tanque_lleno or c.odometro_km is None:
            continue
        # Un odómetro que no avanza es un error de captura: no se usa, y se vuelve a empezar de ahí.
        if ancla is not None and c.odometro_km > ancla:
            tramos.append({"mes": _mes(a_hora_mx(c.cargada_at).date()), "km": c.odometro_km - ancla, "litros": litros})
        ancla, litros = c.odometro_km, Decimal(0)
    return tramos


def _resumen(filas: list[dict]) -> dict[str, Any]:
    """Suma servicios. `gasto`/`litros` son los estimados (repartidos por km), solo de lo medible."""
    med = [f for f in filas if f["costo"] is not None]
    fact = [f for f in med if f["facturado"]]
    km = sum(f["km"] for f in med)
    litros, costo = sum(f["litros_est"] for f in med), sum(f["costo"] for f in med)
    return {
        "servicios": len(filas),
        "servicios_medibles": len(med),
        "km": round(sum(f["km"] for f in filas), 1),
        "km_medibles": round(km, 1),
        "facturado_medible": round(sum(f["facturado"] for f in fact), 2),
        "gasto_estimado": round(costo, 2),
        "litros_estimados": round(litros, 2),
        "facturado": round(sum(f["facturado"] or 0 for f in filas), 2),
        "km_litro": _div(km, litros),
        "costo_km": _div(costo, km),
        "pct_facturado": _div(sum(f["costo"] for f in fact) * 100, sum(f["facturado"] for f in fact), 1),
    }


def analisis(
    session: Session, periodo: str, unidad_id: uuid.UUID | None = None, cliente_id: uuid.UUID | None = None
) -> dict[str, Any]:
    """`periodo`: "6", "12" (últimos N meses), "0" (todo) o un mes "YYYY-MM"."""
    clientes, unidades = _por_id(session, Cliente), _por_id(session, Unidad)
    operadores, lugares = _por_id(session, Operador), _por_id(session, Lugar)
    servicios = session.exec(filtro_servicios(select(Servicio)).order_by(Servicio.fecha, Servicio.numero)).all()

    viajes: dict[uuid.UUID, list[Viaje]] = defaultdict(list)
    for v in session.exec(select(Viaje).order_by(Viaje.orden)).all():
        viajes[v.servicio_id].append(v)
    peso_viaje: dict[uuid.UUID, float] = defaultdict(float)
    for viaje_id, kg in session.exec(select(ViajeMercancia.viaje_id, ViajeMercancia.peso_kg)).all():
        peso_viaje[viaje_id] += float(kg or 0)
    cargas: dict[uuid.UUID, list[CargaCombustible]] = defaultdict(list)
    for c in session.exec(select(CargaCombustible).order_by(CargaCombustible.cargada_at)).all():
        cargas[c.servicio_id].append(c)
    facturado = {
        sid: float(sub)
        for sid, sub in session.exec(
            select(Factura.servicio_id, Factura.subtotal).where(
                Factura.servicio_id.is_not(None),
                Factura.estado.in_((EstadoFactura.timbrada, EstadoFactura.cancelacion_pendiente)),
                Factura.refacturada_a_id.is_(None),
                Factura.subtotal > 1,  # las de $0.10 solo son para adelantar la Carta Porte
            )
        ).all()
    }

    # 1) Una fila por servicio y el total de cada unidad en cada mes.
    filas: list[dict] = []
    totales: dict[tuple, dict] = defaultdict(lambda: {"km": 0.0, "litros": Decimal(0), "importe": Decimal(0)})
    for s in servicios:
        vs, cs = viajes[s.id], cargas[s.id]
        km = sum(float(v.km_reportado or v.distancia_km or 0) for v in vs)
        t = totales[(s.unidad_id, _mes(s.fecha))]
        t["km"] += km
        t["litros"] += sum((c.litros for c in cs), Decimal(0))
        t["importe"] += sum((c.importe for c in cs), Decimal(0))
        filas.append(
            {
                "id": s.id, "numero": s.numero, "fecha": s.fecha, "mes": _mes(s.fecha),
                "unidad_id": s.unidad_id, "cliente_id": s.cliente_id,
                "cliente": clientes[s.cliente_id].nombre_comercial,
                "operador": operadores[s.operador_id].nombre if s.operador_id in operadores else None,
                "destinos": ", ".join(lugares[v.destino_lugar_id].nombre for v in vs if v.destino_lugar_id in lugares) or "—",
                "km": km,
                "km_reales": sum(float(v.km_reportado or 0) for v in vs),
                "peso": sum(peso_viaje[v.id] for v in vs),
                "facturado": facturado.get(s.id),
                "cargas": cs,
            }
        )
    # 2) A cada servicio le toca gasolina según sus km.
    for f in filas:
        t = totales[(f["unidad_id"], f["mes"])]
        medible = t["km"] > 0 and t["litros"] > 0 and f["km"] > 0
        f["costo"] = float(t["importe"]) * f["km"] / t["km"] if medible else None
        f["litros_est"] = float(t["litros"]) * f["km"] / t["km"] if medible else None

    # 3) Filtros. Las opciones salen de todos los datos, no de lo ya filtrado.
    hoy = hoy_mx()
    actual = _mes(hoy)
    todos_meses = sorted({f["mes"] for f in filas} | {actual})
    opciones = {
        "meses": todos_meses[::-1],
        "unidades": sorted(
            ({"id": i, "nombre": unidades[i].apodo} for i in {f["unidad_id"] for f in filas} if i in unidades),
            key=lambda x: x["nombre"],
        ),
        "clientes": sorted(
            ({"id": i, "nombre": clientes[i].nombre_comercial} for i in {f["cliente_id"] for f in filas}),
            key=lambda x: x["nombre"],
        ),
    }
    if "-" in periodo:
        desde = hasta = periodo
    else:
        n = int(periodo)
        desde = _mes(_sumar_meses(hoy.replace(day=1), 1 - n)) if n else todos_meses[0]
        hasta = max(actual, todos_meses[-1])
    filas = [
        f for f in filas
        if desde <= f["mes"] <= hasta
        and (unidad_id is None or f["unidad_id"] == unidad_id)
        and (cliente_id is None or f["cliente_id"] == cliente_id)
    ]

    def cargado(fs: list[dict]) -> dict[str, float]:
        """Lo realmente cargado en esos servicios (tickets), sin repartir."""
        cs = [c for f in fs for c in f["cargas"]]
        return {"gasto": round(float(sum(c.importe for c in cs)), 2), "litros": round(float(sum(c.litros for c in cs)), 2)}

    def agrupar(clave) -> dict:
        grupos = defaultdict(list)
        for f in filas:
            grupos[clave(f)].append(f)
        return grupos

    # 4) Resumen. Con filtro de cliente el gasto es el estimado: el ticket pudo cargarse en un
    # servicio de otro cliente.
    resumen = {**_resumen(filas), **cargado(filas)}
    if cliente_id:
        resumen["gasto"], resumen["litros"] = resumen["gasto_estimado"], resumen["litros_estimados"]
    km_total = sum(f["km"] for f in filas)
    resumen["gasto_es_estimado"] = cliente_id is not None
    resumen["pct_km_estimados"] = (
        round((km_total - sum(f["km_reales"] for f in filas)) * 100 / km_total) if km_total else None
    )
    resumen["servicios_sin_km"] = sum(1 for f in filas if not f["km"])

    # 5) Por mes
    por_mes = agrupar(lambda f: f["mes"])
    meses, m = [], desde
    while m <= hasta:
        fs = por_mes.get(m, [])
        r, c = _resumen(fs), cargado(fs)
        meses.append(
            {
                "mes": m,
                "en_curso": m == actual,
                "gasto": r["gasto_estimado"] if cliente_id else c["gasto"],
                "facturado": r["facturado"],
                "pct_facturado": r["pct_facturado"],
                "precio_litro": _div(c["gasto"], c["litros"]),
            }
        )
        a, b = int(m[:4]), int(m[5:])
        m = f"{a + b // 12:04d}-{b % 12 + 1:02d}"

    # 6) Por unidad, con su detalle y su rendimiento a tanque lleno
    cargas_unidad = defaultdict(list)
    for cs in cargas.values():
        for c in cs:
            cargas_unidad[c.unidad_id].append(c)
    por_unidad = []
    for uid, fs in agrupar(lambda f: f["unidad_id"]).items():
        tramos = [t for t in _tramos_tanque_lleno(cargas_unidad[uid]) if desde <= t["mes"] <= hasta]
        r, c = _resumen(fs), cargado(fs)
        por_unidad.append(
            {
                "unidad_id": uid,
                "unidad": unidades[uid].apodo if uid in unidades else "—",
                **r,
                "gasto": r["gasto_estimado"] if cliente_id else c["gasto"],
                "litros": r["litros_estimados"] if cliente_id else c["litros"],
                "km_litro_tanque_lleno": _div(sum(t["km"] for t in tramos), sum(t["litros"] for t in tramos)),
                "detalle": [
                    {
                        "servicio_id": f["id"], "numero": f["numero"], "fecha": f["fecha"], "cliente": f["cliente"],
                        "destinos": f["destinos"], "operador": f["operador"], "km": round(f["km"], 1) or None,
                        "costo_estimado": round(f["costo"], 2) if f["costo"] is not None else None,
                        "cargas": [_carga_out(x) for x in f["cargas"]],
                    }
                    for f in reversed(fs)
                ],
            }
        )
    por_unidad.sort(key=lambda u: -u["gasto"])

    # 7) Por cliente y por ruta (promedios por servicio)
    por_cliente = [
        {"cliente": fs[0]["cliente"], **_resumen(fs)} for fs in agrupar(lambda f: f["cliente_id"]).values()
    ]
    por_cliente.sort(key=lambda c: -c["gasto_estimado"])
    por_destino = []
    for destinos, fs in agrupar(lambda f: f["destinos"]).items():
        med = [f for f in fs if f["costo"] is not None]
        cobrados = [f["facturado"] for f in med if f["facturado"]]
        if med:
            por_destino.append(
                {
                    "destinos": destinos,
                    "servicios": len(med),
                    "km_promedio": _div(sum(f["km"] for f in med), len(med), 1),
                    "costo_promedio": _div(sum(f["costo"] for f in med), len(med)),
                    "facturado_promedio": _div(sum(cobrados), len(cobrados)),
                    "pct_facturado": _resumen(fs)["pct_facturado"],
                }
            )
    por_destino.sort(key=lambda d: (-d["servicios"], -d["costo_promedio"]))

    # 8) Carga contra rendimiento: un punto por unidad y mes
    peso = []
    for (uid, mes), fs in agrupar(lambda f: (f["unidad_id"], f["mes"])).items():
        con_peso = [f["peso"] for f in fs if f["peso"] > 0]
        rend = _resumen(fs)["km_litro"]
        if con_peso and rend:
            peso.append(
                {
                    "unidad": unidades[uid].apodo if uid in unidades else "—",
                    "mes": mes,
                    "kg_promedio": round(sum(con_peso) / len(con_peso), 1),
                    "km_litro": rend,
                }
            )

    return {
        "opciones": opciones, "resumen": resumen, "meses": meses, "unidades": por_unidad,
        "clientes": por_cliente, "destinos": por_destino, "peso": peso,
    }
