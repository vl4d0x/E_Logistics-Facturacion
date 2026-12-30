import io
import uuid
from datetime import date

from openpyxl import load_workbook
from sqlmodel import select

from app.modules.facturacion.models import EstadoFactura, Factura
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
                uso_cfdi="G03", subtotal=3000, iva_trasladado=480, total=3480, saldo_insoluto=3480)
    )
    session.commit()
    # Todo se cargó en `a`, pero 3/4 partes son de `b`.
    client.post(f"{API}/servicios/{a.id}/cargas", json=_carga(fecha="2026-11-03", litros="40", importe="1000"), headers=headers)

    d = client.get(f"{API}/combustible/analisis?periodo=0", headers=headers).json()
    r = d["resumen"]
    assert (r["gasto"], r["litros"], r["km_litro"], r["costo_km"]) == (1000, 40, 10, 2.5)
    assert r["pct_facturado"] == 25  # 750 de 3000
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
