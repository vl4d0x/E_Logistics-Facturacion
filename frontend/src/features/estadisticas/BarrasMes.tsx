// Barras por mes en HTML (sin librerías): una barra por mes, una sola escala desde 0, línea de
// referencia opcional (el promedio del periodo), tooltip por barra y el mes en curso más tenue.
import { Stack, Text, Tooltip } from "@mantine/core";
import type { ReactNode } from "react";
import { mesCorto } from "./api";

interface MesBase {
  mes: string; // YYYY-MM
  en_curso: boolean;
}

interface Props<T extends MesBase> {
  items: T[];
  valor: (m: T) => number | null;
  color: (m: T) => string;
  tooltip: (m: T) => ReactNode;
  referencia?: number | null;
  etiquetaReferencia?: string;
  alto: number;
  /** Etiqueta directa encima de la barra (selectiva: solo las que se indiquen). */
  etiqueta?: (m: T, i: number) => string | null;
}

export function BarrasMes<T extends MesBase>({ items, valor, color, tooltip, referencia, etiquetaReferencia, alto, etiqueta }: Props<T>) {
  const max = Math.max(1, referencia ?? 0, ...items.map((m) => valor(m) ?? 0)) * 1.12;
  const cada = items.length > 36 ? 6 : items.length > 18 ? 3 : items.length > 12 ? 2 : 1; // etiquetas de mes que caben
  const y = (v: number) => (v / max) * alto;
  return (
    <Stack gap={4}>
      <div style={{ position: "relative", height: alto, display: "flex", alignItems: "flex-end", gap: 2 }}>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 1, background: "var(--el-line)" }} />
        {referencia != null && (
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: y(referencia),
              borderTop: "1.5px dashed var(--el-muted)",
              zIndex: 1,
              pointerEvents: "none",
            }}
          >
            {etiquetaReferencia && (
              <Text
                size="10px"
                c="dimmed"
                style={{ position: "absolute", right: 0, bottom: 2, background: "var(--el-surface)", padding: "0 4px" }}
              >
                {etiquetaReferencia}
              </Text>
            )}
          </div>
        )}
        {items.map((m, i) => {
          const v = valor(m);
          const texto = etiqueta?.(m, i);
          return (
            <Tooltip key={m.mes} label={tooltip(m)} withArrow openDelay={60}>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: "100%",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "flex-end",
                  position: "relative",
                }}
              >
                {texto && (
                  <Text
                    size="10px"
                    fw={600}
                    style={{
                      whiteSpace: "nowrap",
                      position: "absolute",
                      left: "50%",
                      transform: "translateX(-50%)",
                      bottom: (v ? Math.max(2, y(v)) : 0) + 2,
                    }}
                  >
                    {texto}
                  </Text>
                )}
                <div
                  style={{
                    height: v ? Math.max(2, y(v)) : 0,
                    background: color(m),
                    opacity: m.en_curso ? 0.4 : 1,
                    borderRadius: "4px 4px 0 0",
                    maxWidth: 36,
                    width: "100%",
                    margin: "0 auto",
                  }}
                />
              </div>
            </Tooltip>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 2 }}>
        {items.map((m, i) => (
          <Text key={m.mes} size="10px" c="dimmed" ta="center" style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap" }}>
            {(Number(m.mes.slice(5)) - 1) % cada === 0
              ? `${mesCorto(m.mes)}${m.mes.endsWith("-01") || (i === 0 && cada === 1) ? ` ’${m.mes.slice(2, 4)}` : ""}`
              : ""}
            {m.en_curso ? "*" : ""}
          </Text>
        ))}
      </div>
    </Stack>
  );
}
