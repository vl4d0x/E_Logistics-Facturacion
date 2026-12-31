"""DTOs de entrada/salida — `03-api-contract §6`."""
import uuid
from datetime import date, datetime, time
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.servicios.models import EstadoFacturacion, EstadoServicio, EstadoViaje, TipoViaje

_TIPOS_CON_ORIGEN = (TipoViaje.recoleccion, TipoViaje.recoleccion_entrega)


def _normalizar_cp(v: str | None) -> str | None:
    if v is None:
        return None
    v = str(v).strip()
    if not v:
        return None
    if not (len(v) == 5 and v.isdigit()):
        raise ValueError("El código postal debe tener 5 dígitos")
    return v


# --- Viaje / mercancías ------------------------------------------------------
class ViajeMercanciaIn(BaseModel):
    mercancia_frecuente_id: uuid.UUID
    cantidad: Decimal = Decimal(1)
    peso_kg: float


class ViajeMercanciaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    mercancia_frecuente_id: uuid.UUID | None
    descripcion: str
    bienes_transp: str
    clave_unidad: str
    unidad_desc: str | None
    cantidad: Decimal
    peso_kg: float


class ViajeCreate(BaseModel):
    tipo: TipoViaje
    fecha: date | None = None
    origen_lugar_id: uuid.UUID | None = None
    destino_lugar_id: uuid.UUID | None = None
    distancia_km: float | None = None
    origen_cp: str | None = None  # CP distinto al del lugar, solo para este viaje
    destino_cp: str | None = None
    notas_admin: str | None = None
    hora_salida_programada: time | None = None
    hora_llegada_programada: time | None = None
    mercancias: list[ViajeMercanciaIn] | None = None

    @field_validator("origen_cp", "destino_cp")
    @classmethod
    def _cp(cls, v: str | None) -> str | None:
        return _normalizar_cp(v)

    @model_validator(mode="after")
    def _check_origen_destino(self) -> "ViajeCreate":
        if self.tipo == TipoViaje.recoleccion and self.origen_lugar_id is None:
            raise ValueError("Una recolección necesita origen_lugar_id")
        if self.tipo == TipoViaje.entrega and self.destino_lugar_id is None:
            raise ValueError("Una entrega necesita destino_lugar_id")
        if self.tipo == TipoViaje.recoleccion_entrega and (
            self.origen_lugar_id is None or self.destino_lugar_id is None
        ):
            raise ValueError("Recolección y entrega necesita origen_lugar_id y destino_lugar_id")
        return self


class ViajeUpdate(BaseModel):
    tipo: TipoViaje | None = None
    fecha: date | None = None
    origen_lugar_id: uuid.UUID | None = None
    destino_lugar_id: uuid.UUID | None = None
    distancia_km: float | None = None
    origen_cp: str | None = None  # CP distinto al del lugar, solo para este viaje
    destino_cp: str | None = None
    notas_admin: str | None = None
    hora_salida_programada: time | None = None
    hora_llegada_programada: time | None = None

    @field_validator("origen_cp", "destino_cp")
    @classmethod
    def _cp(cls, v: str | None) -> str | None:
        return _normalizar_cp(v)


class LugarResumen(BaseModel):
    id: uuid.UUID
    nombre: str
    codigo_postal: str
    # Dirección completa (opcional): solo se llena para `GET /operador/servicios`
    # (`03 §7`: "lugares completos (nombre, dirección, referencia)") — el admin no la
    # necesita en el resumen, pero no estorba tenerla disponible.
    calle: str | None = None
    num_exterior: str | None = None
    colonia: str | None = None
    municipio: str | None = None
    estado: str | None = None
    referencia: str | None = None
    rfc_remitente_destinatario: str | None = None
    nombre_remitente_destinatario: str | None = None


class AcuseOut(BaseModel):
    id: uuid.UUID
    tipo: str
    url: str | None  # URL firmada de corta duración (`03-api-contract §1`); nunca la key cruda
    mime: str | None
    pagina: int
    referencia: str | None
    subido_at: datetime


class ReescaneoOut(BaseModel):
    motivo: str | None
    solicitado_at: datetime
    solicitado_por: str | None  # nombre del usuario


class ReescaneoIn(BaseModel):
    motivo: str | None = None


class ViajeOut(BaseModel):
    id: uuid.UUID
    orden: int
    tipo: TipoViaje
    estado: EstadoViaje
    fecha: date
    origen: LugarResumen | None
    destino: LugarResumen | None
    hora_salida_programada: time | None
    hora_llegada_programada: time | None
    distancia_km: float | None
    origen_cp: str | None = None
    destino_cp: str | None = None
    km_reportado: float | None
    hora_llegada: time | None
    terminado_at: datetime | None
    notas_admin: str | None
    notas_operador: str | None
    mercancias: list[ViajeMercanciaOut]
    acuses: list[AcuseOut]
    acuse_requerido: bool
    acuse_completo: bool
    reescaneo: ReescaneoOut | None = None
    sin_acuse: bool = False



# --- Servicio ----------------------------------------------------------------
class ServicioCreate(BaseModel):
    cliente_id: uuid.UUID
    unidad_id: uuid.UUID
    unidad_variante: str | None = None
    operador_id: uuid.UUID
    fecha: date
    subtotal: Decimal | None = None
    notas: str | None = None
    timbrado_anticipado: bool = False
    timbrado_modo: Literal["precio", "cero"] = "precio"
    sin_carta_porte: bool = False
    viajes: list[ViajeCreate]

    @model_validator(mode="after")
    def _check(self) -> "ServicioCreate":
        if not self.viajes:
            raise ValueError("Un servicio necesita al menos un viaje")
        if sum(1 for v in self.viajes if v.tipo in _TIPOS_CON_ORIGEN) > 1:
            raise ValueError("Un servicio solo puede tener un origen")
        if (
            self.timbrado_anticipado
            and self.timbrado_modo == "precio"
            and not (self.subtotal and self.subtotal > 0)
        ):
            raise ValueError("timbrado_anticipado exige subtotal > 0")
        return self


