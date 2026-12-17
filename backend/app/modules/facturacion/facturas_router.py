"""Endpoints de facturas timbradas — `03-api-contract §9`. Solo admin."""
import uuid
from typing import Any

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.core.db import get_session
from app.core.deps import require_role
from app.core.errors import AppError
from app.modules.auth.models import RolUsuario, Usuario
from app.modules.facturacion import facturas as svc
from app.modules.facturacion.models import EstadoFactura, Factura

router = APIRouter(prefix="/facturas", dependencies=[Depends(require_role(RolUsuario.admin))])


class CancelarIn(BaseModel):
    motivo: str


class RefacturarCambioIn(BaseModel):
    viaje_id: uuid.UUID
    folio: str | None = None
    pedir_escaneo: bool = False
    motivo: str | None = None


class RefacturarIn(BaseModel):
    cambios: list[RefacturarCambioIn]


class RefacturarClienteIn(BaseModel):
    cliente_id: uuid.UUID


class EnviarIn(BaseModel):
    to: list[str] | None = None
    mensaje: str | None = Field(default=None, max_length=2000)


def _registrar_envio(session: Session, user: Usuario, factura_id: uuid.UUID, via: str | None = None) -> None:
    """Anota el envío de una factura (en modo prueba se aclara: no llegó al cliente)."""
    from app.modules.historial import service as historial
    from app.modules.historial.models import FACTURA_ENVIADA

    factura = session.get(Factura, factura_id)
    if factura is None:
        return
    texto = historial.describir_factura(session, factura)
    if destinos := factura.envio_destinatarios:
        texto += f" · a {', '.join(destinos)}"
    if getattr(svc.get_settings(), "email_modo_prueba", False):
        texto += " · MODO PRUEBA (no llegó al cliente)"
    if via:
        texto += f" · {via}"
    historial.registrar(
        session, user, FACTURA_ENVIADA, texto, servicio_id=factura.servicio_id, factura_id=factura.id
    )


@router.get("")
def listar(
    estado: EstadoFactura | None = None,
    cliente_id: uuid.UUID | None = None,
    mes: str | None = Query(default=None, description="YYYY-MM de emisión"),
    origen: str | None = Query(default=None, description="app | facturador"),
    desde: str | None = Query(default=None, description="YYYY-MM-DD, emisión desde (inclusive)"),
    hasta: str | None = Query(default=None, description="YYYY-MM-DD, emisión hasta (inclusive)"),
    session: Session = Depends(get_session),
) -> list[dict[str, Any]]:
    return svc.listar(session, estado, cliente_id, mes, origen, desde, hasta)


