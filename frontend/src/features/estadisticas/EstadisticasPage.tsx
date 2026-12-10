// Estadísticas — panorama de la situación actual. Primera gráfica: frecuencia de facturación por
// cliente (cada cuántos días se le factura y cuánto lleva sin factura). Solo lectura.
import { Group, SegmentedControl, Skeleton, Stack, Switch, Table, Text } from "@mantine/core";
import { useState } from "react";
import { Card } from "../../components/Card";
import { fechaCorta, hoyMexico } from "../../lib/fecha";
import { useFrecuenciaClientes, type FrecuenciaCliente } from "./api";
import { CADA, EstadoBadge, FrecuenciaChart, ULTIMA } from "./FrecuenciaChart";

type Periodo = "anio" | "90" | "365" | "todo";

function desdeDe(periodo: Periodo): string | null {
  const hoy = hoyMexico();
  if (periodo === "anio") return `${hoy.slice(0, 4)}-01-01`;
  if (periodo === "todo") return null;
  const d = new Date(`${hoy}T12:00:00`);
  d.setDate(d.getDate() - Number(periodo));
  return d.toISOString().slice(0, 10);
}

function Tile({
  titulo,
  valor,
  detalle,
  color,
}: {
  titulo: string;
  valor: number | string;
  detalle: string;
  color?: string;
}) {
  return (
    <Card style={{ height: "100%" }}>
      <Text size="xs" fw={600} tt="uppercase" c="dimmed">
        {titulo}
      </Text>
      <Text fz={32} fw={700} lh={1.2} c={color}>
        {valor}
      </Text>
      <Text size="xs" c="dimmed">
        {detalle}
      </Text>
    </Card>
  );
}

function Muestra({ color, redondo, texto }: { color: string; redondo?: boolean; texto: string }) {
  return (
    <Group gap={6} wrap="nowrap">
      <span
        style={{
          width: redondo ? 12 : 16,
          height: redondo ? 12 : 8,
          borderRadius: redondo ? "50%" : 2,
          background: color,
          display: "inline-block",
        }}
      />
      <Text size="xs">{texto}</Text>
    </Group>
  );
}

function Tabla({ items }: { items: FrecuenciaCliente[] }) {
  return (
    <Table verticalSpacing={4} className="el-cardtable" striped>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Cliente</Table.Th>
          <Table.Th ta="right">Cada (días)</Table.Th>
          <Table.Th ta="right">Promedio</Table.Th>
          <Table.Th ta="right">Mín–máx</Table.Th>
          <Table.Th ta="right">Facturas</Table.Th>
          <Table.Th ta="right">Días facturados</Table.Th>
          <Table.Th>Última</Table.Th>
          <Table.Th ta="right">Hace (días)</Table.Th>
          <Table.Th>Estado</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {items.map((c) => (
          <Table.Tr key={c.cliente_id}>
            <Table.Td>{c.cliente}</Table.Td>
            <Table.Td ta="right" data-label="Cada (días)">
              {c.cada_dias ?? "—"}
            </Table.Td>
            <Table.Td ta="right" data-label="Promedio">
              {c.promedio_dias ?? "—"}
            </Table.Td>
            <Table.Td ta="right" data-label="Mín–máx">
              {c.min_dias != null ? `${c.min_dias}–${c.max_dias}` : "—"}
            </Table.Td>
            <Table.Td ta="right" data-label="Facturas">
              {c.facturas}
            </Table.Td>
            <Table.Td ta="right" data-label="Días facturados">
              {c.dias_con_factura}
            </Table.Td>
            <Table.Td data-label="Última">{fechaCorta(c.ultima)}</Table.Td>
            <Table.Td ta="right" data-label="Hace (días)">
              {c.dias_desde_ultima}
            </Table.Td>
            <Table.Td data-label="Estado">
              {c.estado === "al_dia" ? (
                "Al día"
              ) : c.estado === "esporadico" ? (
                "Esporádico"
              ) : (
                <EstadoBadge estado={c.estado} />
              )}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

export function EstadisticasPage() {
  const [periodo, setPeriodo] = useState<Periodo>("anio");
  const [verTabla, setVerTabla] = useState(false);
  const { data, isLoading } = useFrecuenciaClientes(desdeDe(periodo));
  const items = data?.items ?? [];
  const sinFrecuencia = items.filter((c) => c.cada_dias === null);

  return (
    <Stack gap="md">
      <Group justify="space-between" align="center" gap="sm">
        <Text size="sm" c="dimmed">
          Solo facturas vigentes (sin canceladas), de la app y del Facturador.
        </Text>
        <SegmentedControl
          value={periodo}
          onChange={(v) => setPeriodo(v as Periodo)}
          data={[
            { value: "anio", label: `Este año` },
            { value: "90", label: "90 días" },
            { value: "365", label: "12 meses" },
            { value: "todo", label: "Todo" },
          ]}
        />
      </Group>

      <div className="el-grid-tiles">
        <Tile titulo="Clientes facturados" valor={data?.resumen.clientes ?? "—"} detalle="en el periodo" />
        <Tile
          titulo="Facturados en 30 días"
          valor={data?.resumen.facturados_30_dias ?? "—"}
          detalle="con factura en el último mes"
        />
        <Tile
          titulo="Más tarde de lo normal"
          valor={data?.resumen.tarde ?? "—"}
          detalle="llevan más del doble de su frecuencia sin factura"
          color={data?.resumen.tarde ? "var(--el-warning-text)" : undefined}
        />
        <Tile titulo="Inactivos" valor={data?.resumen.inactivos ?? "—"} detalle="más de 90 días sin factura" />
      </div>

      <Card>
        <Group justify="space-between" align="flex-start" mb="sm" gap="sm">
          <Stack gap={2}>
            <Text fw={600}>Frecuencia de facturación por cliente</Text>
            <Text size="xs" c="dimmed" maw={560}>
              Cada cuántos días se le factura a cada cliente (lo normal: la mediana entre días facturados) y cuántos
              días lleva sin factura. Si el punto queda lejos a la derecha de la barra, no se le ha facturado como de
              costumbre. Pasa el mouse por un cliente para ver el detalle.
            </Text>
          </Stack>
          <Switch
            size="xs"
            label="Ver tabla"
            checked={verTabla}
            onChange={(e) => setVerTabla(e.currentTarget.checked)}
          />
        </Group>
        <Group gap="lg" mb="sm">
          <Muestra color={CADA} texto="Cada cuántos días (lo normal)" />
          <Muestra color={ULTIMA} redondo texto="Días desde la última factura" />
        </Group>
        {isLoading ? (
          <Skeleton height={260} />
        ) : items.length === 0 ? (
          <Text c="dimmed" ta="center" py="xl">
            No hay facturas en este periodo.
          </Text>
        ) : verTabla ? (
          <Tabla items={items} />
        ) : (
          <>
            <FrecuenciaChart items={items} />
            {sinFrecuencia.length > 0 && (
              <Text size="xs" c="dimmed" mt="md">
                <b>Sin frecuencia</b> (menos de 3 días facturados en el periodo):{" "}
                {sinFrecuencia
                  .map((c) => `${c.cliente} (última ${fechaCorta(c.ultima)}, hace ${c.dias_desde_ultima} d)`)
                  .join(" · ")}
              </Text>
            )}
          </>
        )}
        <Text size="10px" c="dimmed" mt="sm">
          Días contados en hora de México hasta hoy ({fechaCorta(data?.hoy)}). Dos facturas el mismo día cuentan como un
          día facturado.
        </Text>
      </Card>
    </Stack>
  );
}
