import { describe, expect, it } from "vitest";
import type { Unidad } from "./types";
import { opcionesUnidad, partirUnidad, valorUnidad } from "./unidadOpciones";

const ram = { id: "r", apodo: "RAM", placa: "P1", variantes: ["RAM AMARILLA", "RAM BLANCA"] } as Unidad;
const nissan = { id: "n", apodo: "NISSAN", placa: "P2", variantes: [] } as unknown as Unidad;

describe("unidad con variantes", () => {
  it("ofrece una opción por variante y no la unidad sola", () => {
    expect(opcionesUnidad([ram, nissan], null).map((o) => o.label)).toEqual(["RAM AMARILLA", "RAM BLANCA", "NISSAN"]);
  });
  it("conserva la unidad sin especificar si así estaba guardada", () => {
    expect(opcionesUnidad([ram], "r")[0]).toEqual({ value: "r", label: "RAM (sin especificar)" });
  });
  it("va y vuelve", () => {
    expect(partirUnidad(valorUnidad("r", "RAM BLANCA"))).toEqual({ unidad_id: "r", unidad_variante: "RAM BLANCA" });
    expect(partirUnidad(valorUnidad("n"))).toEqual({ unidad_id: "n", unidad_variante: null });
  });
});
