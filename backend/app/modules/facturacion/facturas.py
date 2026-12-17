"""Facturas ya timbradas: archivos, lista, descarga, correo y cancelación — `04 §8-9`, H4.7-H4.10."""
import base64
import html
import io
import logging
import re
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlmodel import Session, select

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.models import utcnow
from app.core.tiempo import MX
from app.integrations.facturama import FacturamaClient, FacturamaError
from app.modules.catalogos.models import Cliente, Lugar, ModoAcuse, Operador, Unidad
from app.modules.facturacion.models import EstadoFactura, Factura
from app.modules.facturacion.validar import desglose_por_destino, folios_por_viaje
from app.modules.servicios.models import Acuse, EstadoFacturacion, Servicio, Viaje

log = logging.getLogger(__name__)

MOTIVOS_CANCELACION = {"02", "03", "04"}  # 01 (sustitución) queda en backlog, `04 §8`
_MIME = {"pdf": "application/pdf", "xml": "application/xml"}


def get_factura(session: Session, factura_id: uuid.UUID) -> Factura:
    factura = session.get(Factura, factura_id)
    if factura is None:
        raise AppError("not_found", "Factura no encontrada", 404)
    return factura


ORIGEN_FACTURADOR = "facturador"


def cliente_de(session: Session, factura: Factura) -> Cliente:
    """El receptor: `factura.cliente_id` (todas lo tienen desde la migración 0017)."""
    cliente_id = factura.cliente_id
    if cliente_id is None and factura.servicio_id is not None:
        cliente_id = session.get(Servicio, factura.servicio_id).cliente_id
    return session.get(Cliente, cliente_id)


def exigir_de_la_app(factura: Factura, accion: str) -> None:
    """Las importadas del Facturador Electrónico no están en Facturama: sus archivos, correo y
    cancelación se manejan allá. Aquí solo cuentan para cobranza, REP y dashboard."""
    if factura.origen == ORIGEN_FACTURADOR:
        raise AppError(
            "conflict",
            f"Esta factura se timbró en el Facturador Electrónico: {accion} desde ese sistema.",
            409,
            details=[{"field": "origen", "issue": "facturador"}],
        )


def nombre_archivo(session: Session, factura: Factura, formato: str) -> str:
    cliente = cliente_de(session, factura)
    return f"{factura.serie or ''}{factura.folio or ''}_{cliente.rfc}.{formato}"


# --- Archivos (PDF/XML) ------------------------------------------------------


def _descargar_de_facturama(factura: Factura, formato: str) -> bytes:
    if not factura.facturama_id:
        raise AppError("not_found", "La factura no tiene id de Facturama", 404)
    try:
        client = FacturamaClient()
    except FacturamaError as exc:
        raise AppError("facturama_no_configurado", str(exc), 503) from exc
    try:
        data = client.get_file(factura.facturama_id, formato)  # type: ignore[arg-type]
    except FacturamaError as exc:
        raise AppError("facturama_error", str(exc), 502) from exc
    finally:
        client.close()
    return base64.b64decode(data["Content"])


def guardar_archivos(session: Session, factura: Factura) -> bool:
    """Copia PDF y XML a R2. Nunca lanza: si falla, la factura queda timbrada y se
    reintenta con `reintentar-archivos` (`fase-4 H4.7`)."""
    from app.core import storage

    if factura.origen == ORIGEN_FACTURADOR:
        return False
    try:
        for formato in ("xml", "pdf"):
            if getattr(factura, f"{formato}_key"):
                continue
            contenido = _descargar_de_facturama(factura, formato)
            key = f"facturas/{factura.id}.{formato}"
            storage.subir_archivo(key, contenido, _MIME[formato])
            setattr(factura, f"{formato}_key", key)
            session.add(factura)
            session.commit()
    except Exception as exc:  # noqa: BLE001 — R2/PAC caídos no deben tumbar un timbrado ya hecho
        session.rollback()
        log.warning("No se pudieron guardar los archivos de la factura %s: %s", factura.id, exc)
        return False
    return True


def contenido_archivo(session: Session, factura: Factura, formato: str) -> bytes:
    """R2 si ya está copiado; si no, directo de Facturama."""
    exigir_de_la_app(factura, "descárgala")
    if formato not in _MIME:
        raise AppError("validation_error", "formato debe ser pdf o xml", 422)
    key = getattr(factura, f"{formato}_key")
    if key:
        from app.core import storage

        try:
            return storage.leer_archivo(key)
        except Exception:  # noqa: BLE001 — cae a Facturama
            log.warning("R2 no respondió para %s; usando Facturama", key)
    return _descargar_de_facturama(factura, formato)


# --- Lista y detalle ---------------------------------------------------------


