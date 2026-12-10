// Estadísticas — frecuencia de facturación por cliente (`GET /dashboard/frecuencia-clientes`).
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";

export type EstadoFrecuencia = "al_dia" | "tarde" | "inactivo" | "esporadico";

export interface FrecuenciaCliente {
  cliente_id: string;
  cliente: string;
  facturas: number;
  dias_con_factura: number;
  /** Mediana de días entre un día facturado y el siguiente ("cada cuántos días"); null con menos de 3. */
  cada_dias: number | null;
  promedio_dias: number | null;
  min_dias: number | null;
  max_dias: number | null;
  primera: string;
  ultima: string;
  dias_desde_ultima: number;
  estado: EstadoFrecuencia;
}

export interface Frecuencia {
  desde: string | null;
  hoy: string;
  items: FrecuenciaCliente[];
  resumen: { clientes: number; facturados_30_dias: number; tarde: number; inactivos: number };
}

export const useFrecuenciaClientes = (desde: string | null) =>
  useQuery({
    queryKey: ["dashboard", "frecuencia", desde],
    queryFn: () => api.get<Frecuencia>(`/api/v1/dashboard/frecuencia-clientes${desde ? `?desde=${desde}` : ""}`),
  });
