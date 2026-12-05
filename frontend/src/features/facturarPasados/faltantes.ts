// Qué le falta a un servicio pasado para poder facturarse (lo que se ve en la tabla sin abrirlo).
import type { ServicioListItem } from "../servicios/types";

export type Faltante = "acuse" | "carga" | "precio";

export function faltantes(s: ServicioListItem): Faltante[] {
  const falta: Faltante[] = [];
  if (s.acuses_completos < s.acuses_requeridos || (s.reescaneos ?? 0) > 0) falta.push("acuse");
  if (!s.sin_carta_porte && !((s.peso_total_kg ?? 0) > 0)) falta.push("carga");
  if (!(Number(s.subtotal) > 0)) falta.push("precio");
  return falta;
}

export const ETIQUETA_FALTANTE: Record<Faltante, string> = { acuse: "Acuse", carga: "Carga", precio: "Precio" };
