// "Facturar pasados": servicios ya realizados que faltan por facturar (el operador no los cerró o
// les falta acuse/carga). Tabla; al abrir una fila se completa lo esencial y se timbra ahí mismo.
// Pestaña "Timbradas": las facturas vigentes, si ya se enviaron (y a quién) y "Error de folio".
// Pestaña "Folios repetidos": temporal, solo sale si hay facturas timbradas con la misma REF.
import {
  Badge,
  Group,
  SegmentedControl,
  Select,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconAlertTriangle, IconChevronDown, IconChevronRight, IconCopy } from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useMemo, useState } from "react";
import { Card } from "../../components/Card";
import { fechaCorta } from "../../lib/fecha";
import { pesos } from "../../lib/money";
import { clientesApi } from "../catalogos/api";
import { EnviarTodasButton } from "../facturas/components/EnviarTodasButton";
import { useFoliosRepetidos } from "../facturas/api";
import { useServicios } from "../servicios/api";
import type { RefRepetida, ServicioListItem, ServicioSimilar } from "../servicios/types";
import { ETIQUETA_FALTANTE, faltantes } from "./faltantes";
import { FoliosRepetidos } from "./FoliosRepetidos";
import { PanelPasado } from "./PanelPasado";

type Pestana = "pendientes" | "timbradas" | "repetidos";

const fechaHora = (iso: string) =>
  new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

function textoDias(dias: number) {
  const n = Math.abs(dias);
  if (dias === 0) return "el mismo día";
  return `${n} día${n === 1 ? "" : "s"} ${dias < 0 ? "antes" : "después"}`;
}

/** Recordatorio: otro servicio con el mismo destino 1 o 2 días antes o después. */
function AvisoSimilares({ similares }: { similares?: ServicioSimilar[] }) {
  if (!similares?.length) return null;
  return (
    <Tooltip
      multiline
      w={300}
      withArrow
      label={
        <Stack gap={2}>
          {similares.map((x) => (
            <Text key={x.servicio_id} size="xs">
              #{x.numero} el {fechaCorta(x.fecha)} ({textoDias(x.dias)}) a {x.destinos.join(", ")}
              {x.facturado ? " · ya facturado" : ""}
            </Text>
          ))}
        </Stack>
      }
    >
      <Badge
        size="sm"
        color="yellow"
        variant="light"
        leftSection={<IconCopy size={10} />}
        onClick={(e) => e.stopPropagation()}
        style={{ cursor: "help" }}
      >
        {similares.length === 1
          ? `Similar el ${fechaCorta(similares[0].fecha).slice(0, 5)}`
          : `${similares.length} similares`}
      </Badge>
    </Tooltip>
  );
}

/** La REF de este servicio ya está en otro del mismo cliente. */
function AvisoRefs({ refs }: { refs?: RefRepetida[] }) {
  if (!refs?.length) return null;
  return (
    <Tooltip
      multiline
      w={300}
      withArrow
      label={refs.map((r) => (
        <Text key={r.ref} size="xs">
          El folio {r.ref} ya está en{" "}
          {r.servicios
            .map((x) => `#${x.numero} del ${fechaCorta(x.fecha)}${x.factura_folio ? " (facturado)" : ""}`)
            .join(", ")}
        </Text>
      ))}
    >
      <Badge
        size="sm"
        color="red"
        variant="light"
        leftSection={<IconAlertTriangle size={10} />}
        onClick={(e) => e.stopPropagation()}
        style={{ cursor: "help", flexShrink: 0 }}
      >
        Folio repetido
      </Badge>
    </Tooltip>
  );
}

