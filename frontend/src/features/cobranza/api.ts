// Fase 5 — cobranza y REP (`03-api-contract §11`).
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../../lib/api";

export interface ClienteCobranza {
  cliente: { id: string; nombre_comercial: string };
  saldo: string;
  facturas_abiertas: number;
  saldo_vencido: string;
  factura_mas_antigua: string | null;
  canceladas?: number; // con "Contar canceladas": cuántas de las contadas están canceladas o en espera
}

export interface FacturaCobranza {
  id: string;
  folio: string;
  uuid_fiscal: string | null;
  cliente_nombre: string;
  fecha_emision: string | null;
  origen?: "app" | "facturador";
  servicio: { id: string; numero: number; ruta_resumen: string } | null; // null: del Facturador Electrónico
  total: string;
  saldo_insoluto: string;
  estado_cobro: "pendiente" | "parcial" | "pagada";
  dias_transcurridos: number;
  vencida: boolean;
  estado?: "timbrada" | "cancelada" | "cancelacion_pendiente";
}

export interface CancelacionItem {
  id: string;
  folio: string;
  origen: "app" | "facturador";
  cliente: string;
  fecha_emision: string | null;
  total: string;
  /** aceptada = cancelada · en_proceso = esperando al cliente · rechazada = el cliente no aceptó y sigue vigente */
  estatus: "aceptada" | "en_proceso" | "rechazada";
  motivo: string | null;
  solicitada_at: string | null;
  cancelada_at: string | null;
  consultada_at: string | null;
  refacturada_a: string | null;
  error_consulta: string | null;
}

export interface Cancelaciones {
  items: CancelacionItem[];
  en_proceso: number;
  consultado: boolean;
}

export interface FacturaCandidato {
  factura_id: string;
  folio: string;
  fecha_emision: string | null;
  total: string;
  saldo: string;
  origen?: "app" | "facturador";
  servicio: { id: string; numero: number; fecha: string | null; ruta_resumen: string } | null;
}

export interface Candidato {
  factura_ids: string[];
  facturas: FacturaCandidato[];
  aplicaciones: { factura_id: string; monto: string }[];
  suma: string;
  etiquetas: string[];
  explicacion: string;
  diferencia: string | null;
  factura_parcial_id: string | null;
}

export interface Sugerencias {
  objetivo: string;
  saldo_total_cliente: string;
  exactas: Candidato[];
  total_exactas: number;
  ambigua: boolean;
  nota_montos_iguales: boolean;
  aproximadas: Candidato[];
  fifo_parcial: Candidato | null;
  excede_saldo: string | null;
  busqueda_completa: boolean;
  facturas_consideradas: number;
}

export interface Rep {
  id: string;
  pago_id: string;
  estado: "timbrado" | "cancelacion_pendiente" | "cancelado" | "error";
  uuid_fiscal: string | null;
  serie: string | null;
  folio: string | null;
  fecha_emision: string | null;
  pdf_url: string | null;
  xml_url: string | null;
  error_detalle: string | null;
  enviado_at: string | null;
}

export interface PagoResumen {
  id: string;
  cliente: { id: string; nombre_comercial: string };
  fecha_pago: string;
  monto: string;
  forma_pago: string;
  num_operacion: string | null;
  estado: "registrado" | "aplicado" | "rep_emitido";
  notas: string | null;
  vence_rep: string;
  rep_pendiente: boolean;
  dias_para_vencer: number | null;
  rep_vigente: Rep | null;
  acciones_permitidas: string[];
}

export interface PagoDetalle extends PagoResumen {
  aplicaciones: {
    factura_id: string;
    folio: string;
    monto: string;
    num_parcialidad: number;
    saldo_anterior: string;
    saldo_insoluto: string;
  }[];
  reps: Rep[];
  tiene_comprobante: boolean;
}

export interface PagoPayload {
  cliente_id: string;
  fecha_pago: string;
  monto: string;
  forma_pago: string;
  num_operacion?: string;
  notas?: string;
  aplicaciones?: { factura_id: string; monto: string }[];
  emitir_rep?: boolean;
}

const toastError = (title: string) => (err: unknown) =>
  notifications.show({
    color: "red",
    title,
    message: err instanceof ApiError ? err.message : "Error inesperado",
  });

export const useCobranzaClientes = (incluirCanceladas = false) =>
  useQuery({
    queryKey: ["cobranza", "clientes", incluirCanceladas],
    queryFn: () =>
      api.get<ClienteCobranza[]>(`/api/v1/cobranza/clientes${incluirCanceladas ? "?incluir_canceladas=true" : ""}`),
  });

/** Facturas (desde 2026) con cancelación y su estatus; `consultar` pregunta a Facturama (solo lectura). */
export function useCancelaciones(habilitado: boolean) {
  return useQuery({
    queryKey: ["cobranza", "cancelaciones"],
    queryFn: () => api.get<Cancelaciones>("/api/v1/cobranza/cancelaciones"),
    enabled: habilitado,
  });
}

