import io
import uuid
from datetime import datetime, time
from decimal import ROUND_HALF_UP, Decimal

from openpyxl import Workbook
from sqlmodel import Session, select

from app.core.errors import AppError
from app.core.models import utcnow
from app.core.tiempo import a_hora_mx, hoy_mx, mx_a_utc
from app.modules.auth.models import Usuario
from app.modules.catalogos.models import Cliente, Lugar, Operador, Unidad
from app.modules.combustible.schemas import CargaAdminEdit, CargaAdminIn
from app.modules.operacion.models import CargaCombustible
from app.modules.servicios.models import EstadoServicio, Servicio, Viaje


def _por_id(session: Session, modelo) -> dict:
    return {x.id: x for x in session.exec(select(modelo)).all()}


def _carga_out(c: CargaCombustible) -> dict:
    return {
        "id": c.id,
        "fecha": a_hora_mx(c.cargada_at).date(),
        "litros": c.litros,
        "precio_litro": c.precio_litro,
        "importe": c.importe,
        "odometro_km": c.odometro_km,
        "tanque_lleno": c.tanque_lleno,
        "estimado": c.estimado,
        "nota": c.nota,
        "fuente": c.fuente,
    }


def filtro_servicios(stmt):
    """No cancelados, de hoy o antes (o ya terminados aunque su fecha sea posterior)."""
    return stmt.where(Servicio.estado != EstadoServicio.cancelado).where(
        (Servicio.fecha <= hoy_mx()) | (Servicio.estado == EstadoServicio.terminado)
    )


def _precio(data: CargaAdminEdit) -> Decimal:
    return (data.importe / data.litros).quantize(Decimal("0.001"), ROUND_HALF_UP)


def _cargada_at(data: CargaAdminEdit) -> datetime:
    return mx_a_utc(datetime.combine(data.fecha, time(12, 0)))


def km_servicio(viajes: list[Viaje], cargas: list[CargaCombustible]) -> float:
    """Km del servicio: los que reportó el operador; si no, los del Excel de gastos (reales, ida y
    vuelta); si no, la distancia capturada del viaje."""
    reportados = [v.km_reportado for v in viajes]
    if viajes and all(reportados):
        return float(sum(reportados))
    if cargas and all(c.km for c in cargas):
        return float(sum(c.km for c in cargas))
    return float(sum((v.km_reportado or v.distancia_km or 0) for v in viajes))


def nombre_unidad(c: CargaCombustible, unidades: dict) -> str:
    return unidades[c.unidad_id].apodo if c.unidad_id in unidades else (c.unidad_texto or "SIN UNIDAD")


def listar(session: Session) -> list[dict]:
    """Servicios no cancelados con sus cargas, y las cargas sin servicio (`servicio_id` None), del
    más reciente al más viejo."""
    servicios = session.exec(
        filtro_servicios(select(Servicio)).order_by(Servicio.fecha.desc(), Servicio.numero.desc())
    ).all()
    clientes, unidades = _por_id(session, Cliente), _por_id(session, Unidad)
    operadores, lugares = _por_id(session, Operador), _por_id(session, Lugar)

    viajes: dict[uuid.UUID, list[Viaje]] = {}
    for v in session.exec(select(Viaje).order_by(Viaje.orden)).all():
        viajes.setdefault(v.servicio_id, []).append(v)
    cargas: dict[uuid.UUID, list[CargaCombustible]] = {}
    for c in session.exec(select(CargaCombustible).order_by(CargaCombustible.cargada_at)).all():
        cargas.setdefault(c.servicio_id, []).append(c)

    items = []
    for s in servicios:
        vs = viajes.get(s.id, [])
        destinos = [lugares[v.destino_lugar_id].nombre for v in vs if v.destino_lugar_id in lugares]
        unidad, operador = unidades.get(s.unidad_id), operadores.get(s.operador_id)
        items.append(
            {
                "clave": s.id,
                "servicio_id": s.id,
                "numero": s.numero,
                "fecha": s.fecha,
                "cliente": clientes[s.cliente_id].nombre_comercial,
                "destinos": ", ".join(destinos) or "—",
                "unidad": s.unidad_variante or (unidad.apodo if unidad else None),
                "operador": operador.nombre if operador else None,
                "km": km_servicio(vs, cargas.get(s.id, [])) or None,
                "cargas": [_carga_out(c) for c in cargas.get(s.id, [])],
            }
        )
    for c in cargas.get(None, []):
        items.append(
            {
                "clave": c.id,
                "servicio_id": None,
                "numero": None,
                "fecha": a_hora_mx(c.cargada_at).date(),
                "cliente": c.cliente_texto or "Sin cliente",
                "destinos": c.destino_texto or "—",
                "unidad": nombre_unidad(c, unidades),
                "operador": c.operador_texto,
                "km": c.km,
                "cargas": [_carga_out(c)],
            }
        )
    items.sort(key=lambda i: (i["fecha"], i["numero"] or 0), reverse=True)
    return items


