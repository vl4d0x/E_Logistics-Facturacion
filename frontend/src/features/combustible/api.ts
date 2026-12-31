import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";

export interface Carga {
  id: string;
  fecha: string;
  litros: string;
  precio_litro: string;
  importe: string;
  odometro_km: number | null;
  tanque_lleno: boolean | null;
  estimado: boolean;
  nota: string | null;
  fuente: string | null;
}

/** Un servicio de la app, o una carga del historial de Excel sin servicio (`servicio_id` null). */
export interface ServicioGasolina {
  clave: string;
  servicio_id: string | null;
  numero: number | null;
  fecha: string;
  cliente: string;
  destinos: string;
  unidad: string | null;
  operador: string | null;
  km: number | null;
  cargas: Carga[];
}

export interface DatosCarga {
  fecha: string;
  litros: number;
  importe: number;
  odometro_km: number | null;
  tanque_lleno: boolean;
}

export interface GuardarCarga extends DatosCarga {
  servicioId: string | null;
  id: string;
  editar: boolean;
}

/** Suma de servicios; gasto y litros "estimados" = repartidos por km. */
interface Resumen {
  servicios: number;
  servicios_medibles: number;
  km: number;
  km_medibles: number;
  facturado_medible: number;
  gasto_estimado: number;
  litros_estimados: number;
  facturado: number;
  km_litro: number | null;
  costo_km: number | null;
  pct_facturado: number | null;
}

export interface MesGasolina {
  mes: string;
  en_curso: boolean;
  gasto: number;
  facturado: number;
  facturas: number;
  pct_facturado: number | null;
  precio_litro: number | null;
}

export interface DetalleServicio {
  servicio_id: string | null;
  numero: number | null;
  fecha: string;
  cliente: string;
  destinos: string;
  operador: string | null;
  km: number | null;
  costo_estimado: number | null;
  cargas: Carga[];
}

export interface UnidadGasolina extends Resumen {
  unidad: string;
  gasto: number;
  litros: number;
  km_litro_tanque_lleno: number | null;
  detalle: DetalleServicio[];
}

export interface PuntoPeso {
  unidad: string;
  mes: string;
  kg_promedio: number;
  km_litro: number;
}

export interface MesRelacion {
  mes: string;
  en_curso: boolean;
  cobrado: number;
  gasolina: number;
  servicios: number;
}

/** Lo cobrado contra la gasolina de un cliente o una camioneta. */
export interface RelacionFila {
  nombre: string;
  cobrado: number;
  gasolina: number;
  servicios: number;
  meses: MesRelacion[];
}

export interface Analisis {
  comparar: { clientes: RelacionFila[]; unidades: RelacionFila[] };
  opciones: { meses: string[]; unidades: string[]; clientes: string[] };
  resumen: Resumen & {
    gasto: number;
    litros: number;
    gasto_es_estimado: boolean;
    servicios_sin_km: number;
  };
  meses: MesGasolina[];
  unidades: UnidadGasolina[];
  clientes: (Resumen & { cliente: string })[];
  destinos: {
    destinos: string;
    servicios: number;
    km_promedio: number | null;
    costo_promedio: number | null;
    facturado_promedio: number | null;
    pct_facturado: number | null;
  }[];
  peso: PuntoPeso[];
}

const KEY = ["combustible"];

export const useGasolina = () =>
  useQuery({ queryKey: KEY, queryFn: () => api.get<{ items: ServicioGasolina[] }>("/api/v1/combustible") });

export const useAnalisisGasolina = (periodo: string, unidad: string | null, cliente: string | null) =>
  useQuery({
    queryKey: [...KEY, "analisis", periodo, unidad, cliente],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const p = new URLSearchParams({ periodo });
      if (unidad) p.set("unidad", unidad);
      if (cliente) p.set("cliente", cliente);
      return api.get<Analisis>(`/api/v1/combustible/analisis?${p}`);
    },
  });

export function useGuardarCarga() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ servicioId, id, editar, ...datos }: GuardarCarga) =>
      editar
        ? api.put<Carga>(`/api/v1/combustible/cargas/${id}`, datos)
        : api.post<Carga>(`/api/v1/servicios/${servicioId}/cargas`, { id, ...datos }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: KEY }), qc.invalidateQueries({ queryKey: ["servicios"] })]),
  });
}

export function useEliminarCarga() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/v1/cargas/${id}`),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: KEY }), qc.invalidateQueries({ queryKey: ["servicios"] })]),
  });
}