def listar(
    session: Session,
    estado: EstadoFactura | None,
    cliente_id: uuid.UUID | None,
    mes: str | None,
    origen: str | None = None,
    desde: str | None = None,
    hasta: str | None = None,
) -> list[dict]:
    stmt = (
        select(Factura, Servicio, Cliente)
        .outerjoin(Servicio, Factura.servicio_id == Servicio.id)
        .join(Cliente, Factura.cliente_id == Cliente.id)
    )
    if origen:
        stmt = stmt.where(Factura.origen == origen)
    if estado:
        stmt = stmt.where(Factura.estado == estado)
    else:  # un intento de timbrado rechazado no es una factura: solo con el filtro "Error"
        stmt = stmt.where(Factura.estado != EstadoFactura.error)
    if cliente_id:
        stmt = stmt.where(Factura.cliente_id == cliente_id)
    if mes:
        try:
            inicio = datetime.strptime(mes, "%Y-%m").replace(tzinfo=MX)  # el mes es de México
        except ValueError as exc:
            raise AppError("validation_error", "mes debe tener formato YYYY-MM", 422) from exc
        fin = inicio.replace(year=inicio.year + (inicio.month == 12), month=inicio.month % 12 + 1)
        inicio, fin = inicio.astimezone(UTC), fin.astimezone(UTC)
        stmt = stmt.where(Factura.fecha_emision >= inicio, Factura.fecha_emision < fin)
    # Rango por día (YYYY-MM-DD, ambos inclusivos, en hora de México).
    if desde:
        try:
            d = datetime.strptime(desde, "%Y-%m-%d").replace(tzinfo=MX)
        except ValueError as exc:
            raise AppError("validation_error", "desde debe tener formato YYYY-MM-DD", 422) from exc
        stmt = stmt.where(Factura.fecha_emision >= d.astimezone(UTC))
    if hasta:
        try:
            h = datetime.strptime(hasta, "%Y-%m-%d").replace(tzinfo=MX) + timedelta(days=1)
        except ValueError as exc:
            raise AppError("validation_error", "hasta debe tener formato YYYY-MM-DD", 422) from exc
        stmt = stmt.where(Factura.fecha_emision < h.astimezone(UTC))
    filas = session.exec(
        stmt.order_by(Factura.fecha_emision.desc().nulls_first(), Factura.created_at.desc())
    ).all()
    return [_resumen(f, s, c) for f, s, c in filas]


def _resumen(f: Factura, s: Servicio | None, c: Cliente) -> dict:
    return {
        "id": f.id,
        "origen": f.origen,
        "servicio_id": s.id if s else None,
        "servicio_numero": s.numero if s else None,
        "cliente_id": c.id,
        "cliente_nombre": c.nombre_comercial,
        "estado": f.estado,
        "estado_cobro": f.estado_cobro,
        "serie": f.serie,
        "folio": f.folio,
        "uuid_fiscal": f.uuid_fiscal,
        "fecha_emision": f.fecha_emision,
        "subtotal": f.subtotal,
        "total": f.total,
        "saldo_insoluto": f.saldo_insoluto,
        "enviado_at": f.enviado_at,  # la lista muestra "Enviada" / "Correo falló"
        "envio_error": f.envio_error,
    }


def detalle(session: Session, factura: Factura) -> dict:
    s = session.get(Servicio, factura.servicio_id) if factura.servicio_id else None
    c = cliente_de(session, factura)
    return {
        **_resumen(factura, s, c),
        "iva_trasladado": factura.iva_trasladado,
        "iva_retenido": factura.iva_retenido,
        "archivos_guardados": bool(factura.xml_key and factura.pdf_key),
        "error_detalle": factura.error_detalle,
        "motivo_cancelacion": factura.motivo_cancelacion,
        "cancelacion_solicitada_at": factura.cancelacion_solicitada_at,
        "cancelada_at": factura.cancelada_at,
        "enviado_at": factura.enviado_at,
        "envio_destinatarios": factura.envio_destinatarios,
        "envio_error": factura.envio_error,
        "emails_cliente": c.emails_facturacion,
        "ejercicio_anterior": bool(factura.fecha_emision and factura.fecha_emision.year < utcnow().year),
        "receptor_nombre": factura.receptor_nombre or c.razon_social,
        "metodo_pago": factura.metodo_pago,
        "pagado_externo": factura.pagado_externo,
        "refacturar_folios": (factura.refacturar_folios or {}).get("folios") or None,
        "refacturar_cliente_pendiente": _nombre_cliente(session, (factura.refacturar_folios or {}).get("cliente_id")),
        "refacturada_a": _nombre_cliente(session, factura.refacturada_a_id),
        "refacturar_cliente_pendiente_id": (factura.refacturar_folios or {}).get("cliente_id"),
        "refacturar_a": [
            {"id": x.id, "nombre": x.nombre_comercial} for x in clientes_relacionados(session, c)
        ] if factura.origen == "app" and factura.servicio_id else [],
        "servicio_estado_facturacion": s.estado_facturacion.value if s else None,
    }


# --- Cancelación -------------------------------------------------------------


def cancelar(session: Session, factura: Factura, motivo: str) -> Factura:
    if motivo not in MOTIVOS_CANCELACION:
        raise AppError("validation_error", "Motivo inválido: usa 02, 03 o 04", 422)
    exigir_de_la_app(factura, "cancélala")
    if factura.estado != EstadoFactura.timbrada:
        raise AppError("conflict", "Solo se puede cancelar una factura timbrada", 409)
    from app.modules.cobranza.models import PagoAplicacion

    if session.exec(select(PagoAplicacion).where(PagoAplicacion.factura_id == factura.id)).first():
        raise AppError(
            "factura_con_rep",
            "La factura tiene pagos aplicados: cancela su REP, revierte el pago y luego cancela la factura",
            409,
        )
    if not factura.facturama_id:
        raise AppError("conflict", "La factura no tiene id de Facturama", 409)
    try:
        client = FacturamaClient()
    except FacturamaError as exc:
        raise AppError("facturama_no_configurado", str(exc), 503) from exc
    try:
        resultado = client.cancel_cfdi(factura.facturama_id, motivo)
    except FacturamaError as exc:
        raise AppError("facturama_error", str(exc), 502) from exc
    finally:
        client.close()

    factura.motivo_cancelacion = motivo
    factura.cancelacion_solicitada_at = utcnow()
    _aplicar_estatus(session, factura, str(resultado.get("Status", "")), resultado.get("AcuseXmlBase64"))
    session.add(factura)
    session.commit()
    session.refresh(factura)
    return factura


