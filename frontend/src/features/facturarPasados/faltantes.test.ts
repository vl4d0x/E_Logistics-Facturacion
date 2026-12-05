import { describe, expect, it } from "vitest";
import type { ServicioListItem } from "../servicios/types";
import { faltantes } from "./faltantes";

const base: ServicioListItem = {
  id: "s1",
  numero: 1,
  fecha: "2026-10-03",
  estado: "programado",
  estado_facturacion: "pendiente",
  timbrado_anticipado: false,
  cliente: "CHEMITAL",
  unidad_apodo: "Saveiro",
  operador_nombre: "Felipe",
  ruta_resumen: "A → B",
  viajes_total: 2,
  viajes_terminados: 0,
  acuses_requeridos: 1,
  acuses_completos: 0,
  reescaneos: 0,
  subtotal: null,
  peso_total_kg: 0,
  sin_carta_porte: false,
};

describe("faltantes", () => {
  it("lista acuse, carga y precio cuando no hay nada", () => {
    expect(faltantes(base)).toEqual(["acuse", "carga", "precio"]);
  });
  it("nada falta con acuse, carga y precio", () => {
    expect(faltantes({ ...base, acuses_completos: 1, peso_total_kg: 250, subtotal: 1650 })).toEqual([]);
  });
  it("sin Carta Porte no pide carga; un re-escaneo pedido cuenta como acuse faltante", () => {
    expect(faltantes({ ...base, acuses_completos: 1, reescaneos: 1, sin_carta_porte: true, subtotal: 900 })).toEqual([
      "acuse",
    ]);
  });
});
