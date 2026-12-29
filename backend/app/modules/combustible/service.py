import io
import uuid
from datetime import datetime, time
from decimal import ROUND_HALF_UP, Decimal

from openpyxl import Workbook
from sqlmodel import Session, select

from app.core.errors import AppError
from app.core.tiempo import a_hora_mx, hoy_mx, mx_a_utc
from app.modules.auth.models import Usuario
from app.modules.catalogos.models import Cliente, Lugar, Operador, Unidad
from app.modules.combustible.schemas import CargaAdminIn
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
    }


def listar(session: Session) -> list[dict]:
    """Servicios no cancelados (del más reciente al más viejo) con sus cargas. Incluye los de hoy y
    anteriores, y cualquiera ya terminado aunque su fecha sea posterior."""
    servicios = session.exec(
        select(Servicio)
        .where(Servicio.estado != EstadoServicio.cancelado)
        .where((Servicio.fecha <= hoy_mx()) | (Servicio.estado == EstadoServicio.terminado))
        .order_by(Servicio.fecha.desc(), Servicio.numero.desc())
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
                "servicio_id": s.id,
                "numero": s.numero,
                "fecha": s.fecha,
                "cliente": clientes[s.cliente_id].nombre_comercial,
                "destinos": ", ".join(destinos) or "—",
                "unidad": unidad.apodo if unidad else None,
                "operador": operador.nombre if operador else None,
                "km": sum((v.km_reportado or v.distancia_km or 0) for v in vs) or None,
                "cargas": [_carga_out(c) for c in cargas.get(s.id, [])],
            }
        )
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
        precio_litro=(data.importe / data.litros).quantize(Decimal("0.001"), ROUND_HALF_UP),
        importe=data.importe,
        cargada_at=mx_a_utc(datetime.combine(data.fecha, time(12, 0))),
        registrada_por=user.id,
    )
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
         "Operador", "Km del servicio", "Litros", "Precio por litro", "Importe"]
    )
    for s in reversed(listar(session)):
        for i, c in enumerate(s["cargas"]):
            ws.append(
                [c["fecha"], s["numero"], s["fecha"], s["cliente"], s["destinos"], s["unidad"],
                 s["operador"], s["km"] if i == 0 else None, float(c["litros"]),
                 float(c["precio_litro"]), float(c["importe"])]
            )
    for columna, ancho in zip("ABCDEFGHIJK", (15, 11, 17, 24, 40, 18, 24, 16, 10, 16, 12)):
        ws.column_dimensions[columna].width = ancho
    for fila in ws.iter_rows(min_row=2):
        fila[0].number_format = fila[2].number_format = "dd/mm/yyyy"
        fila[9].number_format = fila[10].number_format = '"$"#,##0.00'
    ws.freeze_panes = "A2"
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()