def _aplicar_estatus(session: Session, factura: Factura, estatus: str, acuse_xml_b64: str | None = None) -> None:
    """Refleja el `Status` de Facturama (`canceled|pending|active`), `04 §8`."""
    estatus = estatus.lower()
    if estatus in {"canceled", "cancelled"}:
        _marcar_cancelada(session, factura)
        _guardar_acuse_cancelacion(factura, acuse_xml_b64)
        _aplicar_folios_refacturar(session, factura)
    elif estatus == "active":
        # El receptor rechazó (o no procedió): la factura sigue vigente, se informa al admin.
        factura.estado = EstadoFactura.timbrada
        factura.cancelacion_solicitada_at = None
        factura.refacturar_folios = None  # ya no se refactura: los folios se quedan como estaban
    else:  # "pending": el receptor tiene hasta 72 h para aceptar o rechazar
        factura.estado = EstadoFactura.cancelacion_pendiente


def _guardar_acuse_cancelacion(factura: Factura, acuse_xml_b64: str | None) -> None:
    """Acuse del SAT a R2. Nunca lanza: la cancelación ya ocurrió."""
    if not acuse_xml_b64:
        return
    try:
        from app.core import storage

        key = f"facturas/{factura.id}_acuse_cancelacion.xml"
        storage.subir_archivo(key, base64.b64decode(acuse_xml_b64), "application/xml")
        factura.acuse_cancelacion_key = key
    except Exception as exc:  # noqa: BLE001
        log.warning("No se pudo guardar el acuse de cancelación de %s: %s", factura.id, exc)


_THROTTLE_ESTATUS = timedelta(minutes=5)


def actualizar_estatus(session: Session, factura: Factura) -> Factura:
    """Consulta a Facturama una cancelación en espera; con throttle de 5 min (`04 §8`)."""
    exigir_de_la_app(factura, "consulta su estatus")
    if factura.estado != EstadoFactura.cancelacion_pendiente:
        raise AppError("conflict", "Solo aplica a facturas con cancelación en espera", 409)
    consultada = factura.estatus_consultado_at
    if consultada is not None:
        consultada = consultada if consultada.tzinfo else consultada.replace(tzinfo=UTC)
        if utcnow() - consultada < _THROTTLE_ESTATUS:
            raise AppError("conflict", "Ya se consultó hace menos de 5 minutos; intenta más tarde", 409)
    try:
        client = FacturamaClient()
    except FacturamaError as exc:
        raise AppError("facturama_no_configurado", str(exc), 503) from exc
    try:
        cfdi = client.get_cfdi(factura.facturama_id)
    except FacturamaError as exc:
        raise AppError("facturama_error", str(exc), 502) from exc
    finally:
        client.close()
    _aplicar_estatus(session, factura, str(cfdi.get("Status", "")))
    factura.estatus_consultado_at = utcnow()
    session.add(factura)
    session.commit()
    session.refresh(factura)
    return factura


def _marcar_cancelada(session: Session, factura: Factura) -> None:
    factura.estado = EstadoFactura.cancelada
    factura.cancelada_at = utcnow()
    # Refacturada a otra razón social: el servicio ya tiene (o espera) su factura nueva.
    if factura.servicio_id is not None and factura.refacturada_a_id is None:
        servicio = session.get(Servicio, factura.servicio_id)
        servicio.estado_facturacion = EstadoFacturacion.pendiente  # datos fiscales editables otra vez
        session.add(servicio)


# --- Folios (REF) repetidos ---------------------------------------------------


def _refs_timbradas(factura: Factura) -> list[str]:
    """REF que quedaron escritas en el CFDI (renglón "REF: 5151, 5152" del concepto)."""
    items = (factura.payload or {}).get("Items") or []
    refs: list[str] = []
    for item in items:
        for renglon in re.findall(r"\bREF:[ \t]*(.+)", item.get("Description") or "", flags=re.IGNORECASE):
            refs += [r.strip() for r in renglon.split(",") if r.strip() and r.strip() != "—"]
    return refs


