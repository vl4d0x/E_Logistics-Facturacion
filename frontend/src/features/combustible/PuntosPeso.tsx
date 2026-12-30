// Carga contra rendimiento: un punto por unidad y mes. Un solo color; la unidad va en la etiqueta
// (si son pocos puntos) y siempre en el tooltip.
import { Text, Tooltip } from "@mantine/core";
import { mesLargo } from "../estadisticas/api";
import type { PuntoPeso } from "./api";

const ALTO = 220;

export function PuntosPeso({ puntos }: { puntos: PuntoPeso[] }) {
  const maxX = Math.max(1, ...puntos.map((p) => p.kg_promedio)) * 1.15;
  const maxY = Math.max(1, ...puntos.map((p) => p.km_litro)) * 1.15;
  const kg = (v: number) => `${Math.round(v).toLocaleString("es-MX")} kg`;
  return (
    <div>
      <Text size="10px" c="dimmed" mb={4}>
        km por litro
      </Text>
      <div style={{ display: "flex", gap: 6 }}>
        <div style={{ height: ALTO, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          {[maxY, maxY / 2, 0].map((v, i) => (
            <Text key={i} size="10px" c="dimmed" ta="right" lh={1}>
              {v.toFixed(v ? 1 : 0)}
            </Text>
          ))}
        </div>
        <div
          style={{
            position: "relative",
            flex: 1,
            height: ALTO,
            borderLeft: "1px solid var(--el-line)",
            borderBottom: "1px solid var(--el-line)",
          }}
        >
          {puntos.map((p) => {
            const x = (p.kg_promedio / maxX) * 100;
            return (
              <Tooltip
                key={`${p.unidad}-${p.mes}`}
                withArrow
                label={`${p.unidad} · ${mesLargo(p.mes)}: ${kg(p.kg_promedio)} por servicio, ${p.km_litro.toFixed(1)} km/L`}
              >
                <div
                  style={{
                    position: "absolute",
                    left: `${x}%`,
                    bottom: `${(p.km_litro / maxY) * 100}%`,
                    transform: "translate(-50%, 50%)",
                    padding: 7,
                  }}
                >
                  <div style={{ width: 12, height: 12, borderRadius: 6, background: "#2f6fdd", border: "2px solid var(--el-surface)" }} />
                  {puntos.length <= 8 && (
                    <Text
                      size="10px"
                      style={{ position: "absolute", whiteSpace: "nowrap", top: 5, ...(x > 60 ? { right: 22 } : { left: 22 }) }}
                    >
                      {p.unidad}
                    </Text>
                  )}
                </div>
              </Tooltip>
            );
          })}
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4, paddingLeft: 26 }}>
        <Text size="10px" c="dimmed">0</Text>
        <Text size="10px" c="dimmed">kg promedio por servicio</Text>
        <Text size="10px" c="dimmed">{kg(maxX)}</Text>
      </div>
    </div>
  );
}
