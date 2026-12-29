import io
import uuid

from openpyxl import load_workbook

from app.modules.servicios.models import EstadoFacturacion, EstadoServicio, Servicio
from tests.test_operacion import API, _auth_headers, _setup


def _carga(**extra) -> dict:
    return {"id": str(uuid.uuid4()), "fecha": "2026-10-03", "litros": "20.951", "importe": "500.52", **extra}


def test_admin_captura_gasolina_en_servicio_facturado_y_exporta(client, session, admin_user):
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    servicio = session.query(Servicio).one()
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
    servicio = session.query(Servicio).one()
    servicio.estado = EstadoServicio.cancelado
    session.add(servicio)
    session.commit()

    assert client.post(f"{API}/servicios/{servicio.id}/cargas", json=_carga(), headers=headers).status_code == 409
    assert client.get(f"{API}/combustible", headers=headers).json()["items"] == []


def test_solo_admin_y_valores_positivos(client, session, admin_user, operador_user):
    headers = _auth_headers(client, "admin@test.mx")
    _setup(client, headers)
    servicio = session.query(Servicio).one()
    url = f"{API}/servicios/{servicio.id}/cargas"
    assert client.post(url, json=_carga(litros="0"), headers=headers).status_code == 422
    op = _auth_headers(client, "operador@test.mx")
    assert client.get(f"{API}/combustible", headers=op).status_code == 403