def folios_repetidos(session: Session) -> list[dict]:
    """Facturas vigentes de la app que comparten REF con otra del mismo cliente, agrupadas por REF
    (panel temporal de corrección en "Facturar pasados"). Solo lectura.

    Cuenta la REF capturada y la que se timbró en el concepto. No entran las del sandbox (no existen
    en Facturama producción), las de $0 ni las ya refacturadas a otra razón social."""
    from app.modules.cobranza.models import PagoAplicacion
    from app.modules.servicios.referencias import normalizar_ref, usa_ref

    filas = session.exec(
        select(Factura, Servicio, Cliente)
        .join(Servicio, Factura.servicio_id == Servicio.id)
        .join(Cliente, Factura.cliente_id == Cliente.id)
        .where(
            Factura.origen != ORIGEN_FACTURADOR,
            Factura.estado.in_([EstadoFactura.timbrada, EstadoFactura.cancelacion_pendiente]),
            Factura.refacturada_a_id.is_(None),
            Factura.timbrado_at >= ENVIO_EN_BLOQUE_DESDE,
            Servicio.timbrado_modo != "cero",
        )
        .order_by(Servicio.fecha, Servicio.numero)
    ).all()
    grupos: dict[tuple[uuid.UUID, str], dict] = {}
    for f, s, c in filas:
        viajes = session.exec(select(Viaje).where(Viaje.servicio_id == s.id).order_by(Viaje.orden)).all()
        capturadas = [r for r in folios_por_viaje(session, s, list(viajes)).values() if r] if usa_ref(c) else []
        norm_capturadas = {normalizar_ref(r) for r in capturadas}
        por_norm = {normalizar_ref(r): r for r in [*_refs_timbradas(f), *capturadas]}
        for norm, ref in por_norm.items():
            grupo = grupos.setdefault((c.id, norm), {"cliente": c, "ref": ref, "filas": []})
            grupo["filas"].append((f, s, viajes, norm in norm_capturadas))

    res = []
    for grupo in grupos.values():
        if len(grupo["filas"]) < 2:
            continue
        facturas = []
        for f, s, viajes, capturada in grupo["filas"]:
            destinos = [session.get(Lugar, v.destino_lugar_id) for v in viajes if v.destino_lugar_id]
            con_pago = session.exec(select(PagoAplicacion).where(PagoAplicacion.factura_id == f.id)).first() is not None
            facturas.append({
                **_resumen(f, s, grupo["cliente"]),
                "servicio_fecha": s.fecha,
                "destinos": [d.nombre for d in destinos if d is not None],
                "con_pago": con_pago,
                # La REF repetida solo está en el texto del concepto (escrito a mano), no en el acuse.
                "solo_en_concepto": not capturada,
                "folios_nuevos": list(((f.refacturar_folios or {}).get("folios") or {}).values()),
            })
        res.append({
            "cliente_id": grupo["cliente"].id,
            "cliente_nombre": grupo["cliente"].nombre_comercial,
            "ref": grupo["ref"],
            "facturas": facturas,
        })
    return sorted(res, key=lambda g: (g["cliente_nombre"], g["ref"]))


# --- Refacturar --------------------------------------------------------------


def _nombre_cliente(session: Session, cliente_id: str | None) -> str | None:
    if not cliente_id:
        return None
    cliente = session.get(Cliente, uuid.UUID(str(cliente_id)))
    return cliente.nombre_comercial if cliente else None


def clientes_relacionados(session: Session, cliente: Cliente) -> list[Cliente]:
    """Otras razones sociales del mismo cliente ("Usa los lugares y mercancías de"): a las que se
    puede refacturar un servicio. AERZEN ↔ AERZEN RENTAL."""
    relacionados = list(
        session.exec(
            select(Cliente).where(Cliente.hereda_de_id == cliente.id, Cliente.activo == True)  # noqa: E712
        ).all()
    )
    if cliente.hereda_de_id and (padre := session.get(Cliente, cliente.hereda_de_id)) is not None:
        relacionados.insert(0, padre)
    return relacionados


def _aplicar_folios_refacturar(session: Session, factura: Factura) -> None:
    """Ya cancelada la factura, aplica lo que pidió "Refacturar": folios nuevos y/o el cliente
    (otra razón social) al que se vuelve a facturar el servicio."""
    pendiente = factura.refacturar_folios
    if not pendiente:
        return
    from app.modules.auth.models import Usuario
    from app.modules.servicios.service import set_folio_viaje

    session.flush()  # la factura ya no es vigente: el servicio vuelve a ser editable
    usuario = session.get(Usuario, uuid.UUID(pendiente["usuario_id"]))
    servicio = session.get(Servicio, factura.servicio_id) if factura.servicio_id else None
    viajes = session.exec(select(Viaje).where(Viaje.servicio_id == servicio.id)).all() if servicio else []
    anteriores = folios_por_viaje(session, servicio, list(viajes)) if servicio else {}
    for viaje_id, folio in (pendiente.get("folios") or {}).items():
        anterior = anteriores.get(uuid.UUID(viaje_id))
        set_folio_viaje(session, uuid.UUID(viaje_id), folio, usuario)
        # Concepto escrito a mano: lleva el folio viejo como texto; se cambia por el nuevo.
        if servicio is not None and servicio.descripcion_concepto and anterior and anterior != folio:
            session.refresh(servicio)
            servicio.descripcion_concepto = servicio.descripcion_concepto.replace(anterior, folio)
            session.add(servicio)
            session.commit()
    if pendiente.get("cliente_id") and factura.servicio_id:
        servicio = session.get(Servicio, factura.servicio_id)
        servicio.cliente_id = uuid.UUID(pendiente["cliente_id"])
        servicio.updated_at = utcnow()
        session.add(servicio)
    factura.refacturar_folios = None
    session.add(factura)