/** Si la factura ya se envió; al pasar el mouse, a quién. */
function EstadoEnvio({ s }: { s: ServicioListItem }) {
  const a = s.factura_destinatarios?.join(", ");
  if (s.factura_estado === "cancelacion_pendiente")
    return (
      <Badge color="orange" variant="light">
        Cancelación en espera
      </Badge>
    );
  if (s.factura_enviado_at)
    return (
      <Tooltip multiline w={280} withArrow label={`Enviada el ${fechaHora(s.factura_enviado_at)} a: ${a || "—"}`}>
        <Badge color="green" variant="light" style={{ cursor: "help" }}>
          Enviada
        </Badge>
      </Tooltip>
    );
  if (s.factura_envio_error)
    return (
      <Tooltip multiline w={280} withArrow label={`Falló el envío${a ? ` a ${a}` : ""}: ${s.factura_envio_error}`}>
        <Badge color="red" variant="light" style={{ cursor: "help" }}>
          Falló el envío
        </Badge>
      </Tooltip>
    );
  if (a)
    return (
      <Tooltip multiline w={280} withArrow label={`Solo se envió de prueba a: ${a}`}>
        <Badge color="gray" variant="light" style={{ cursor: "help" }}>
          Sin enviar (prueba)
        </Badge>
      </Tooltip>
    );
  return (
    <Badge color="gray" variant="light">
      Sin enviar
    </Badge>
  );
}

