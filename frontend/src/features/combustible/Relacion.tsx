// "Cobrado contra gasolina" por cliente o por camioneta. A la izquierda, una barra por cada uno: la gris
// es lo cobrado y la parte azul es lo que se fue en gasolina (misma escala en pesos). A la derecha, el
// elegido mes por mes. Los servicios van en su propia línea: encimarlos con los pesos haría parecer que
// los cruces significan algo.
import { Group, Stack, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { Card } from "../../components/Card";
import { pesos } from "../../lib/money";
import { mesCorto, mesLargo } from "../estadisticas/api";
import type { MesRelacion, RelacionFila } from "./api";

const COBRADO = "#8a919c";
const GASOLINA = "#2f6fdd";
const SERVICIOS = "#1f7a4d";

const MARGEN = 58; // espacio de los números del eje, para que no tapen el primer punto

const corto = (v: number) => pesos(v).replace(/\.\d\d$/, "");
const servicios = (n: number) => `${n.toLocaleString("es-MX")} ${n === 1 ? "servicio" : "servicios"}`;

/** Suma varias filas mes por mes ("Todos"). */
export function sumarMeses(filas: RelacionFila[]): MesRelacion[] {
  if (!filas.length) return [];
  return filas[0].meses.map((m, i) => ({
    ...m,
    cobrado: filas.reduce((a, f) => a + f.meses[i].cobrado, 0),
    gasolina: filas.reduce((a, f) => a + f.meses[i].gasolina, 0),
    servicios: filas.reduce((a, f) => a + f.meses[i].servicios, 0),
  }));
}

/** Sin los meses del principio donde no hay nada: ahí no fue cero, es que no hay datos. */
export function sinVaciosAlInicio(meses: MesRelacion[]): MesRelacion[] {
  const i = meses.findIndex((m) => m.cobrado || m.gasolina || m.servicios);
  return i < 0 ? meses : meses.slice(i);
}

/** Tope del eje en número redondo (y con mitad entera), para que se lea de un vistazo. */
export function topeRedondo(v: number): number {
  const base = 10 ** Math.floor(Math.log10(Math.max(v, 2)));
  const paso = [1, 2, 3, 4, 5, 6, 8, 10].find((p) => p * base >= v) ?? 10;
  const tope = paso * base;
  return tope < 10 && tope % 2 ? tope + 1 : tope;
}

export function deCada100(f: { cobrado: number; gasolina: number }): string {
  if (!f.cobrado) return "Sin facturas en este periodo";
  if (!f.gasolina) return "Sin gasolina capturada";
  return `De cada $100 cobrados, $${Math.round((f.gasolina * 100) / f.cobrado)} son gasolina`;
}

function Punto({ color, texto }: { color: string; texto: string }) {
  return (
    <Group gap={6} wrap="nowrap">
      <div style={{ width: 10, height: 10, borderRadius: 3, background: color, flexShrink: 0 }} />
      <Text size="xs">{texto}</Text>
    </Group>
  );
}

function Lineas({ meses, series, alto, formato }: {
  meses: MesRelacion[];
  series: { color: string; valor: (m: MesRelacion) => number }[];
  alto: number;
  formato: (v: number) => string;
}) {
  const max = topeRedondo(Math.max(1, ...meses.flatMap((m) => series.map((s) => s.valor(m)))) * 1.05);
  const x = (i: number) => ((i + 0.5) / meses.length) * 100;
  const y = (v: number) => (1 - v / max) * 100;
  return (
    <div style={{ position: "relative", height: alto, marginLeft: MARGEN }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" style={{ position: "absolute", inset: 0 }} aria-hidden>
        {[0, 50, 100].map((g) => (
          <line key={g} x1={0} x2={100} y1={g} y2={g} stroke="var(--el-line)" vectorEffect="non-scaling-stroke" />
        ))}
        {series.map((s) => (
          <polyline
            key={s.color}
            points={meses.map((m, i) => `${x(i)},${y(s.valor(m))}`).join(" ")}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {[max, max / 2].map((v, i) => (
        <Text key={i} size="10px" c="dimmed" lh={1} style={{ position: "absolute", right: "100%", top: `${i * 50}%`, paddingRight: 6, transform: i ? "translateY(-50%)" : undefined, whiteSpace: "nowrap" }}>
          {formato(v)}
        </Text>
      ))}
      {series.flatMap((s) =>
        meses.map((m, i) => (
          <div
            key={`${s.color}-${m.mes}`}
            style={{
              position: "absolute", left: `${x(i)}%`, top: `${y(s.valor(m))}%`, width: 8, height: 8, borderRadius: 4,
              transform: "translate(-50%, -50%)", background: s.color, boxShadow: "0 0 0 2px var(--el-surface)",
            }}
          />
        )),
      )}
    </div>
  );
}

function PorMes({ titulo, meses: todos }: { titulo: string; meses: MesRelacion[] }) {
  const meses = sinVaciosAlInicio(todos);
  const cada = meses.length > 12 ? Math.ceil(meses.length / 8) : 1;
  return (
    <Stack gap={6} style={{ minWidth: 0 }}>
      <Text size="sm" fw={700}>
        {titulo}, mes por mes
      </Text>
      <Group gap="md">
        <Punto color={COBRADO} texto="Cobrado" />
        <Punto color={GASOLINA} texto="Gasolina" />
      </Group>
      <div style={{ position: "relative" }}>
        <Lineas meses={meses} alto={170} formato={corto} series={[
          { color: COBRADO, valor: (m) => m.cobrado },
          { color: GASOLINA, valor: (m) => m.gasolina },
        ]} />
        <div style={{ margin: "14px 0 6px" }}>
          <Punto color={SERVICIOS} texto="Servicios facturados" />
        </div>
        <Lineas meses={meses} alto={80} formato={(v) => Math.round(v).toLocaleString("es-MX")} series={[{ color: SERVICIOS, valor: (m) => m.servicios }]} />
        <div style={{ display: "flex", marginTop: 6, marginLeft: MARGEN }}>
          {meses.map((m, i) => (
            <Text key={m.mes} size="10px" c="dimmed" ta="center" style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap" }}>
              {i % cada === 0 ? mesCorto(m.mes) : ""}
              {m.en_curso ? "*" : ""}
            </Text>
          ))}
        </div>
        {/* Un solo tooltip por mes, de arriba a abajo, para leer las tres cosas juntas. */}
        <div style={{ position: "absolute", inset: 0, left: MARGEN, display: "flex" }}>
          {meses.map((m) => (
            <Tooltip
              key={m.mes}
              withArrow
              label={
                <Stack gap={0}>
                  <Text size="xs" fw={700}>
                    {mesLargo(m.mes)}
                    {m.en_curso ? " (en curso)" : ""}
                  </Text>
                  <Text size="xs">{pesos(m.cobrado)} cobrado</Text>
                  <Text size="xs">{pesos(m.gasolina)} en gasolina</Text>
                  <Text size="xs">{servicios(m.servicios)}</Text>
                  <Text size="xs">{deCada100(m)}</Text>
                </Stack>
              }
            >
              <div style={{ flex: 1 }} />
            </Tooltip>
          ))}
        </div>
      </div>
    </Stack>
  );
}

export function Relacion({ titulo, nota, todos, filas, vacio, limite }: {
  titulo: string;
  nota: string;
  todos: string;
  filas: RelacionFila[];
  vacio: string;
  /** Cuántos se ven antes de "Ver más"; sin límite se ven todos. */
  limite?: number;
}) {
  const [elegido, setElegido] = useState<string | null>(null);
  const [verTodos, setVerTodos] = useState(false);
  const fila = filas.find((f) => f.nombre === elegido);
  const max = Math.max(1, ...filas.map((f) => Math.max(f.cobrado, f.gasolina)));
  // Con un solo mes no hay "mes por mes": quedan solo las barras, a todo lo ancho.
  const variosMeses = (filas[0]?.meses.length ?? 0) > 1;
  const visibles = verTodos || !limite ? filas : filas.slice(0, limite);

  return (
    <Card>
      <Text fw={600}>{titulo}</Text>
      <Text size="xs" c="dimmed" mb="md">
        {nota}
      </Text>
      {!filas.length ? (
        <Text size="sm" c="dimmed">
          {vacio}
        </Text>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 28 }}>
          <Stack gap={4}>
            <Group gap="md" mb={4}>
              <Punto color={COBRADO} texto="Cobrado" />
              <Punto color={GASOLINA} texto="Lo que se fue en gasolina" />
            </Group>
            {visibles.map((f) => {
              const activa = variosMeses && f.nombre === elegido;
              return (
                <UnstyledButton
                  key={f.nombre}
                  component={variosMeses ? "button" : "div"}
                  aria-pressed={variosMeses ? activa : undefined}
                  onClick={variosMeses ? () => setElegido(activa ? null : f.nombre) : undefined}
                  style={{ cursor: variosMeses ? undefined : "default", padding: "8px 10px", borderRadius: 8, background: activa ? "var(--mantine-color-blue-light)" : undefined }}
                >
                  <Group justify="space-between" gap="xs" wrap="nowrap">
                    <Text size="sm" fw={600} truncate>
                      {f.nombre}
                    </Text>
                    <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                      {servicios(f.servicios)}
                    </Text>
                  </Group>
                  <div style={{ position: "relative", height: 14, margin: "4px 0" }}>
                    <div style={{ position: "absolute", inset: 0, width: `${(f.cobrado / max) * 100}%`, background: COBRADO, opacity: 0.55, borderRadius: 4 }} />
                    <div style={{ position: "absolute", top: 3, bottom: 3, left: 0, width: `${(f.gasolina / max) * 100}%`, background: GASOLINA, borderRadius: 3 }} />
                  </div>
                  <Text size="xs">
                    {corto(f.cobrado)} cobrado · {corto(f.gasolina)} gasolina
                  </Text>
                  <Text size="xs" c={f.cobrado && f.gasolina > f.cobrado ? "red" : "dimmed"}>
                    {deCada100(f)}
                  </Text>
                </UnstyledButton>
              );
            })}
            {!!limite && filas.length > limite && (
              <UnstyledButton onClick={() => setVerTodos(!verTodos)} px={10}>
                <Text size="sm" c="blue">
                  {verTodos ? "Ver menos" : `Ver más (${filas.length - limite})`}
                </Text>
              </UnstyledButton>
            )}
          </Stack>
          {variosMeses && (
            <div style={{ minWidth: 0 }}>
              <PorMes titulo={fila?.nombre ?? todos} meses={fila?.meses ?? sumarMeses(filas)} />
              <Text size="xs" c="dimmed" mt="sm">
                {fila ? "Tócalo otra vez para volver a ver todos." : "Toca uno de la lista para ver solo ese."}
              </Text>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