def refacturar_a_cliente(session: Session, factura: Factura, cliente_id: uuid.UUID, usuario) -> Factura:
    """Cancela la factura (motivo 02) y pasa el servicio a otra razón social del mismo cliente
    (p. ej. AERZEN → AERZEN RENTAL) **sin esperar** a que acepten la cancelación (Vlad, 9 dic 2026):
    la factura vieja queda marcada `refacturada_a_id` y deja de ser la vigente del servicio, así la
    nueva se timbra de inmediato (lo hace el router, junto con el envío).

    Antes de cancelar se valida que el servicio se pueda timbrar a la otra razón social."""
    from app.modules.facturacion.validar import validar_servicio

    exigir_de_la_app(factura, "refactúrala")
    if factura.servicio_id is None:
        raise AppError("conflict", "La factura no tiene servicio", 409)
    # Refacturadas con la versión anterior (antes del 9 dic): quedaron en espera de que el cliente
    # aceptara la cancelación, con el cambio de razón social guardado. Se timbra ya sin volver a cancelar.
    ya_solicitada = (
        factura.estado == EstadoFactura.cancelacion_pendiente
        and factura.refacturada_a_id is None
        and (factura.refacturar_folios or {}).get("cliente_id") == str(cliente_id)
    )
    if factura.estado != EstadoFactura.timbrada and not ya_solicitada:
        raise AppError("conflict", "Solo se puede refacturar una factura timbrada", 409)
    servicio = session.get(Servicio, factura.servicio_id)
    actual = session.get(Cliente, servicio.cliente_id)
    nuevo = session.get(Cliente, cliente_id)
    if cliente_id not in {x.id for x in clientes_relacionados(session, actual)}:
        raise AppError(
            "validation_error",
            f"Solo se puede refacturar a otra razón social de {actual.nombre_comercial}",
            422,
            details=[{"field": "cliente_id", "issue": "no_relacionado"}],
        )

    # ¿Se podrá timbrar a la otra razón social? Se revisa antes de cancelar nada.
    # (la factura vigente es justo la que se va a cancelar: esa regla no cuenta aquí)
    cliente_anterior = servicio.cliente_id
    servicio.cliente_id = cliente_id
    try:
        errores = [
            c for c in validar_servicio(session, servicio) if c.nivel == "error" and c.regla != "sin_factura_vigente"
        ]
    finally:
        servicio.cliente_id = cliente_anterior
        session.add(servicio)
        session.flush()  # el autoflush pudo escribir el cliente temporal
    if errores:
        raise AppError(
            "validation_error",
            f"No se puede timbrar a {nuevo.nombre_comercial}: " + "; ".join(c.mensaje for c in errores[:3]),
            422,
            details=[{"field": c.campo or "_", "issue": c.regla} for c in errores],
        )

    if not ya_solicitada:
        factura = cancelar(session, factura, "02")
    servicio = session.get(Servicio, factura.servicio_id)
    servicio.cliente_id = cliente_id
    servicio.estado_facturacion = EstadoFacturacion.pendiente  # listo para timbrar a la nueva razón social
    servicio.updated_at = utcnow()
    factura.refacturada_a_id = cliente_id
    factura.refacturar_folios = None
    session.add(servicio)
    session.add(factura)
    session.commit()
    session.refresh(factura)
    return factura


def refacturar(session: Session, factura: Factura, cambios: list[dict], usuario) -> Factura:
    """Cancela la factura (motivo 02) para volver a timbrar el servicio con otro folio o acuse.

    `cambios`: por destino, `folio` nuevo y/o `pedir_escaneo` (con `motivo`). Se revisa todo
    antes de cancelar. El re-escaneo se pide de inmediato (bloquea el timbrado hasta que llegue
    el escaneo nuevo); el folio se cambia en cuanto la factura queda cancelada, y si la
    cancelación queda en espera del cliente, se guarda y se aplica al aceptarse."""
    from app.modules.servicios.service import solicitar_reescaneo

    exigir_de_la_app(factura, "refactúrala")
    if factura.servicio_id is None:
        raise AppError("conflict", "La factura no tiene servicio", 409)
    if factura.estado != EstadoFactura.timbrada:
        raise AppError("conflict", "Solo se puede refacturar una factura timbrada", 409)
    servicio = session.get(Servicio, factura.servicio_id)
    cliente = session.get(Cliente, servicio.cliente_id)
    folios: dict[str, str] = {}
    escaneos: list[tuple[uuid.UUID, str | None]] = []
    for cambio in cambios:
        viaje = session.get(Viaje, cambio["viaje_id"])
        if viaje is None or viaje.servicio_id != servicio.id or viaje.destino_lugar_id is None:
            raise AppError("validation_error", "Uno de los destinos no es de este servicio", 422)
        folio = (cambio.get("folio") or "").strip()
        if folio:
            folios[str(viaje.id)] = folio
        if cambio.get("pedir_escaneo"):
            if cliente.modo_acuse != ModoAcuse.escaneo:
                raise AppError(
                    "validation_error", "Este cliente no usa acuse escaneado: cambia el folio", 422
                )
            escaneos.append((viaje.id, cambio.get("motivo")))
    if not folios and not escaneos:
        raise AppError("validation_error", "Indica el folio nuevo o pide el escaneo nuevo de algún destino", 422)

    factura = cancelar(session, factura, "02")
    for viaje_id, motivo in escaneos:
        solicitar_reescaneo(session, viaje_id, motivo or f"Refacturar la factura {factura.serie or ''}{factura.folio or ''}", usuario)
    if folios:
        factura.refacturar_folios = {"usuario_id": str(usuario.id), "folios": folios}
        if factura.estado == EstadoFactura.cancelada:
            _aplicar_folios_refacturar(session, factura)
        session.add(factura)
        session.commit()
        session.refresh(factura)
    return factura


