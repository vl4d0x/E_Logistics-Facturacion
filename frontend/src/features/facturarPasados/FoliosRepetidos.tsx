// Panel TEMPORAL "Folios repetidos": facturas ya timbradas que comparten folio (REF) con otra del
// mismo cliente. "Corregir folio" abre el flujo "Error de folio" (cancela con motivo 02 y timbra
// la nueva). Cuando no queda ninguna, la pestaña desaparece sola.
import { Alert, Anchor, Badge, Button, Group, Modal, Skeleton, Stack, Table, Text, Tooltip } from "@mantine/core";
import { IconAlertTriangle, IconCheck, IconPencil } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { fechaCorta } from "../../lib/fecha";
import { pesos } from "../../lib/money";
import type { FacturaFolioRepetido, GrupoFolioRepetido } from "../facturas/api";
import { PanelPasado } from "./PanelPasado";

const nombreDe = (f: FacturaFolioRepetido) => `${f.serie ?? ""}${f.folio ?? ""}`;

export function FoliosRepetidos({
  grupos,
  onCompletar,
}: {
  grupos?: GrupoFolioRepetido[];
  /** Se canceló pero falta timbrar la nueva: se termina en "Por facturar". */
  onCompletar: (servicioId: string) => void;
}) {
  // En un modal y no en la fila: al cancelarse la factura sale de la lista, y hay que poder
  // terminar la corrección y enviar la nueva.
  const [abierta, setAbierta] = useState<{ factura: FacturaFolioRepetido; facturaId: string } | null>(null);

  return (
    <Stack gap="lg">
      {!grupos ? (
        <Skeleton height={240} />
      ) : grupos.length === 0 ? (
        <Alert color="green" variant="light" icon={<IconCheck size={18} />}>
          Ya no hay facturas timbradas con el mismo folio.
        </Alert>
      ) : (
        <>
          <Alert color="orange" variant="light" icon={<IconAlertTriangle size={18} />}>
            En cada grupo, deja la factura que tiene bien el folio y corrige las demás: se cancela ante el SAT (motivo 02)
            y se timbra una nueva con el folio correcto. Antes de hacerlo se te pide confirmar.
          </Alert>
          {grupos.map((g) => (
            <Stack key={`${g.cliente_id}-${g.ref}`} gap="xs">
              <Group gap="xs">
                <Text fw={600}>Folio {g.ref}</Text>
                <Text size="sm" c="dimmed">
                  {g.cliente_nombre}
                </Text>
                <Badge color="red" variant="light">
                  {g.facturas.length} facturas
                </Badge>
              </Group>
              <Table verticalSpacing="sm" className="el-cardtable">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th w={100}>Factura</Table.Th>
                    <Table.Th w={160}>Servicio</Table.Th>
                    <Table.Th>Destino</Table.Th>
                    <Table.Th ta="right">Total</Table.Th>
                    <Table.Th w={110}>Envío</Table.Th>
                    <Table.Th w={210} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {g.facturas.map((f) => (
                    <Table.Tr key={f.id}>
                      <Table.Td data-label="Factura">
                        <Anchor component={Link} to={`/admin/facturas/${f.id}`} size="sm" fw={500}>
                          {nombreDe(f) || "—"}
                        </Anchor>
                      </Table.Td>
                      <Table.Td data-label="Servicio">
                        #{f.servicio_numero} · {fechaCorta(f.servicio_fecha)}
                      </Table.Td>
                      <Table.Td data-label="Destino">{f.destinos.join(", ") || "—"}</Table.Td>
                      <Table.Td ta="right" data-label="Total">
                        {pesos(f.total)}
                      </Table.Td>
                      <Table.Td data-label="Envío">
                        <Badge color={f.enviado_at ? "green" : "gray"} variant="light">
                          {f.enviado_at ? "Enviada" : "Sin enviar"}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Accion factura={f} onAbrir={() => setAbierta({ factura: f, facturaId: f.id })} />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Stack>
          ))}
        </>
      )}

      <Modal
        opened={!!abierta}
        onClose={() => setAbierta(null)}
        size="xl"
        centered
        closeOnClickOutside={false}
        title={
          abierta && `Servicio #${abierta.factura.servicio_numero} del ${fechaCorta(abierta.factura.servicio_fecha)}`
        }
      >
        {abierta && (
          <PanelPasado
            key={abierta.facturaId}
            servicioId={abierta.factura.servicio_id}
            fecha={abierta.factura.servicio_fecha}
            facturaId={abierta.facturaId}
            corregirFolio={abierta.facturaId === abierta.factura.id}
            onFacturada={(nueva) => setAbierta((a) => a && { ...a, facturaId: nueva })}
            onCancelada={() => {
              setAbierta(null);
              onCompletar(abierta.factura.servicio_id);
            }}
            onCerrar={() => setAbierta(null)}
          />
        )}
      </Modal>
    </Stack>
  );
}

function Accion({ factura: f, onAbrir }: { factura: FacturaFolioRepetido; onAbrir: () => void }) {
  if (f.estado === "cancelacion_pendiente")
    return (
      <Stack gap={4} align="flex-start">
        <Badge color="orange" variant="light">
          En espera del cliente
        </Badge>
        <Button size="compact-xs" variant="subtle" onClick={onAbrir}>
          {f.folios_nuevos.length ? `Nuevo folio: ${f.folios_nuevos.join(", ")}` : "Ver estatus"}
        </Button>
      </Stack>
    );
  if (f.solo_en_concepto)
    return (
      <Tooltip
        multiline
        w={280}
        withArrow
        label="El folio está escrito a mano en el concepto, no en el campo de folio: cancela la factura, corrige el concepto en Facturar y vuelve a timbrar."
      >
        <Button component={Link} to={`/admin/facturas/${f.id}`} size="xs" variant="default">
          Corregir en la factura
        </Button>
      </Tooltip>
    );
  const boton = (
    <Button size="xs" color="orange" disabled={f.con_pago} leftSection={<IconPencil size={14} />} onClick={onAbrir}>
      Corregir folio
    </Button>
  );
  if (!f.con_pago) return boton;
  return (
    <Tooltip multiline w={280} withArrow label="Tiene pagos aplicados: primero cancela su REP y revierte el pago (Cobranza).">
      <span>{boton}</span>
    </Tooltip>
  );
}
