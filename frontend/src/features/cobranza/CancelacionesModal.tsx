// "Estatus de cancelaciones" (Cobranza): facturas desde 2026 canceladas, en proceso (esperando que el
// cliente acepte) o con la cancelación rechazada. "Consultar estatus ahora" solo pregunta a Facturama:
// no timbra, no cancela ni genera comprobantes.
import { Alert, Badge, Button, Group, Modal, Skeleton, Stack, Table, Text, Tooltip } from "@mantine/core";
import { IconInfoCircle, IconRefresh } from "@tabler/icons-react";
import { Link } from "react-router-dom";
import { pesos, useCancelaciones, useConsultarCancelaciones, type CancelacionItem } from "./api";

const fechaHora = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("es-MX", {
        timeZone: "America/Mexico_City",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso))
    : "—";

const ESTATUS: Record<CancelacionItem["estatus"], { color: string; texto: string; ayuda: string }> = {
  aceptada: {
    color: "gray",
    texto: "Cancelada",
    ayuda: "El SAT ya la tiene cancelada (el cliente la aceptó o no hacía falta).",
  },
  en_proceso: {
    color: "orange",
    texto: "En proceso",
    ayuda: "Esperando que el cliente acepte la cancelación (tiene hasta 3 días hábiles).",
  },
  rechazada: {
    color: "red",
    texto: "Rechazada",
    ayuda: "El cliente no aceptó la cancelación: la factura sigue vigente ante el SAT.",
  },
};

export function CancelacionesModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { data, isLoading } = useCancelaciones(opened);
  const consultar = useConsultarCancelaciones();
  const items = data?.items ?? [];
  const errores = items.filter((i) => i.error_consulta);

  return (
    <Modal opened={opened} onClose={onClose} title="Estatus de cancelaciones" size="xl" centered>
      <Stack>
        <Group justify="space-between" align="flex-start">
          <Text size="sm" c="dimmed" maw={520}>
            Facturas emitidas desde 2026 con cancelación. “Consultar estatus ahora” solo pregunta a Facturama si el
            cliente ya aceptó: no timbra, no cancela ni genera comprobantes.
          </Text>
          <Button
            leftSection={<IconRefresh size={16} />}
            loading={consultar.isPending}
            disabled={!data?.en_proceso}
            onClick={() => consultar.mutate()}
          >
            Consultar estatus ahora{data?.en_proceso ? ` (${data.en_proceso})` : ""}
          </Button>
        </Group>
        {consultar.isSuccess && (
          <Alert color="blue" variant="light" icon={<IconInfoCircle size={16} />} p="xs">
            Estatus consultado.{" "}
            {data?.en_proceso ? `${data.en_proceso} siguen en proceso.` : "Ya no hay ninguna en proceso."}
          </Alert>
        )}
        {errores.length > 0 && (
          <Alert color="yellow" variant="light" p="xs">
            {errores.map((i) => (
              <Text key={i.id} size="xs">
                {i.folio}: {i.error_consulta}
              </Text>
            ))}
          </Alert>
        )}
        {isLoading ? (
          <Skeleton height={160} />
        ) : items.length === 0 ? (
          <Text c="dimmed" ta="center" py="lg">
            No hay facturas canceladas ni en proceso de cancelación desde 2026.
          </Text>
        ) : (
          <Table verticalSpacing="xs" className="el-cardtable" highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Folio</Table.Th>
                <Table.Th>Cliente</Table.Th>
                <Table.Th ta="right">Total</Table.Th>
                <Table.Th>Estatus</Table.Th>
                <Table.Th>Solicitada</Table.Th>
                <Table.Th>Cancelada</Table.Th>
                <Table.Th>Última consulta</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {items.map((i) => {
                const e = ESTATUS[i.estatus];
                return (
                  <Table.Tr key={i.id}>
                    <Table.Td data-label="Folio">
                      <Link to={`/admin/facturas/${i.id}`} onClick={onClose}>
                        {i.folio || "—"}
                      </Link>
                    </Table.Td>
                    <Table.Td data-label="Cliente">
                      {i.cliente}
                      {i.refacturada_a && (
                        <Text size="xs" c="dimmed">
                          Refacturada a {i.refacturada_a}
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td ta="right" data-label="Total">
                      {pesos(i.total)}
                    </Table.Td>
                    <Table.Td data-label="Estatus">
                      <Tooltip label={e.ayuda} multiline w={260} withArrow>
                        <Badge color={e.color} variant="light" style={{ cursor: "help" }}>
                          {e.texto}
                        </Badge>
                      </Tooltip>
                    </Table.Td>
                    <Table.Td data-label="Solicitada">{fechaHora(i.solicitada_at)}</Table.Td>
                    <Table.Td data-label="Cancelada">{fechaHora(i.cancelada_at)}</Table.Td>
                    <Table.Td data-label="Última consulta">{fechaHora(i.consultada_at)}</Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Modal>
  );
}
