// Estadísticas — facturas por mes contra monto facturado (`GET /dashboard/estadisticas/facturas-por-mes`).
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";

export interface MesFacturas {
  mes: string; // YYYY-MM
  facturas: number;
  facturado: string; // subtotal, sin IVA
  promedio: string | null; // facturado / facturas
  en_curso: boolean;
}

export interface FacturasPorMes {
  items: MesFacturas[];
  promedio_periodo: string | null;
  facturas_promedio_mes: number | null;
  facturado_promedio_mes: string | null;
}

export const useFacturasPorMes = (meses: number) =>
  useQuery({
    queryKey: ["dashboard", "estadisticas", "facturas-por-mes", meses],
    queryFn: () => api.get<FacturasPorMes>(`/api/v1/dashboard/estadisticas/facturas-por-mes?meses=${meses}`),
  });

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const mesCorto = (mes: string) => MESES[Number(mes.slice(5)) - 1];
export const mesLargo = (mes: string) => `${mesCorto(mes)} ${mes.slice(0, 4)}`;
