// Una unidad con variantes (la RAM: amarilla o blanca) aparece en los selects como una opción por
// variante. El valor lleva las dos cosas: "<unidad_id>|<variante>".
import type { Unidad } from "./types";

export function valorUnidad(unidadId: string | null | undefined, variante?: string | null): string | null {
  if (!unidadId) return null;
  return variante ? `${unidadId}|${variante}` : unidadId;
}

export function partirUnidad(valor: string | null): { unidad_id: string | null; unidad_variante: string | null } {
  if (!valor) return { unidad_id: null, unidad_variante: null };
  const i = valor.indexOf("|");
  return i < 0 ? { unidad_id: valor, unidad_variante: null } : { unidad_id: valor.slice(0, i), unidad_variante: valor.slice(i + 1) };
}

/** `actual`: el valor elegido; si es una unidad con variantes todavía sin especificar, se conserva como opción. */
export function opcionesUnidad(unidades: Unidad[], actual: string | null, conPlaca = false) {
  return unidades.flatMap((u) => {
    const fin = conPlaca ? ` · ${u.placa}` : "";
    if (!u.variantes?.length) return [{ value: u.id, label: u.apodo + fin }];
    const opciones = u.variantes.map((v) => ({ value: `${u.id}|${v}`, label: v + fin }));
    return actual === u.id ? [{ value: u.id, label: `${u.apodo} (sin especificar)${fin}` }, ...opciones] : opciones;
  });
}