export function useConsultarCancelaciones() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<Cancelaciones>("/api/v1/cobranza/cancelaciones/consultar", {}),
    onSuccess: (data) => {
      client.setQueryData(["cobranza", "cancelaciones"], data);
      client.invalidateQueries({ queryKey: ["cobranza", "clientes"] });
      client.invalidateQueries({ queryKey: ["cobranza", "facturas"] });
      client.invalidateQueries({ queryKey: ["facturas"] });
    },
    onError: toastError("No se pudo consultar el estatus"),
  });
}

export function useCobranzaFacturas(
  clienteId: string | null,
  estados: string,
  mes?: string | null,
  anio?: string | null,
  incluirCanceladas = false,
) {
  const params = new URLSearchParams({ estado_cobro: estados });
  if (clienteId) params.set("cliente_id", clienteId);
  if (mes) params.set("mes_emision", mes);
  if (anio) params.set("anio", anio);
  if (incluirCanceladas) params.set("incluir_canceladas", "true");
  return useQuery({
    queryKey: ["cobranza", "facturas", clienteId, estados, mes, anio, incluirCanceladas],
    queryFn: () => api.get<FacturaCobranza[]>(`/api/v1/cobranza/facturas?${params}`),
  });
}

export function useSugerencias(clienteId: string | null, monto: number | null) {
  return useQuery({
    queryKey: ["cobranza", "sugerencias", clienteId, monto],
    enabled: !!clienteId && !!monto && monto > 0,
    queryFn: () =>
      api.post<Sugerencias>("/api/v1/cobranza/sugerencias", { cliente_id: clienteId, monto: (monto as number).toFixed(2) }),
  });
}

export const usePagos = (soloPendientes = false) =>
  useQuery({
    queryKey: ["pagos", "list", soloPendientes],
    queryFn: () => api.get<PagoResumen[]>(`/api/v1/pagos${soloPendientes ? "?rep_pendiente=true" : ""}`),
  });

export const usePago = (id: string) =>
  useQuery({ queryKey: ["pagos", "detail", id], queryFn: () => api.get<PagoDetalle>(`/api/v1/pagos/${id}`) });

/** Comprobante de pago (REP) ya timbrado, para la pestaña Comprobantes. */
export interface Comprobante {
  id: string;
  pago_id: string;
  folio: string;
  estado: "timbrado" | "cancelacion_pendiente" | "cancelado";
  uuid_fiscal: string | null;
  fecha_emision: string | null;
  cliente: { id: string; nombre_comercial: string; rfc: string };
  emails_cliente: string[];
  fecha_pago: string;
  forma_pago: string;
  num_operacion: string | null;
  monto: string;
  facturas: { id: string | null; folio: string; num_parcialidad: string | null; pagado: string; saldo: string }[];
  enviado_at: string | null;
  cancelacion_solicitada_at: string | null;
  cancelado_at: string | null;
  cancelacion_rechazada: boolean;
  de_prueba: boolean;
  falta_reponer: boolean;
}

export const useComprobantes = () =>
  useQuery({
    queryKey: ["reps", "list"],
    queryFn: () =>
      api.get<{ items: Comprobante[]; emisor_rfc: string | null; email_modo_prueba: boolean }>("/api/v1/reps"),
  });

function useInvalidar() {
  const client = useQueryClient();
  return () => {
    client.invalidateQueries({ queryKey: ["cobranza"] });
    client.invalidateQueries({ queryKey: ["pagos"] });
    client.invalidateQueries({ queryKey: ["reps"] });
    client.invalidateQueries({ queryKey: ["facturas"] });
  };
}

export function useCrearPago() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (payload: PagoPayload) => api.post<PagoDetalle>("/api/v1/pagos", payload),
    onSuccess: () => {
      invalidar();
      notifications.show({ color: "green", message: "Pago registrado" });
    },
    onError: toastError("No se pudo registrar el pago"),
  });
}

function usePost<TBody = undefined>(path: (id: string) => string, mensaje: string, fallo: string) {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body?: TBody }) => api.post<unknown>(path(id), body),
    onSuccess: () => {
      invalidar();
      notifications.show({ color: "green", message: mensaje });
    },
    onError: toastError(fallo),
  });
}

export const useGenerarRep = () => usePost((id) => `/api/v1/pagos/${id}/rep`, "REP generado", "No se pudo generar el REP");
export const useRevertirPago = () => usePost((id) => `/api/v1/pagos/${id}/revertir`, "Pago revertido", "No se pudo revertir");
export const useEnviarRep = () =>
  usePost<{ to?: string[] }>((id) => `/api/v1/reps/${id}/enviar`, "REP enviado", "No se pudo enviar el REP");
export const useCancelarRep = () =>
  usePost<{ motivo: string }>((id) => `/api/v1/reps/${id}/cancelar`, "Cancelación solicitada", "No se pudo cancelar el REP");
export const useActualizarEstatusRep = () =>
  usePost((id) => `/api/v1/reps/${id}/actualizar-estatus`, "Estatus actualizado", "No se pudo actualizar el estatus");

export const centavos = (v: string | number) => Math.round(Number(v) * 100);
export const pesos = (v: string | number) =>
  Number(v).toLocaleString("es-MX", { style: "currency", currency: "MXN" });