# --- Correo ------------------------------------------------------------------


# Texto general del correo (Parautos y cualquier cliente sin plantilla propia).
PLANTILLA_CORREO_DEFAULT = "Buen día, envío la factura #{folio}, correspondiente al día {dia} de {mes} del {anio}."
_MESES = (
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)


class _Marcadores(dict):
    """Un marcador desconocido ({algo}) se deja tal cual en vez de romper el correo."""

    def __missing__(self, clave: str) -> str:
        return "{" + clave + "}"


def texto_correo(plantilla: str | None, valores: dict[str, str]) -> str:
    return (plantilla or PLANTILLA_CORREO_DEFAULT).format_map(_Marcadores(valores))


def tabla_desglose_html(filas: list[tuple[str, Decimal]], subtotal: Decimal) -> str:
    celda = 'style="border:1px solid #ccc;padding:6px 10px"'
    derecha = 'style="border:1px solid #ccc;padding:6px 10px;text-align:right"'
    cuerpo = "".join(
        f"<tr><td {celda}>{html.escape(destino)}</td><td {derecha}>${monto:,.2f}</td></tr>" for destino, monto in filas
    )
    return (
        '<table style="border-collapse:collapse;margin-top:12px">'
        f"<thead><tr><th {celda}>Destino</th><th {celda}>Monto</th></tr></thead>"
        f"<tbody>{cuerpo}</tbody>"
        f"<tfoot><tr><th {celda}>Subtotal</th><th {derecha}>${subtotal:,.2f}</th></tr></tfoot>"
        "</table>"
    )


def _cuerpo_correo(
    session: Session, factura: Factura, servicio: Servicio, cliente: Cliente, mensaje: str | None = None
) -> str:
    """Texto de la plantilla del cliente + el mensaje de este envío (opcional) + la tabla del desglose
    de precio (si está completo)."""
    viajes = session.exec(select(Viaje).where(Viaje.servicio_id == servicio.id).order_by(Viaje.orden)).all()
    nombre_lugar = {}
    for v in viajes:
        for lugar_id in (v.origen_lugar_id, v.destino_lugar_id):
            if lugar_id and lugar_id not in nombre_lugar and (lugar := session.get(Lugar, lugar_id)):
                nombre_lugar[lugar_id] = lugar.nombre
    operador = session.get(Operador, servicio.operador_id)
    unidad = session.get(Unidad, servicio.unidad_id)
    valores = {
        "folio": factura.folio or "",
        "dia": str(servicio.fecha.day),
        "mes": _MESES[servicio.fecha.month - 1],
        "anio": str(servicio.fecha.year),
        "operador": (operador.nombre if operador else "").upper(),
        "unidad": (unidad.apodo if unidad else "").upper(),
        "origen": " / ".join(nombre_lugar[v.origen_lugar_id] for v in viajes if v.origen_lugar_id in nombre_lugar).upper(),
        "destinos": " / ".join(
            nombre_lugar[v.destino_lugar_id] for v in viajes if v.destino_lugar_id in nombre_lugar
        ).upper(),
    }
    plantilla = cliente.plantilla_correo
    if not plantilla and cliente.hereda_de_id and (padre := session.get(Cliente, cliente.hereda_de_id)):
        plantilla = padre.plantilla_correo
    texto = texto_correo(plantilla, valores)
    cuerpo = "<p>" + html.escape(texto).replace("\n", "<br>") + "</p>"
    if mensaje and mensaje.strip():
        cuerpo += "<p>" + html.escape(mensaje.strip()).replace("\n", "<br>") + "</p>"

    desglose = desglose_por_destino(viajes, Decimal(factura.subtotal))
    if desglose and all(m is not None for _v, m in desglose):
        filas = [(nombre_lugar.get(v.destino_lugar_id, "—"), m) for v, m in desglose]
        cuerpo += tabla_desglose_html(filas, Decimal(factura.subtotal))
    return cuerpo


def enviar_correo(*, destinatarios: list[str], asunto: str, html: str, adjuntos: list[dict]) -> list[str]:
    """Envío por Resend con `reply_to` al buzón de Elogistics. Lanza `AppError` si falla.

    En modo prueba (`EMAIL_MODO_PRUEBA`) el correo NO sale a los destinatarios reales: va al
    correo de prueba, con "[PRUEBA]" en el asunto y un aviso de a quién iba dirigido.
    Devuelve los destinatarios a los que realmente se envió.
    """
    settings = get_settings()
    if not settings.resend_api_key:
        raise AppError("internal_error", "El correo (Resend) no está configurado en este entorno.", 500)
    if not destinatarios:
        raise AppError("validation_error", "No hay destinatarios: el cliente no tiene correos de facturación", 422)
    if getattr(settings, "email_modo_prueba", False):
        prueba = getattr(settings, "email_prueba_destino", None) or settings.email_reply_to
        aviso = (
            '<p style="background:#fff3cd;padding:8px"><strong>MODO PRUEBA</strong> — este correo iba '
            f"dirigido a: {', '.join(destinatarios)}. No se envió al cliente.</p>"
        )
        html = aviso + html
        asunto = f"[PRUEBA] {asunto}"
        destinatarios = [prueba]
    import resend

    mensaje = {
        "from": settings.email_from,
        "reply_to": settings.email_reply_to,
        "to": destinatarios,
        "subject": asunto,
        "html": html,
        "attachments": adjuntos,
    }
    copia = getattr(settings, "email_copia", None)
    if copia and copia.lower() not in {d.lower() for d in destinatarios}:
        mensaje["cc"] = [copia]
    resend.api_key = settings.resend_api_key
    try:
        resend.Emails.send(mensaje)
    except Exception as exc:
        raise AppError("internal_error", f"No se pudo enviar el correo: {exc}", 502) from exc
    return destinatarios



