import { describe, expect, it } from "vitest";
import type { RelacionFila } from "./api";
import { deCada100, sinVaciosAlInicio, sumarMeses, topeRedondo } from "./Relacion";

const fila = (nombre: string, cobrado: number, gasolina: number, servicios: number): RelacionFila => ({
  nombre, cobrado, gasolina, servicios, meses: [{ mes: "2026-11", en_curso: false, cobrado, gasolina, servicios }],
});

describe("cobrado contra gasolina", () => {
  it("lo dice en pesos de cada 100", () => {
    expect(deCada100(fila("A", 2000, 500, 1))).toBe("De cada $100 cobrados, $25 son gasolina");
    expect(deCada100(fila("A", 0, 500, 0))).toBe("Sin facturas en este periodo");
    expect(deCada100(fila("A", 2000, 0, 1))).toBe("Sin gasolina capturada");
  });
  it("quita los meses sin datos del principio, no los de en medio", () => {
    const m = (mes: string, cobrado: number) => ({ mes, en_curso: false, cobrado, gasolina: 0, servicios: 0 });
    expect(sinVaciosAlInicio([m("a", 0), m("b", 5), m("c", 0)]).map((x) => x.mes)).toEqual(["b", "c"]);
  });
  it("usa topes redondos en el eje", () => {
    expect([222467, 101, 12, 5, 1].map(topeRedondo)).toEqual([300000, 200, 20, 6, 2]);
  });
  it("suma todos por mes", () => {
    expect(sumarMeses([fila("A", 100, 10, 1), fila("B", 200, 30, 2)])[0]).toMatchObject({ cobrado: 300, gasolina: 40, servicios: 3 });
    expect(sumarMeses([])).toEqual([]);
  });
});