@router.post("/importar-facturador")
async def importar_facturador(
    file: UploadFile = File(...),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Reporte de emisión del Facturador Electrónico (.xlsx). Idempotente por UUID."""
    from app.modules.facturacion.importar_facturador import importar

    contenido = await file.read()
    if not contenido.startswith(b"PK"):
        raise AppError("validation_error", "Sube el reporte en formato .xlsx", 422, details=[{"field": "file", "issue": "formato"}])
    return importar(session, contenido)


class EnviarPendientesIn(BaseModel):
    ids: list[uuid.UUID]


@router.get("/envio-pendiente")
def envio_pendiente(session: Session = Depends(get_session)) -> dict[str, Any]:
    """Facturas que "Enviar todas" mandaría a sus clientes."""
    return svc.envio_pendiente(session)


@router.get("/folios-repetidos")
def folios_repetidos(session: Session = Depends(get_session)) -> list[dict[str, Any]]:
    """Facturas vigentes timbradas con la misma REF, agrupadas (solo lectura)."""
    return svc.folios_repetidos(session)


@router.post("/enviar-pendientes")
def enviar_pendientes(
    body: EnviarPendientesIn,
    session: Session = Depends(get_session),
    user: Usuario = Depends(require_role(RolUsuario.admin)),
) -> dict[str, Any]:
    resultado = svc.enviar_pendientes(session, body.ids)
    for e in resultado["enviadas"]:
        _registrar_envio(session, user, e["id"], "envío en bloque")
    return resultado


@router.get("/{factura_id}")
def obtener(factura_id: uuid.UUID, session: Session = Depends(get_session)) -> dict[str, Any]:
    return svc.detalle(session, svc.get_factura(session, factura_id))


@router.get("/{factura_id}/descargar")
def descargar(factura_id: uuid.UUID, formato: str = "pdf", session: Session = Depends(get_session)) -> Response:
    factura = svc.get_factura(session, factura_id)
    contenido = svc.contenido_archivo(session, factura, formato)
    nombre = svc.nombre_archivo(session, factura, formato)
    return Response(
        contenido,
        media_type=svc._MIME[formato],
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )


@router.post("/{factura_id}/reintentar-archivos")
def reintentar_archivos(factura_id: uuid.UUID, session: Session = Depends(get_session)) -> dict[str, Any]:
    factura = svc.get_factura(session, factura_id)
    ok = svc.guardar_archivos(session, factura)
    return {"archivos_guardados": ok}


@router.post("/{factura_id}/enviar")
def enviar(
    factura_id: uuid.UUID,
    body: EnviarIn,
    session: Session = Depends(get_session),
    user: Usuario = Depends(require_role(RolUsuario.admin)),
) -> dict[str, Any]:
    factura = svc.enviar(session, svc.get_factura(session, factura_id), body.to, body.mensaje)
    _registrar_envio(session, user, factura.id)
    return svc.detalle(session, factura)


@router.post("/{factura_id}/cancelar")
def cancelar(
    factura_id: uuid.UUID,
    body: CancelarIn,
    session: Session = Depends(get_session),
    user: Usuario = Depends(require_role(RolUsuario.admin)),
) -> dict[str, Any]:
    from app.modules.historial import service as historial
    from app.modules.historial.models import FACTURA_CANCELADA

    factura = svc.cancelar(session, svc.get_factura(session, factura_id), body.motivo)
    texto = f"{historial.describir_factura(session, factura)} · motivo {body.motivo}"
    if factura.estado == EstadoFactura.cancelacion_pendiente:
        texto += " (pendiente de aceptación del cliente)"
    historial.registrar(
        session, user, FACTURA_CANCELADA, texto, servicio_id=factura.servicio_id, factura_id=factura.id
    )
    return svc.detalle(session, factura)


@router.post("/{factura_id}/refacturar")
def refacturar(
    factura_id: uuid.UUID,
    body: RefacturarIn,
    session: Session = Depends(get_session),
    user: Usuario = Depends(require_role(RolUsuario.admin)),
) -> dict[str, Any]:
    """Cancela (motivo 02), cambia folio / pide escaneo nuevo y deja el servicio listo para Facturar."""
    from app.modules.historial import service as historial
    from app.modules.historial.models import FACTURA_CANCELADA

    factura = svc.refacturar(
        session, svc.get_factura(session, factura_id), [c.model_dump() for c in body.cambios], user
    )
    texto = f"{historial.describir_factura(session, factura)} · motivo 02 para refacturar"
    if factura.estado == EstadoFactura.cancelacion_pendiente:
        texto += " (pendiente de aceptación del cliente)"
    historial.registrar(
        session, user, FACTURA_CANCELADA, texto, servicio_id=factura.servicio_id, factura_id=factura.id
    )
    return svc.detalle(session, factura)


@router.post("/{factura_id}/refacturar-a-cliente")
def refacturar_a_cliente(
    factura_id: uuid.UUID,
    body: RefacturarClienteIn,
    session: Session = Depends(get_session),
    user: Usuario = Depends(require_role(RolUsuario.admin)),
) -> dict[str, Any]:
    """Cancela (motivo 02), pasa el servicio a otra razón social del cliente (AERZEN → AERZEN RENTAL),
    timbra la factura nueva y la envía, sin esperar a que acepten la cancelación de la vieja.

    Devuelve el detalle de la factura vieja con `nueva` (detalle de la nueva o null),
    `timbrado_error` y `envio_error` (lo que falló después de cancelar)."""
    from app.modules.facturacion import service as facturacion_service
    from app.modules.catalogos.models import Cliente
    from app.modules.facturacion.taxes import calcular_impuestos
    from app.modules.facturacion.validar import subtotal_efectivo
    from app.modules.servicios.models import Servicio
    from app.modules.facturacion.schemas import FacturarIn
    from app.modules.historial import service as historial
    from app.modules.historial.models import FACTURA_CANCELADA, FACTURA_TIMBRADA

    factura = svc.get_factura(session, factura_id)
    texto = historial.describir_factura(session, factura)
    ya_solicitada = factura.estado == EstadoFactura.cancelacion_pendiente  # su cancelación ya está en el historial
    factura = svc.refacturar_a_cliente(session, factura, body.cliente_id, user)
    destino = svc._nombre_cliente(session, str(body.cliente_id))
    if not ya_solicitada:
        texto_cancelada = f"{texto} · motivo 02 para refacturar a {destino}"
        if factura.estado == EstadoFactura.cancelacion_pendiente:
            texto_cancelada += " (pendiente de aceptación del cliente; la nueva se timbró sin esperar)"
        historial.registrar(
            session, user, FACTURA_CANCELADA, texto_cancelada, servicio_id=factura.servicio_id, factura_id=factura.id
        )

    nueva: Factura | None = None
    timbrado_error: str | None = None
    envio_error: str | None = None
    servicio = session.get(Servicio, factura.servicio_id)
    cliente = session.get(Cliente, servicio.cliente_id)
    montos = calcular_impuestos(subtotal_efectivo(servicio), cliente.regimen_receptor)
    try:
        resultado = facturacion_service.facturar(
            session, servicio.id, FacturarIn(total_esperado=montos.total), user
        )
    except AppError as exc:
        session.rollback()
        timbrado_error = exc.message
    else:
        nueva = session.get(Factura, uuid.UUID(resultado["factura"]["id"]))
        historial.registrar(
            session, user, FACTURA_TIMBRADA,
            f"{historial.describir_factura(session, nueva)} · refacturada de {texto.split(' · ')[0]}",
            servicio_id=servicio.id, factura_id=nueva.id,
        )
        try:
            nueva = svc.enviar(session, nueva, None)
        except AppError as exc:
            session.rollback()
            envio_error = exc.message
        else:
            _registrar_envio(session, user, nueva.id)

    session.refresh(factura)
    respuesta = svc.detalle(session, factura)
    respuesta["nueva"] = svc.detalle(session, session.get(Factura, nueva.id)) if nueva else None
    respuesta["timbrado_error"] = timbrado_error
    respuesta["envio_error"] = envio_error
    return respuesta


@router.post("/{factura_id}/actualizar-estatus")
def actualizar_estatus(factura_id: uuid.UUID, session: Session = Depends(get_session)) -> dict[str, Any]:
    factura = svc.actualizar_estatus(session, svc.get_factura(session, factura_id))
    return svc.detalle(session, factura)
