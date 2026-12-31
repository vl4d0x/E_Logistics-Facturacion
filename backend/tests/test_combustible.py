import io
import uuid
from datetime import UTC, date, datetime

from openpyxl import load_workbook
from sqlmodel import select

from app.modules.facturacion.models import EstadoFactura, Factura
from app.modules.operacion.models import CargaCombustible
from app.modules.servicios.models import EstadoFacturacion, EstadoServicio, Servicio, Viaje
from tests.test_operacion import API, _auth_headers, _setup


def _carga(**extra) -> dict:
    return {"id": str(uuid.uuid4()), "fecha": "2026-10-03", "litros": "20.951", "importe": "500.52", **extra}


def test_admin_captura_gasolina_en_servicio_facturado_y_exporta(client, session, admin_user):
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    servicio = session.exec(select(Servicio)).one()
    servicio.estado = EstadoServicio.terminado
    servicio.estado_facturacion = EstadoFacturacion.facturado
    session.add(servicio)
    session.commit()

    body = _carga()
    url = f"{API}/servicios/{servicio.id}/cargas"
    r = client.post(url, json=body, headers=headers)
    assert r.status_code == 201, r.text
    assert float(r.json()["precio_litro"]) == 23.89
    assert float(r.json()["litros"]) == 20.951
    assert client.post(url, json=body, headers=headers).status_code == 201  # doble clic

    items = client.get(f"{API}/combustible", headers=headers).json()["items"]
    assert len(items[0]["cargas"]) == 1
    assert items[0]["cargas"][0]["fecha"] == "2026-10-03"

    x = client.get(f"{API}/export/combustible.xlsx", headers=headers)
    filas = list(load_workbook(io.BytesIO(x.content)).active.values)
    assert len(filas) == 2 and filas[1][8] == 20.951 and filas[1][10] == 500.52

    assert client.delete(f"{API}/cargas/{body['id']}", headers=headers).status_code == 204


def test_cancelados_no_aceptan_ni_aparecen(client, session, admin_user):
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    servicio = session.exec(select(Servicio)).one()
    servicio.estado = EstadoServicio.cancelado
    session.add(servicio)
    session.commit()

    assert client.post(f"{API}/servicios/{servicio.id}/cargas", json=_carga(), headers=headers).status_code == 409
    assert client.get(f"{API}/combustible", headers=headers).json()["items"] == []


def test_solo_admin_y_valores_positivos(client, session, admin_user, operador_user):
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    servicio = session.exec(select(Servicio)).one()
    url = f"{API}/servicios/{servicio.id}/cargas"
    assert client.post(url, json=_carga(litros="0"), headers=headers).status_code == 422
    op = _auth_headers(client, "operador@test.mx")
    assert client.get(f"{API}/combustible", headers=op).status_code == 403


def _otro_servicio(session, base: Servicio, numero: int, fecha: date, km: float, **extra) -> Servicio:
    s = Servicio(
        numero=numero, cliente_id=extra.get("cliente_id", base.cliente_id), unidad_id=base.unidad_id,
        operador_id=base.operador_id, fecha=fecha, estado=EstadoServicio.terminado,
    )
    session.add(s)
    session.commit()
    session.add(Viaje(servicio_id=s.id, orden=1, tipo="entrega", fecha=fecha, km_reportado=km))
    session.commit()
    return s