export function FacturarPasadosPage() {
  const [pestana, setPestana] = useState<Pestana>("pendientes");
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [abierto, setAbierto] = useState<string | null>(null);
  // Las que se timbran aquí salen de la lista del servidor; se quedan visibles en esta sesión
  // para ver la factura y decidir si se envía.
  const [facturadas, setFacturadas] = useState<Record<string, { facturaId: string; item: ServicioListItem }>>({});
  // "Error de folio" en Timbradas: la factura nueva que reemplazó a la de la fila.
  const [reemplazos, setReemplazos] = useState<Record<string, string>>({});
  const timbradas = pestana === "timbradas";
  const client = useQueryClient();
  const { data: repetidos } = useFoliosRepetidos();
  const gruposRepetidos = repetidos?.length ?? 0;

  const { data, isLoading } = useServicios({
    vista: timbradas ? "facturados" : "pasados",
    cliente_id: clienteId,
    fecha_desde: desde,
    fecha_hasta: hasta,
  });
  const { data: clientesPage } = clientesApi.useList("true", "");

  const filas = useMemo(() => {
    const items = [...(data?.items ?? [])];
    if (!timbradas)
      for (const { item } of Object.values(facturadas)) if (!items.some((i) => i.id === item.id)) items.push(item);
    return items.sort((a, b) => (a.fecha === b.fecha ? b.numero - a.numero : a.fecha < b.fecha ? 1 : -1));
  }, [data, facturadas, timbradas]);
  const pendientes = filas.filter((s) => !facturadas[s.id]).length;
  const columnas = timbradas ? 8 : 7;

  function cambiarPestana(p: Pestana) {
    setPestana(p);
    setAbierto(null);
  }

  return (
    <Card>
      <Group justify="space-between" align="flex-start" mb="md" gap="sm">
        <Stack gap={2}>
          <Text fw={600} size="lg">
            Facturar servicios pasados
          </Text>
          <Text size="sm" c="dimmed">
            {pestana === "repetidos"
              ? "Facturas ya timbradas que llevan el mismo folio (REF) que otra del mismo cliente."
              : timbradas
                ? "Facturas timbradas: si ya se enviaron y a quién. Abre una para enviarla o corregir el folio."
                : "Servicios ya realizados sin facturar. Abre uno, completa lo que falte y factúralo."}
          </Text>
        </Stack>
        <EnviarTodasButton label="Enviar pendientes" />
      </Group>

      <SegmentedControl
        mb="md"
        maw="100%"
        style={{ overflowX: "auto" }}
        value={pestana}
        onChange={(v) => cambiarPestana(v as Pestana)}
        data={[
          { value: "pendientes", label: "Por facturar" },
          { value: "timbradas", label: "Timbradas" },
          // Temporal: desaparece sola cuando ya no queda ninguna.
          ...(gruposRepetidos > 0 || pestana === "repetidos"
            ? [
                {
                  value: "repetidos",
                  label: (
                    <Text span inherit c="var(--mantine-color-red-7)">
                      Folios repetidos{gruposRepetidos > 0 && ` (${gruposRepetidos})`}
                    </Text>
                  ),
                },
              ]
            : []),
        ]}
      />

      {pestana === "repetidos" ? (
        <FoliosRepetidos
          grupos={repetidos}
          onCompletar={(servicioId) => {
            setPestana("pendientes");
            setClienteId(null);
            setDesde("");
            setHasta("");
            setAbierto(servicioId);
          }}
        />
      ) : (
        <>
          <Group gap="sm" mb="md" align="flex-end">
            <Select
              placeholder="Todos los clientes"
              aria-label="Cliente"
              clearable
              searchable
              w={220}
              data={(clientesPage?.items ?? []).map((c) => ({
                value: c.id,
                label: c.nombre_comercial,
              }))}
              value={clienteId}
              onChange={setClienteId}
            />
            <TextInput
              type="date"
              aria-label="Desde"
              value={desde}
              onChange={(e) => setDesde(e.currentTarget.value)}
              w={150}
            />
            <TextInput
              type="date"
              aria-label="Hasta"
              value={hasta}
              onChange={(e) => setHasta(e.currentTarget.value)}
              w={150}
            />
            <Text size="sm" c="dimmed" ml="auto">
              {timbradas ? `${filas.length} timbradas` : `${pendientes} por facturar`}
            </Text>
          </Group>

          {isLoading ? (
            <Skeleton height={240} />
          ) : filas.length === 0 ? (
            <Text c="dimmed" ta="center" py="xl">
              {timbradas ? "No hay facturas timbradas con estos filtros." : "No hay servicios pasados por facturar."}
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
                  {timbradas && <Table.Th>Factura</Table.Th>}
                  <Table.Th ta="right">{timbradas ? "Total" : "Subtotal"}</Table.Th>
                  <Table.Th>{timbradas ? "Envío" : "Estado"}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {filas.map((s) => {
                  const esta = abierto === s.id;
                  const facturada = facturadas[s.id];
                  const falta = faltantes(s);
                  const facturaId = timbradas ? (reemplazos[s.id] ?? s.factura_id ?? null) : (facturada?.facturaId ?? null);
                  return (
                    <Fragment key={s.id}>
                      <Table.Tr
                        style={{
                          cursor: "pointer",
                          background: esta ? "var(--el-surface-2)" : undefined,
                        }}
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
                          <Group gap={6} wrap="nowrap">
                            <Text size="sm" lineClamp={1}>
                              {s.ruta_resumen}
                            </Text>
                            <AvisoRefs refs={s.refs_repetidas} />
                            <AvisoSimilares similares={s.similares} />
                          </Group>
                        </Table.Td>
                        {timbradas && (
                          <Table.Td data-label="Factura" fw={500}>
                            {s.factura_folio || "—"}
                          </Table.Td>
                        )}
                        <Table.Td ta="right" data-label={timbradas ? "Total" : "Subtotal"}>
                          {timbradas
                            ? s.factura_total
                              ? pesos(s.factura_total)
                              : "—"
                            : s.subtotal
                              ? pesos(s.subtotal)
                              : "—"}
                        </Table.Td>
                        <Table.Td>
                          {timbradas ? (
                            <EstadoEnvio s={s} />
                          ) : facturada ? (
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
                          <Table.Td colSpan={columnas} style={{ width: "100%" }}>
                            <PanelPasado
                              key={facturaId ?? "captura"}
                              servicioId={s.id}
                              fecha={s.fecha}
                              facturaId={facturaId}
                              onFacturada={(nueva) => {
                                client.invalidateQueries({ queryKey: ["facturas"] });
                                return timbradas
                                  ? setReemplazos((prev) => ({
                                      ...prev,
                                      [s.id]: nueva,
                                    }))
                                  : setFacturadas((prev) => ({
                                      ...prev,
                                      [s.id]: { facturaId: nueva, item: s },
                                    }));
                              }}
                              onCancelada={() => {
                                // Cancelada sin poder timbrar la nueva: se termina en "Por facturar".
                                setFacturadas((prev) => {
                                  const { [s.id]: _, ...resto } = prev;
                                  return resto;
                                });
                                setPestana("pendientes");
                                setAbierto(s.id);
                              }}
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
        </>
      )}
    </Card>
  );
}
