import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";

export interface Carga {
  id: string;
  fecha: string;
  litros: string;
  precio_litro: string;
  importe: string;
}

export interface ServicioGasolina {
  servicio_id: string;
  numero: number;
  fecha: string;
  cliente: string;
  destinos: string;
  unidad: string | null;
  operador: string | null;
  km: number | null;
  cargas: Carga[];
}

export interface NuevaCarga {
  servicioId: string;
  id: string;
  fecha: string;
  litros: number;
  importe: number;
}

const KEY = ["combustible"];

export const useGasolina = () =>
  useQuery({ queryKey: KEY, queryFn: () => api.get<{ items: ServicioGasolina[] }>("/api/v1/combustible") });

export function useAgregarCarga() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ servicioId, ...body }: NuevaCarga) => api.post<Carga>(`/api/v1/servicios/${servicioId}/cargas`, body),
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