def test_analisis_reparte_por_km_y_excluye_meses_sin_cargas(client, session, admin_user):
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    base = session.exec(select(Servicio)).one()  # 2026-10, sin km
    a = _otro_servicio(session, base, 101, date(2026, 11, 3), 100)
    b = _otro_servicio(session, base, 102, date(2026, 11, 10), 300)
    _otro_servicio(session, base, 103, date(2026, 9, 1), 999)  # mes sin cargas: no cuenta
    session.add(
        Factura(servicio_id=b.id, cliente_id=b.cliente_id, estado=EstadoFactura.timbrada, metodo_pago="PPD",
                uso_cfdi="G03", fecha_emision=datetime(2026, 11, 10, 18, tzinfo=UTC), subtotal=3000, iva_trasladado=480, total=3480, saldo_insoluto=3480)
    )
    session.commit()
    # Todo se cargó en `a`, pero 3/4 partes son de `b`.
    client.post(f"{API}/servicios/{a.id}/cargas", json=_carga(fecha="2026-11-03", litros="40", importe="1000"), headers=headers)

    d = client.get(f"{API}/combustible/analisis?periodo=0", headers=headers).json()
    r = d["resumen"]
    assert (r["gasto"], r["litros"], r["km_litro"], r["costo_km"]) == (1000, 40, 10, 2.5)
    assert r["pct_facturado"] == 33.3  # toda la gasolina del mes (1000) entre todo lo facturado (3000)
    # Flete contra gasolina: solo el servicio facturado, con la gasolina que le toca.
    [u] = d["comparar"]["unidades"]
    assert (u["cobrado"], u["gasolina"], u["servicios"]) == (3000, 750, 1)
    assert [(m["mes"], m["cobrado"]) for m in u["meses"] if m["cobrado"]] == [("2026-11", 3000)]
    por_unidad = client.get(
        f"{API}/combustible/analisis", params={"periodo": "0", "unidad": d["unidades"][0]["unidad"]}, headers=headers
    ).json()["resumen"]
    assert por_unidad["pct_facturado"] == 25  # solo el servicio facturado: 750 de 3000
    assert (r["servicios"], r["servicios_medibles"], r["servicios_sin_km"]) == (4, 2, 1)
    assert [m["mes"] for m in d["meses"]][:3] == ["2026-09", "2026-10", "2026-11"]
    assert d["unidades"][0]["km_medibles"] == 400 and d["clientes"][0]["facturado_medible"] == 3000
    detalle = {x["numero"]: x["costo_estimado"] for x in d["unidades"][0]["detalle"]}
    assert detalle[101] == 250 and detalle[102] == 750 and detalle[103] is None

    sep = client.get(f"{API}/combustible/analisis?periodo=2026-09", headers=headers).json()["resumen"]
    assert sep["gasto"] == 0 and sep["costo_km"] is None
    assert client.get(f"{API}/combustible/analisis?periodo=x", headers=headers).status_code == 422


def test_tanque_lleno_y_edicion(client, session, admin_user):
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    s = session.exec(select(Servicio)).one()
    url = f"{API}/servicios/{s.id}/cargas"
    client.post(url, json=_carga(fecha="2026-10-01", odometro_km=1000, tanque_lleno=True), headers=headers)
    client.post(url, json=_carga(fecha="2026-10-02", litros="10", importe="240"), headers=headers)
    c = _carga(fecha="2026-10-03", litros="20", importe="480")
    client.post(url, json=c, headers=headers)
    r = client.put(
        f"{API}/combustible/cargas/{c['id']}",
        json={"fecha": "2026-10-03", "litros": "30", "importe": "750", "odometro_km": 1400, "tanque_lleno": True},
        headers=headers,
    )
    assert r.status_code == 200 and float(r.json()["precio_litro"]) == 25
    u = client.get(f"{API}/combustible/analisis?periodo=0", headers=headers).json()["unidades"][0]
    assert u["km_litro_tanque_lleno"] == 10  # 400 km / (10 + 30) L


def test_cargas_sin_servicio(client, session, admin_user):
    """Historial de Excel: viajes que no existen en la app y vehículos fuera del catálogo."""
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    comun = {"cargada_at": datetime(2026, 3, 3, 18, tzinfo=UTC), "precio_litro": 25, "unidad_texto": "KICKS",
             "cliente_texto": "LESAFFRE", "fuente": "x"}
    con_km = CargaCombustible(id=uuid.uuid4(), litros=10, importe=250, km=120, destino_texto="Aeropuerto", **comun)
    sin_km = CargaCombustible(id=uuid.uuid4(), litros=40, importe=1000, estimado=True, nota="n", **comun)
    session.add_all([con_km, sin_km])
    session.commit()

    sueltas = [i for i in client.get(f"{API}/combustible", headers=headers).json()["items"] if not i["servicio_id"]]
    assert len(sueltas) == 2 and sueltas[0]["unidad"] == "KICKS"
    d = client.get(f"{API}/combustible/analisis?periodo=2026-03&unidad=KICKS&cliente=LESAFFRE", headers=headers).json()
    assert (d["resumen"]["km_litro"], d["resumen"]["servicios_sin_km"]) == (12, 1)  # la carga sin km no baja el rendimiento
    todo = client.get(f"{API}/combustible/analisis?periodo=2026-03", headers=headers).json()
    assert todo["resumen"]["gasto"] == 1250 and "KICKS" in todo["opciones"]["unidades"]
    r = client.put(
        f"{API}/combustible/cargas/{sin_km.id}", json={"fecha": "2026-03-03", "litros": "41", "importe": "1000"}, headers=headers
    )
    assert r.json()["estimado"] is False and r.json()["nota"] is None
    assert client.get(f"{API}/export/combustible.xlsx", headers=headers).status_code == 200