def _nombre_cliente_archivo(cliente: Cliente) -> str:
    return re.sub(r'[\/:*?"<>|]+', " ", (cliente.nombre_comercial or cliente.razon_social).upper()).strip()


def asunto_factura(factura: Factura, cliente: Cliente) -> str:
    """`FACT#<serie><folio> ELOGISTICS-<CLIENTE>` (Vlad, 3 nov 2026), igual para todos los clientes."""
    return f"FACT#{factura.serie or ''}{factura.folio or ''} ELOGISTICS-{_nombre_cliente_archivo(cliente)}"


def nombre_evidencia(factura: Factura, cliente: Cliente) -> str:
    """`FACT #<folio Elogistics>-<CLIENTE>_EVIDENCIA.pdf` (sin caracteres que rompan un nombre de archivo)."""
    nombre = re.sub(r'[\/:*?"<>|]+', " ", (cliente.nombre_comercial or cliente.razon_social).upper()).strip()
    return f"FACT #{factura.folio or ''}-{nombre}_EVIDENCIA.pdf"


def unir_pdfs(contenidos: list[bytes]) -> bytes:
    """Une varios PDF en uno solo, en el orden recibido."""
    from pypdf import PdfWriter

    writer = PdfWriter()
    for contenido in contenidos:
        writer.append(io.BytesIO(contenido))
    salida = io.BytesIO()
    writer.write(salida)
    return salida.getvalue()


def _adjuntos_evidencia(
    session: Session, factura: Factura, servicio: Servicio, cliente: Cliente, acuses: list[Acuse]
) -> list[dict]:
    """Los acuses escaneados del servicio, en orden de viaje, unidos en UN solo PDF de evidencia.
    Acuses viejos que no son PDF (fotos) se adjuntan aparte, como antes."""
    from app.core import storage

    orden = {v.id: v.orden for v in session.exec(select(Viaje).where(Viaje.servicio_id == servicio.id)).all()}
    pdfs: list[bytes] = []
    otros: list[dict] = []
    for a in sorted(acuses, key=lambda a: (orden.get(a.viaje_id, 0), a.pagina, a.subido_at)):
        if not a.archivo_key:
            continue
        contenido = storage.leer_archivo(a.archivo_key)
        if contenido.startswith(b"%PDF"):
            pdfs.append(contenido)
        else:
            ext = a.archivo_key.rsplit(".", 1)[-1]
            otros.append({"filename": f"acuse_{servicio.numero}_{len(otros) + 1}.{ext}", "content": list(contenido)})
    adjuntos: list[dict] = []
    if pdfs:
        evidencia = pdfs[0] if len(pdfs) == 1 else unir_pdfs(pdfs)
        adjuntos.append({"filename": nombre_evidencia(factura, cliente), "content": list(evidencia)})
    return adjuntos + otros


def enviar(session: Session, factura: Factura, para: list[str] | None, mensaje: str | None = None) -> Factura:
    """`mensaje`: texto opcional solo para este correo (no se guarda ni cambia la plantilla del cliente)."""
    if factura.estado not in {EstadoFactura.timbrada, EstadoFactura.cancelacion_pendiente}:
        raise AppError("conflict", "Solo se envían facturas vigentes", 409)
    exigir_de_la_app(factura, "envíala")
    settings = get_settings()
    if not settings.resend_api_key:
        raise AppError("internal_error", "El correo (Resend) no está configurado en este entorno.", 500)

    servicio = session.get(Servicio, factura.servicio_id)
    # La factura va al receptor que tiene (una refacturada a otra razón social sigue siendo de la anterior).
    cliente = session.get(Cliente, factura.cliente_id or servicio.cliente_id)
    destinatarios = para or cliente.emails_facturacion
    if not destinatarios:
        raise AppError("validation_error", "No hay destinatarios: el cliente no tiene correos de facturación", 422)

    adjuntos = [
        {"filename": nombre_archivo(session, factura, f), "content": list(contenido_archivo(session, factura, f))}
        for f in ("xml", "pdf")
    ]
    viajes_ids = [v.id for v in session.exec(select(Viaje).where(Viaje.servicio_id == servicio.id)).all()]
    acuses = session.exec(select(Acuse).where(Acuse.viaje_id.in_(viajes_ids))).all() if viajes_ids else []
    if cliente.modo_acuse == ModoAcuse.escaneo:
        adjuntos.extend(_adjuntos_evidencia(session, factura, servicio, cliente, acuses))
    # Fotos de evidencia opcionales: para cualquier cliente.
    from app.modules.servicios.fotos import adjuntos_correo

    adjuntos.extend(adjuntos_correo(session, servicio.id, nombre_evidencia(factura, cliente)))

    try:
        enviados = enviar_correo(
            destinatarios=destinatarios,
            asunto=asunto_factura(factura, cliente),
            html=_cuerpo_correo(session, factura, servicio, cliente, mensaje),
            adjuntos=adjuntos,
        )
    except AppError as exc:
        factura.envio_error = exc.message
        session.add(factura)
        session.commit()
        raise

    # En modo prueba el cliente no recibió nada: no cuenta como enviada (si no, "Enviar todas"
    # la saltaría cuando se quite el modo prueba).
    if not getattr(settings, "email_modo_prueba", False):
        factura.enviado_at = utcnow()
    factura.envio_destinatarios = enviados or destinatarios  # en modo prueba: el correo de prueba
    factura.envio_error = None
    session.add(factura)
    session.commit()
    session.refresh(factura)
    return factura