class UnidadVarianteIn(BaseModel):
    variante: str | None = None


class ServicioUpdate(BaseModel):
    unidad_id: uuid.UUID | None = None
    unidad_variante: str | None = None
    operador_id: uuid.UUID | None = None
    fecha: date | None = None
    subtotal: Decimal | None = None
    notas: str | None = None
    timbrado_anticipado: bool | None = None
    timbrado_modo: Literal["precio", "cero"] | None = None


class ClienteResumen(BaseModel):
    id: uuid.UUID
    nombre_comercial: str
    modo_acuse: str
    regimen_receptor: str


class UnidadResumen(BaseModel):
    id: uuid.UUID
    apodo: str
    tipo_medidor: str
    num_barras: int | None
    variante: str | None = None
    variantes: list[str] = []


class OperadorResumen(BaseModel):
    id: uuid.UUID
    nombre: str


class ServicioDetalleOut(BaseModel):
    id: uuid.UUID
    numero: int
    fecha: date
    estado: EstadoServicio
    estado_facturacion: EstadoFacturacion
    timbrado_anticipado: bool
    timbrado_modo: str = "precio"
    sin_carta_porte: bool = False
    cliente: ClienteResumen
    unidad: UnidadResumen
    operador: OperadorResumen
    subtotal: Decimal | None
    notas: str | None
    viajes: list[ViajeOut]
    factura_vigente: dict | None = None
    datos_fiscales_bloqueados: bool
    acciones_permitidas: list[str]
    # Fase 3 — `OperatorReportCard` (`05 §5`, H3.7). `None`/`[]` hasta que el operador
    # registre la inspección/cierre; el router los llena vía `operacion.service`.
    inspeccion: dict | None = None
    cierre: dict | None = None
    cargas: list[dict] = []
    combustible_total: dict | None = None
    # Solo poblado en `GET /operador/servicios` (`03 §7`): catálogo del cliente sin
    # claves SAT, para que el operador elija por nombre.
    mercancias_cliente: list[dict] | None = None


class ServicioSimilarOut(BaseModel):
    servicio_id: uuid.UUID
    numero: int
    fecha: date
    dias: int  # negativo = antes
    facturado: bool
    destinos: list[str]


class ServicioConRefOut(BaseModel):
    servicio_id: uuid.UUID
    numero: int
    fecha: date
    factura_folio: str | None = None


class RefRepetidaOut(BaseModel):
    ref: str
    servicios: list[ServicioConRefOut]


class ServicioListItemOut(BaseModel):
    id: uuid.UUID
    numero: int
    fecha: date
    estado: EstadoServicio
    estado_facturacion: EstadoFacturacion
    timbrado_anticipado: bool
    cliente: str
    unidad_apodo: str
    operador_nombre: str
    ruta_resumen: str
    viajes_total: int
    viajes_terminados: int
    acuses_requeridos: int
    acuses_completos: int
    reescaneos: int = 0  # entregas con la etiqueta "Re-escaneo"
    subtotal: Decimal | None
    peso_total_kg: float = 0  # suma de la carga (mercancías) de todos los viajes
    sin_carta_porte: bool = False
    # Factura vigente (timbrada o con cancelación en espera), para "Facturar pasados" → Facturados.
    factura_id: uuid.UUID | None = None
    factura_folio: str | None = None  # serie + folio, p. ej. "ELG12"
    factura_estado: str | None = None
    factura_total: Decimal | None = None
    factura_enviado_at: datetime | None = None
    factura_destinatarios: list[str] | None = None  # a quién se envió (o el último intento)
    factura_envio_error: str | None = None
    # Mismo destino 1 o 2 días antes o después (solo en las vistas de "Facturar pasados").
    similares: list[ServicioSimilarOut] = []
    # La misma REF ya está en otro servicio del cliente (mismas vistas).
    refs_repetidas: list[RefRepetidaOut] = []


class ConteosOut(BaseModel):
    programados: int
    en_curso: int
    por_facturar: int
    facturados: int
    cancelados: int


class DuplicarServicioIn(BaseModel):
    fecha: date


class CancelarServicioIn(BaseModel):
    motivo: str


class TerminarEnBloqueIn(BaseModel):
    servicio_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)


class TerminarEnBloqueItemOut(BaseModel):
    servicio_id: uuid.UUID
    numero: int | None = None
    ok: bool
    viajes_terminados: int = 0
    error: str | None = None


class TerminarEnBloqueOut(BaseModel):
    resultados: list[TerminarEnBloqueItemOut]


class OrdenViajesIn(BaseModel):
    viaje_ids: list[uuid.UUID]


class TerminarViajeIn(BaseModel):
    mercancias: list[ViajeMercanciaIn] | None = None
    hora_llegada: time | None = None
    notas_operador: str | None = None
    referencia_acuse: str | None = None
    client_action_id: uuid.UUID | None = None
    acuse_omitido: bool = False  # el operador terminó sin escanear: la entrega queda en "Re-escaneo"


class AcuseReferenciaIn(BaseModel):
    referencia: str


class DistanciaSugeridaOut(BaseModel):
    distancia_km: float | None
    fuente: Literal["cliente", "por_defecto"] | None
    # False = estimación (70 km por defecto): la UI la marca como "no confirmado".
    confirmado: bool = False


class SinAcuseIn(BaseModel):
    sin_acuse: bool


class FolioViajeIn(BaseModel):
    folio: str | None = None  # vacío = quitar el folio del viaje
