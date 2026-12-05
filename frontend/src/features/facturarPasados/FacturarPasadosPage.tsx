// "Facturar pasados": servicios ya realizados que faltan por facturar (el operador no los cerró o
// les falta acuse/carga). Tabla; al abrir una fila se completa lo esencial y se timbra ahí mismo.
import { Badge, Group, Select, Skeleton, Stack, Table, Text, TextInput, UnstyledButton } from "@mantine/core";
import { IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import { Fragment, useMemo, useState } from "react";
import { Card } from "../../components/Card";
import { fechaCorta } from "../../lib/fecha";
import { pesos } from "../../lib/money";
import { clientesApi } from "../catalogos/api";
import { EnviarTodasButton } from "../facturas/components/EnviarTodasButton";
import { useServicios } from "../servicios/api";
import type { ServicioListItem } from "../servicios/types";
import { ETIQUETA_FALTANTE, faltantes } from "./faltantes";
import { PanelPasado } from "./PanelPasado";

const COLUMNAS = 7;

export function FacturarPasadosPage() {
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [abierto, setAbierto] = useState<string | null>(null);
  // Las que se timbran aquí salen de la lista del servidor; se quedan visibles en esta sesión
  // para ver la factura y decidir si se envía.
  const [facturadas, setFacturadas] = useState<Record<string, { facturaId: string; item: ServicioListItem }>>({});

  const { data, isLoading } = useServicios({
    vista: "pasados",
    cliente_id: clienteId,
    fecha_desde: desde,
    fecha_hasta: hasta,
  });
  const { data: clientesPage } = clientesApi.useList("true", "");

  const filas = useMemo(() => {
    const items = [...(data?.items ?? [])];
    for (const { item } of Object.values(facturadas)) if (!items.some((i) => i.id === item.id)) items.push(item);
    return items.sort((a, b) => (a.fecha === b.fecha ? b.numero - a.numero : a.fecha < b.fecha ? 1 : -1));
  }, [data, facturadas]);
  const pendientes = filas.filter((s) => !facturadas[s.id]).length;

  return (
    <Card>
      <Group justify="space-between" align="flex-start" mb="md" gap="sm">
        <Stack gap={2}>
          <Text fw={600} size="lg">
            Facturar servicios pasados
          </Text>
          <Text size="sm" c="dimmed">
            Servicios ya realizados sin facturar. Abre uno, completa lo que falte y factúralo.
          </Text>
        </Stack>
        <EnviarTodasButton label="Enviar pendientes" />
      </Group>

      <Group gap="sm" mb="md" align="flex-end">
        <Select
          placeholder="Todos los clientes"
          aria-label="Cliente"
          clearable
          searchable
          w={220}
          data={(clientesPage?.items ?? []).map((c) => ({ value: c.id, label: c.nombre_comercial }))}
          value={clienteId}
          onChange={setClienteId}
        />
        <TextInput type="date" aria-label="Desde" value={desde} onChange={(e) => setDesde(e.currentTarget.value)} w={150} />
        <TextInput type="date" aria-label="Hasta" value={hasta} onChange={(e) => setHasta(e.currentTarget.value)} w={150} />
        <Text size="sm" c="dimmed" ml="auto">
          {pendientes} por facturar
        </Text>
      </Group>

      {isLoading ? (
        <Skeleton height={240} />
      ) : filas.length === 0 ? (
        <Text c="dimmed" ta="center" py="xl">
          No hay servicios pasados por facturar.
        </Text>
      ) : (
        <Table verticalSpacing="sm" className="el-cardtable" highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={28} />
              <Table.Th w={100}>Fecha</Table.Th>
              <Table.Th w={60}>#</Table.Th>
              <Table.Th>Cliente</Table.Th>
              <Table.Th>Ruta</Table.Th>
              <Table.Th ta="right">Subtotal</Table.Th>
              <Table.Th>Estado</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {filas.map((s) => {
              const esta = abierto === s.id;
              const facturada = facturadas[s.id];
              const falta = faltantes(s);
              return (
                <Fragment key={s.id}>
                  <Table.Tr
                    style={{ cursor: "pointer", background: esta ? "var(--el-surface-2)" : undefined }}
                    onClick={() => setAbierto(esta ? null : s.id)}
                  >
                    <Table.Td>
                      <UnstyledButton aria-label={esta ? "Cerrar" : "Abrir"} aria-expanded={esta}>
                        {esta ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                      </UnstyledButton>
                    </Table.Td>
                    <Table.Td data-label="Fecha">{fechaCorta(s.fecha)}</Table.Td>
                    <Table.Td>#{s.numero}</Table.Td>
                    <Table.Td fw={500}>{s.cliente}</Table.Td>
                    <Table.Td>
                      <Text size="sm" lineClamp={1}>
                        {s.ruta_resumen}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right" data-label="Subtotal">
                      {s.subtotal ? pesos(s.subtotal) : "—"}
                    </Table.Td>
                    <Table.Td>
                      {facturada ? (
                        <Badge color="green" variant="light">
                          Facturada
                        </Badge>
                      ) : falta.length ? (
                        <Group gap={4}>
                          <Text size="xs" c="dimmed">
                            Falta
                          </Text>
                          {falta.map((f) => (
                            <Badge key={f} size="sm" color="orange" variant="light">
                              {ETIQUETA_FALTANTE[f]}
                            </Badge>
                          ))}
                        </Group>
                      ) : (
                        <Badge color="blue" variant="light">
                          Lista
                        </Badge>
                      )}
                    </Table.Td>
                  </Table.Tr>
                  {esta && (
                    <Table.Tr style={{ background: "var(--el-surface-2)" }}>
                      <Table.Td colSpan={COLUMNAS} style={{ width: "100%" }}>
                        <PanelPasado
                          servicioId={s.id}
                          fecha={s.fecha}
                          facturaId={facturada?.facturaId ?? null}
                          onFacturada={(facturaId) => setFacturadas((prev) => ({ ...prev, [s.id]: { facturaId, item: s } }))}
                          onCerrar={() => setAbierto(null)}
                        />
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Fragment>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
    </Card>
  );
}