def agregar(session: Session, servicio_id: str, data: CargaAdminIn, user: Usuario) -> dict:
    try:
        servicio = session.get(Servicio, uuid.UUID(servicio_id))
    except ValueError:
        servicio = None
    if servicio is None:
        raise AppError("not_found", "Servicio no encontrado", 404)
    if servicio.estado == EstadoServicio.cancelado:
        raise AppError("conflict", "El servicio está cancelado", 409)

    existente = session.get(CargaCombustible, data.id)
    if existente is not None:
        return _carga_out(existente)

    carga = CargaCombustible(
        id=data.id,
        servicio_id=servicio.id,
        unidad_id=servicio.unidad_id,
        operador_id=servicio.operador_id,
        litros=data.litros,
        precio_litro=_precio(data),
        importe=data.importe,
        odometro_km=data.odometro_km,
        tanque_lleno=data.tanque_lleno,
        cargada_at=_cargada_at(data),
        registrada_por=user.id,
    )
    session.add(carga)
    session.commit()
    session.refresh(carga)
    return _carga_out(carga)


def editar(session: Session, carga_id: uuid.UUID, data: CargaAdminEdit) -> dict:
    carga = session.get(CargaCombustible, carga_id)
    if carga is None:
        raise AppError("not_found", "Carga no encontrada", 404)
    carga.litros, carga.importe, carga.precio_litro = data.litros, data.importe, _precio(data)
    carga.odometro_km, carga.tanque_lleno = data.odometro_km, data.tanque_lleno
    carga.estimado, carga.nota = False, None  # ya lo revisó una persona
    if a_hora_mx(carga.cargada_at).date() != data.fecha:  # conserva la hora que mandó el operador
        carga.cargada_at = _cargada_at(data)
    carga.updated_at = utcnow()
    session.add(carga)
    session.commit()
    session.refresh(carga)
    return _carga_out(carga)


def xlsx(session: Session) -> bytes:
    """Una fila por carga, con fechas y números reales para poder sumar y hacer tablas dinámicas.
    Los km son del servicio completo: van solo en su primera carga para no sumarlos dos veces."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Gasolina"
    ws.append(
        ["Fecha de carga", "Servicio #", "Fecha de servicio", "Cliente", "Destinos", "Unidad",
         "Operador", "Km del servicio", "Litros", "Precio por litro", "Importe", "Odómetro", "Tanque lleno", "Estimado", "Nota", "Fuente"]
    )
    for s in reversed(listar(session)):
        for i, c in enumerate(s["cargas"]):
            ws.append(
                [c["fecha"], s["numero"], s["fecha"], s["cliente"], s["destinos"], s["unidad"],
                 s["operador"], s["km"] if i == 0 else None, float(c["litros"]),
                 float(c["precio_litro"]), float(c["importe"]), c["odometro_km"],
                 {True: "Sí", False: "No"}.get(c["tanque_lleno"]),
                 "Sí" if c["estimado"] else None, c["nota"], c["fuente"]]
            )
    for columna, ancho in zip("ABCDEFGHIJKLMNOP", (15, 11, 17, 24, 40, 18, 24, 16, 10, 16, 12, 12, 13, 10, 40, 36)):
        ws.column_dimensions[columna].width = ancho
    for fila in ws.iter_rows(min_row=2):
        fila[0].number_format = fila[2].number_format = "dd/mm/yyyy"
        fila[9].number_format = fila[10].number_format = '"$"#,##0.00'
    ws.freeze_panes = "A2"
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()