# --- Envío en bloque ("Enviar todas") ----------------------------------------

# La base de producción conserva facturas timbradas en el sandbox antes del paso a producción
# (ESTADO §1.1): nunca deben llegar a un cliente. El envío en bloque solo toma las de esta fecha
# en adelante (hora de México); las anteriores se siguen pudiendo enviar una por una.
ENVIO_EN_BLOQUE_DESDE = datetime(2026, 11, 3, tzinfo=MX)


def _motivo_no_enviable(factura: Factura, servicio: Servicio | None, cliente: Cliente) -> str | None:
    if factura.origen == ORIGEN_FACTURADOR:
        return "Es del Facturador Electrónico"
    if factura.estado != EstadoFactura.timbrada:
        return "No está vigente"
    if factura.enviado_at is not None:
        return "Ya se había enviado"
    if servicio is None:
        return "No tiene servicio"
    if servicio.timbrado_modo == "cero":
        return "Se timbró con $0 para cancelarse"
    if not cliente.emails_facturacion:
        return "El cliente no tiene correos de facturación"
    return None


def _candidatas(session: Session):
    desde = ENVIO_EN_BLOQUE_DESDE
    stmt = (
        select(Factura, Servicio, Cliente)
        .join(Servicio, Factura.servicio_id == Servicio.id)
        .join(Cliente, Factura.cliente_id == Cliente.id)
        .where(Factura.origen != ORIGEN_FACTURADOR)
        .where(Factura.estado == EstadoFactura.timbrada)
        .where(Factura.enviado_at.is_(None))
        .where(Factura.timbrado_at >= desde)
        .order_by(Factura.timbrado_at)
    )
    return session.exec(stmt).all()


def envio_pendiente(session: Session) -> dict:
    """Lo que enviaría "Enviar todas": facturas vigentes de la app, sin enviar al cliente."""
    settings = get_settings()
    filas = []
    for f, s, c in _candidatas(session):
        motivo = _motivo_no_enviable(f, s, c)
        if motivo == "Se timbró con $0 para cancelarse":
            continue
        filas.append({
            **_resumen(f, s, c),
            "destinatarios": c.emails_facturacion or [],
            "motivo_no_enviable": motivo,
        })
    modo_prueba = bool(getattr(settings, "email_modo_prueba", False))
    return {
        "modo_prueba": modo_prueba,
        "destino_prueba": (getattr(settings, "email_prueba_destino", None) or settings.email_reply_to) if modo_prueba else None,
        "copia": getattr(settings, "email_copia", None),
        "facturas": filas,
    }


def enviar_pendientes(session: Session, ids: list[uuid.UUID]) -> dict:
    """Envía cada factura a los correos de su cliente, una por una.

    Nunca dos veces: cada factura se bloquea (`FOR UPDATE SKIP LOCKED`) mientras se envía y se
    vuelve a revisar `enviado_at` ya bloqueada, así que dos clics o dos pestañas no la duplican.
    Un fallo no detiene las demás.
    """
    import time

    enviadas: list[dict] = []
    omitidas: list[dict] = []
    fallidas: list[dict] = []
    for i, fid in enumerate(dict.fromkeys(ids)):
        session.rollback()  # cada factura en su propia transacción
        factura = session.exec(
            select(Factura)
            .where(Factura.id == fid)
            .with_for_update(skip_locked=True)
            .execution_options(populate_existing=True)
        ).first()
        if factura is None:
            omitidas.append({"id": fid, "folio": None, "motivo": "Se está enviando en otra ventana o no existe"})
            continue
        folio = f"{factura.serie or ''}{factura.folio or ''}"
        servicio = session.get(Servicio, factura.servicio_id) if factura.servicio_id else None
        motivo = _motivo_no_enviable(factura, servicio, cliente_de(session, factura))
        if motivo:
            omitidas.append({"id": fid, "folio": folio, "motivo": motivo})
            session.rollback()
            continue
        if i and enviadas:
            time.sleep(0.6)  # Resend acepta ~2 correos por segundo
        try:
            factura = enviar(session, factura, None)
        except AppError as exc:
            session.rollback()
            fallidas.append({"id": fid, "folio": folio, "error": exc.message})
            continue
        except Exception as exc:  # noqa: BLE001 — p. ej. R2 caído al leer un acuse: sigue con las demás
            log.exception("Fallo al enviar la factura %s", fid)
            session.rollback()
            fallidas.append({"id": fid, "folio": folio, "error": str(exc) or exc.__class__.__name__})
            continue
        enviadas.append({"id": fid, "folio": folio, "destinatarios": factura.envio_destinatarios or []})
    return {"enviadas": enviadas, "omitidas": omitidas, "fallidas": fallidas}