def test_km_del_excel_sobre_distancia_capturada(client, session, admin_user):
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    s = session.exec(select(Servicio)).one()
    for v in session.exec(select(Viaje)).all():
        v.distancia_km = 35
        session.add(v)
    session.add(CargaCombustible(id=uuid.uuid4(), servicio_id=s.id, unidad_id=s.unidad_id, litros=10, importe=240,
                                 precio_litro=24, km=150, cargada_at=datetime(2026, 10, 3, 18, tzinfo=UTC)))
    session.commit()
    assert client.get(f"{API}/combustible", headers=headers).json()["items"][0]["km"] == 150


def test_facturado_incluye_lo_importado_del_facturador(client, session, admin_user):
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    base = session.exec(select(Servicio)).one()
    nombre = client.get(f"{API}/servicios/{base.id}", headers=headers).json()["cliente"]["nombre_comercial"]

    def factura(mes: int, subtotal: int, **extra) -> Factura:
        datos = {"origen": "facturador", "cliente_id": base.cliente_id, "estado": EstadoFactura.timbrada, "metodo_pago": "PPD",
                 "uso_cfdi": "G03", "subtotal": subtotal, "iva_trasladado": 0, "total": subtotal, "saldo_insoluto": 0,
                 "fecha_emision": datetime(2026, mes, 10, 18, tzinfo=UTC)}
        return Factura(**{**datos, **extra})

    comun = {"precio_litro": 25, "unidad_texto": "RAM AMARILLA", "cliente_texto": nombre.upper()}
    session.add_all(
        [
            factura(3, 4000),
            factura(3, 6000, cliente_id=None, receptor_nombre="OTRO"),
            factura(3, 9000, estado=EstadoFactura.cancelada),
            factura(4, 5000),  # mes sin gasolina: se ve, pero no baja el porcentaje
            CargaCombustible(id=uuid.uuid4(), litros=20, importe=500, km=100, cargada_at=datetime(2026, 3, 5, 18, tzinfo=UTC), **comun),
            # Sin km: no entra al rendimiento, pero sí al gasto del cliente.
            CargaCombustible(id=uuid.uuid4(), litros=20, importe=500, cargada_at=datetime(2026, 3, 6, 18, tzinfo=UTC), **comun),
        ]
    )
    session.commit()

    url = f"{API}/combustible/analisis?periodo=0"
    d = client.get(url, headers=headers).json()
    meses = {m["mes"]: m for m in d["meses"]}
    assert (meses["2026-03"]["facturado"], meses["2026-03"]["facturas"], meses["2026-03"]["pct_facturado"]) == (10000, 2, 10)
    assert meses["2026-04"]["facturado"] == 5000 and meses["2026-04"]["pct_facturado"] is None
    assert (d["resumen"]["facturado"], d["resumen"]["pct_facturado"]) == (15000, 10)
    c = next(c for c in d["clientes"] if c["cliente"] == nombre)
    assert (c["gasto_estimado"], c["facturado"], c["pct_facturado"], c["km_litro"]) == (1000, 4000, 25, 5)
    # Coincide con Estadísticas → Facturación.
    est = client.get(f"{API}/dashboard/estadisticas/facturas-por-mes?meses=0", headers=headers).json()["items"]
    assert {i["mes"]: float(i["facturado"]) for i in est if i["facturas"]} == {"2026-03": 10000, "2026-04": 5000}

    rel = {x["nombre"]: x for x in d["comparar"]["clientes"]}
    # El total deja fuera abril (sin gasolina), pero su mes sí se ve en la línea.
    assert (rel[nombre]["cobrado"], rel[nombre]["gasolina"], rel[nombre]["servicios"]) == (4000, 1000, 1)
    assert next(m for m in rel[nombre]["meses"] if m["mes"] == "2026-04")["cobrado"] == 5000
    assert (rel["OTRO"]["cobrado"], rel["OTRO"]["gasolina"]) == (6000, 0)
    assert d["comparar"]["unidades"] == []
    r = client.get(url, params={"periodo": "0", "cliente": nombre}, headers=headers).json()
    assert r["resumen"]["facturado"] == 9000 and r["resumen"]["gasto"] == 1000
    # Por unidad no se puede saber: solo cuenta lo ligado a un servicio.
    u = client.get(url, params={"periodo": "0", "unidad": "RAM AMARILLA"}, headers=headers).json()
    assert u["resumen"]["facturado"] == 0 and u["resumen"]["pct_facturado"] is None
