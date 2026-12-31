"""Unidad con variantes: la RAM amarilla y la blanca comparten datos fiscales; se guarda cuál se usó."""
from sqlmodel import select

from app.modules.catalogos.models import Unidad
from app.modules.registro_excel.service import _variante_de
from app.modules.servicios.models import EstadoFacturacion, EstadoServicio, Servicio
from tests.test_operacion import API, _auth_headers, _setup

RAMS = ["RAM AMARILLA", "RAM BLANCA"]


def _preparar(client, session):
    h = _auth_headers(client, "admin@test.mx")
    _setup(client, h)
    s = session.exec(select(Servicio)).one()
    r = client.patch(f"{API}/catalogos/unidades/{s.unidad_id}", json={"apodo": "RAM", "variantes": RAMS}, headers=h)
    assert r.status_code == 200 and r.json()["variantes"] == RAMS
    return h, s


def test_se_elige_al_registrar_y_aparece_en_listas_y_estadisticas(client, session, admin_user):
    h, s = _preparar(client, session)
    viajes = client.get(f"{API}/servicios/{s.id}", headers=h).json()["viajes"]
    body = {
        "cliente_id": str(s.cliente_id), "unidad_id": str(s.unidad_id), "operador_id": str(s.operador_id),
        "fecha": "2026-10-05", "unidad_variante": "RAM BLANCA",
        "viajes": [{"tipo": "recoleccion", "origen_lugar_id": viajes[0]["origen"]["id"]},
                   {"tipo": "entrega", "destino_lugar_id": viajes[1]["destino"]["id"]}],
    }
    r = client.post(f"{API}/servicios", json=body, headers=h)
    assert r.status_code in (200, 201), r.text
    assert r.json()["unidad"]["apodo"] == "RAM" and r.json()["unidad"]["variante"] == "RAM BLANCA"
    apodos = {i["unidad_apodo"] for i in client.get(f"{API}/servicios", headers=h).json()["items"]}
    assert apodos == {"RAM", "RAM BLANCA"}
    unidades = {i["unidad"] for i in client.get(f"{API}/combustible", headers=h).json()["items"]}
    assert "RAM BLANCA" in unidades
    assert client.post(f"{API}/servicios", json={**body, "unidad_variante": "RAM VERDE"}, headers=h).status_code == 422


def test_se_puede_cambiar_en_un_servicio_facturado(client, session, admin_user):
    h, s = _preparar(client, session)
    s.estado, s.estado_facturacion = EstadoServicio.terminado, EstadoFacturacion.facturado
    session.add(s)
    session.commit()
    url = f"{API}/servicios/{s.id}/unidad-variante"
    assert client.put(url, json={"variante": "RAM AMARILLA"}, headers=h).json()["unidad"]["variante"] == "RAM AMARILLA"
    assert client.put(url, json={"variante": "OTRA"}, headers=h).status_code == 422
    assert client.put(url, json={"variante": None}, headers=h).json()["unidad"]["variante"] is None


def test_variante_desde_el_texto_del_excel(client, session, admin_user):
    _, s = _preparar(client, session)
    u = {"id": session.get(Unidad, s.unidad_id).id}
    assert _variante_de(session, u, "RAM AMAR") == "RAM AMARILLA"
    assert _variante_de(session, u, "Ram Bca") == "RAM BLANCA"
    assert _variante_de(session, u, "RAM") is None
