// Estadísticas — facturas vs monto facturado (¿se cobra más o menos por viaje?) Facturas por mes contra monto facturado.
// Si suben las facturas pero no el dinero, el promedio por factura baja. Poco texto: lo explican las
// gráficas y el tooltip de cada mes. Solo lectura.
import { Alert, Group, SegmentedControl, SimpleGrid, Skeleton, Stack, Text } from "@mantine/core";
import { IconInfoCircle, IconArrowDownRight, IconArrowUpRight } from "@tabler/icons-react";
import { useState } from "react";
import { Card } from "../../components/Card";
import { pesos } from "../../lib/money";
import { mesLargo, useFacturasPorMes, type MesFacturas } from "./api";
import { BarrasMes } from "./BarrasMes";

// Divergente respecto al promedio (validado: azul/naranja pasan CVD; el naranja lleva números a la vista).
const ARRIBA = "#2f6fdd";
const ABAJO = "#f47230";
const NEUTRO = "#9aa0a8";

const pct = (v: number, base: number) => Math.round(((v - base) / base) * 100);

function Detalle({ m, promedio }: { m: MesFacturas; promedio: number | null }) {
  const p = m.promedio != null ? Number(m.promedio) : null;
  return (
    <Stack gap={0}>
      <Text size="xs" fw={700}>
        {mesLargo(m.mes)}
        {m.en_curso ? " (en curso)" : ""}
      </Text>
      <Text size="xs">{m.facturas} facturas</Text>
      <Text size="xs">{pesos(m.facturado)} facturado</Text>
      <Text size="xs" fw={600}>
        {p != null ? `${pesos(p)} por factura` : "Sin facturas"}
        {p != null && promedio ? ` (${pct(p, promedio) >= 0 ? "+" : ""}${pct(p, promedio)}%)` : ""}
      </Text>
    </Stack>
  );
}

function Tile({ titulo, valor, cambio }: { titulo: string; valor: string; cambio: number | null }) {
  const sube = (cambio ?? 0) >= 0;
  return (
    <Card style={{ height: "100%" }}>
      <Text size="xs" fw={600} tt="uppercase" c="dimmed">
        {titulo}
      </Text>
      <Text fz={28} fw={700} lh={1.2}>
        {valor}
      </Text>
      {cambio != null && (
        <Group gap={4} wrap="nowrap">
          {sube ? <IconArrowUpRight size={14} color={ARRIBA} /> : <IconArrowDownRight size={14} color={ABAJO} />}
          <Text size="xs" c="dimmed">
            {sube ? "+" : ""}
            {cambio}% vs promedio
          </Text>
        </Group>
      )}
    </Card>
  );
}

export function EstadisticasPage() {
  const [meses, setMeses] = useState("12");
  const { data, isLoading } = useFacturasPorMes(Number(meses));
  const items = data?.items ?? [];
  const promedio = data?.promedio_periodo ? Number(data.promedio_periodo) : null;
  const completos = items.filter((m) => !m.en_curso);
  const ultimo = [...completos].reverse().find((m) => m.facturas > 0);
  const idxUltimo = ultimo ? items.indexOf(ultimo) : -1;
  // Etiquetas directas selectivas: el último mes completo y el más alto.
  const idxMayor = (f: (m: MesFacturas) => number) =>
    items.reduce((mejor, m, i) => (f(m) > f(items[mejor] ?? m) ? i : mejor), 0);
  const mayorFacturas = idxMayor((m) => m.facturas);
  const mayorFacturado = idxMayor((m) => Number(m.facturado));

  return (
    <Stack gap="md">
      <Group justify="space-between" gap="sm">
        <Text fw={600}>Promedio facturado por factura</Text>
        <SegmentedControl
          value={meses}
          onChange={setMeses}
          data={[
            { value: "6", label: "6 meses" },
            { value: "12", label: "12 meses" },
            { value: "24", label: "24 meses" },
            { value: "0", label: "Todo" },
          ]}
        />
      </Group>

      <Alert color="blue" variant="light" p="xs" icon={<IconInfoCircle size={16} />}>
        Solo compara facturas contra monto facturado (sin IVA). No toma en cuenta los km recorridos ni las unidades.
      </Alert>

      {isLoading || !data ? (
        <Skeleton height={420} />
      ) : (
        <>
          {ultimo && (
            <div className="el-grid-tiles">
              <Tile
                titulo={`Por factura · ${mesLargo(ultimo.mes)}`}
                valor={pesos(ultimo.promedio ?? 0)}
                cambio={promedio ? pct(Number(ultimo.promedio), promedio) : null}
              />
              <Tile
                titulo={`Facturas · ${mesLargo(ultimo.mes)}`}
                valor={String(ultimo.facturas)}
                cambio={data.facturas_promedio_mes ? pct(ultimo.facturas, data.facturas_promedio_mes) : null}
              />
              <Tile
                titulo={`Facturado · ${mesLargo(ultimo.mes)}`}
                valor={pesos(ultimo.facturado)}
                cambio={
                  data.facturado_promedio_mes
                    ? pct(Number(ultimo.facturado), Number(data.facturado_promedio_mes))
                    : null
                }
              />
            </div>
          )}

          <Card>
            <Group justify="space-between" mb="sm" gap="xs">
              <Text fw={600}>Promedio cobrado por factura</Text>
              <Group gap="md">
                <Muestra color={ARRIBA} texto="Arriba del promedio" />
                <Muestra color={ABAJO} texto="Abajo del promedio" />
              </Group>
            </Group>
            <BarrasMes
              items={items}
              alto={220}
              valor={(m) => (m.promedio != null ? Number(m.promedio) : null)}
              color={(m) => (promedio == null || m.promedio == null || Number(m.promedio) >= promedio ? ARRIBA : ABAJO)}
              referencia={promedio}
              etiquetaReferencia={promedio ? `promedio ${pesos(promedio)}` : undefined}
              etiqueta={(m, i) => (i === idxUltimo && m.promedio ? pesos(m.promedio).replace(/\.\d\d$/, "") : null)}
              tooltip={(m) => <Detalle m={m} promedio={promedio} />}
            />
          </Card>

          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
            <Card>
              <Text fw={600} mb="sm">
                Facturas por mes
              </Text>
              <BarrasMes
                items={items}
                alto={120}
                valor={(m) => m.facturas}
                color={() => NEUTRO}
                etiqueta={(m, i) => (i === idxUltimo || i === mayorFacturas ? String(m.facturas) : null)}
                tooltip={(m) => <Detalle m={m} promedio={promedio} />}
              />
            </Card>
            <Card>
              <Text fw={600} mb="sm">
                Facturado por mes
              </Text>
              <BarrasMes
                items={items}
                alto={120}
                valor={(m) => Number(m.facturado)}
                color={() => NEUTRO}
                etiqueta={(m, i) =>
                  i === idxUltimo || i === mayorFacturado ? pesos(m.facturado).replace(/\.\d\d$/, "") : null
                }
                tooltip={(m) => <Detalle m={m} promedio={promedio} />}
              />
            </Card>
          </SimpleGrid>
          <Text size="10px" c="dimmed">
            * Mes en curso: no entra al promedio. Facturas vigentes de la app y del Facturador.
          </Text>
        </>
      )}
    </Stack>
  );
}

function Muestra({ color, texto }: { color: string; texto: string }) {
  return (
    <Group gap={6} wrap="nowrap">
      <span style={{ width: 10, height: 10, borderRadius: 2, background: color, display: "inline-block" }} />
      <Text size="xs">{texto}</Text>
    </Group>
  );
}
