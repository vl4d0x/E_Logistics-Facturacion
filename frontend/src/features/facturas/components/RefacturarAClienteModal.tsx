// "Refacturar a otra razón social" (AERZEN → AERZEN RENTAL): cancela la factura (motivo 02), timbra la
// nueva a la otra razón social y se la envía, sin esperar a que acepten la cancelación de la vieja.
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { pesos } from "../../../lib/money";
import { useRefacturarACliente, type FacturaDetalle } from "../api";

export function RefacturarAClienteModal({
  factura,
  cliente,
  onClose,
  onListo,
  onSinTimbrar,
}: {
  factura: FacturaDetalle;
  cliente: { id: string; nombre: string } | null;
  onClose: () => void;
  /** La nueva quedó timbrada (enviada o no). */
  onListo: (nuevaId: string) => void;
  /** Se canceló (o se pidió cancelar) pero la nueva no se pudo timbrar: hay que completarla en Facturar. */
  onSinTimbrar: () => void;
}) {
  const refacturar = useRefacturarACliente(factura.id);
  const vieja = `${factura.serie ?? ""}${factura.folio ?? ""}`;
  // Refacturada con la versión anterior: la cancelación ya se pidió y quedó esperando al cliente.
  const yaSolicitada = factura.estado === "cancelacion_pendiente";

  function confirmar() {
    if (!cliente) return;
    refacturar.mutate(
      { cliente_id: cliente.id },
      {
        onSuccess: (res) => {
          onClose();
          const espera =
            res.estado === "cancelacion_pendiente"
              ? ` ${factura.cliente_nombre} aún debe aceptar la cancelación de ${vieja}.`
              : "";
          if (!res.nueva) {
            notifications.show({
              color: "red",
              autoClose: false,
              title: `Se canceló ${vieja}, pero no se timbró la de ${cliente.nombre}`,
              message: `${res.timbrado_error ?? "Error inesperado"}. Corrígelo y timbra desde Facturar.${espera}`,
            });
            onSinTimbrar();
            return;
          }
          const nueva = `${res.nueva.serie ?? ""}${res.nueva.folio ?? ""}`;
          if (res.envio_error) {
            notifications.show({
              color: "orange",
              autoClose: false,
              title: `Factura ${nueva} timbrada a ${cliente.nombre}, pero no se envió`,
              message: `${res.envio_error}. Envíala desde la factura.${espera}`,
            });
          } else {
            notifications.show({
              color: "green",
              autoClose: 12000,
              title: `Factura ${nueva} timbrada a ${cliente.nombre} y enviada`,
              message: `Se envió a ${res.nueva.envio_destinatarios?.join(", ") ?? "—"}.${espera}`,
            });
          }
          onListo(res.nueva.id);
        },
      },
    );
  }

  return (
    <Modal opened={cliente !== null} onClose={onClose} title={`Refacturar a ${cliente?.nombre ?? ""}`} centered>
      <Stack>
        {yaSolicitada ? (
          <Text size="sm">
            La cancelación de {vieja} ({pesos(factura.total)}) ya se pidió y sigue esperando a{" "}
            <b>{factura.cliente_nombre}</b>. Se timbra ya la factura nueva a <b>{cliente?.nombre}</b> y se le envía por
            correo; la cancelación de {vieja} sigue su curso.
          </Text>
        ) : (
          <>
            <Text size="sm">
              Se cancela la factura {vieja} de <b>{factura.cliente_nombre}</b> por <b>{pesos(factura.total)}</b> (motivo
              02), se timbra una nueva a <b>{cliente?.nombre}</b> y se le envía por correo. El total puede cambiar si el
              régimen fiscal es distinto.
            </Text>
            <Text size="sm" c="dimmed">
              No se espera a que {factura.cliente_nombre} acepte la cancelación (con más de $1,000 puede tardar): la
              nueva se timbra y envía de inmediato.
            </Text>
          </>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={refacturar.isPending}>
            Volver
          </Button>
          <Button color="red" loading={refacturar.isPending} onClick={confirmar}>
            {yaSolicitada ? "Timbrar y enviar" : "Cancelar, timbrar y enviar"}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
