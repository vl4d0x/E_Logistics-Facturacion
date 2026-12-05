// "Refacturar con otro folio o acuse": cancela la factura (motivo 02), cambia el folio o pide el
// escaneo nuevo de cada destino y deja el servicio listo para volver a timbrar en Facturar.
import { Alert, Button, Checkbox, Group, Modal, Skeleton, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useServicio } from "../../servicios/api";
import { useRefacturar, type FacturaDetalle, type RefacturarCambio } from "../api";
import { pesos } from "../format";

interface Cambio {
  folio: string;
  pedirEscaneo: boolean;
  motivo: string;
}

export function RefacturarModal({ factura, opened, onClose }: { factura: FacturaDetalle; opened: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { data: servicio } = useServicio(opened ? factura.servicio_id : null);
  const refacturar = useRefacturar(factura.id);
  const [cambios, setCambios] = useState<Record<string, Cambio>>({});

  const destinos = (servicio?.viajes ?? []).filter((v) => v.destino);
  const conEscaneo = servicio?.cliente.modo_acuse === "escaneo";
  const folioActual = (viajeId: string) =>
    destinos.find((v) => v.id === viajeId)?.acuses.find((a) => a.tipo === "referencia")?.referencia ?? "";
  const valor = (viajeId: string): Cambio =>
    cambios[viajeId] ?? { folio: folioActual(viajeId), pedirEscaneo: false, motivo: "" };
  const cambiar = (viajeId: string, parcial: Partial<Cambio>) =>
    setCambios((prev) => ({ ...prev, [viajeId]: { ...valor(viajeId), ...parcial } }));

  const enviar: RefacturarCambio[] = destinos
    .map((v) => {
      const c = valor(v.id);
      const folio = c.folio.trim();
      const nuevoFolio = folio && folio !== folioActual(v.id) ? folio : undefined;
      if (!nuevoFolio && !c.pedirEscaneo) return null;
      return { viaje_id: v.id, folio: nuevoFolio, pedir_escaneo: c.pedirEscaneo, motivo: c.motivo.trim() || undefined };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);
  const pideEscaneo = enviar.some((c) => c.pedir_escaneo);

  function cerrar() {
    setCambios({});
    onClose();
  }

  function confirmar() {
    refacturar.mutate(
      { cambios: enviar },
      {
        onSuccess: (f) => {
          cerrar();
          if (f.estado === "cancelada") {
            notifications.show({
              color: "blue",
              autoClose: 10000,
              message: pideEscaneo
                ? "Se pidió el escaneo nuevo. Cuando llegue (o súbelo tú en Acuses), vuelve a timbrar."
                : "Revisa el concepto y vuelve a timbrar.",
            });
            navigate(`/admin/servicios/${factura.servicio_id}/facturar`);
          }
        },
      },
    );
  }

  return (
    <Modal opened={opened} onClose={cerrar} title="Refacturar con otro folio o acuse" size="lg" centered>
      <Stack>
        <Text size="sm">
          Se cancela la factura {factura.serie}
          {factura.folio} de <b>{factura.cliente_nombre}</b> por <b>{pesos(factura.total)}</b> (motivo 02), se cambia lo
          que indiques abajo y el servicio queda listo para timbrar de nuevo en Facturar.
        </Text>
        {!servicio ? (
          <Skeleton height={120} />
        ) : (
          destinos.map((v) => {
            const c = valor(v.id);
            const tieneEscaneo = v.acuses.some((a) => a.tipo === "escaneo");
            return (
              <Stack key={v.id} gap={6} p="sm" style={{ border: "1px solid var(--el-line)", borderRadius: 8 }}>
                <Text fw={600} size="sm">
                  Destino {v.orden}: {v.destino?.nombre}
                </Text>
                <TextInput
                  label="Folio (REF)"
                  description={folioActual(v.id) ? `Actual: ${folioActual(v.id)}` : "Sin folio"}
                  value={c.folio}
                  onChange={(e) => cambiar(v.id, { folio: e.currentTarget.value })}
                />
                {conEscaneo && (
                  <>
                    <Checkbox
                      label={tieneEscaneo ? "Pedir un escaneo nuevo del acuse" : "Pedir el escaneo del acuse"}
                      checked={c.pedirEscaneo}
                      onChange={(e) => cambiar(v.id, { pedirEscaneo: e.currentTarget.checked })}
                    />
                    {c.pedirEscaneo && (
                      <TextInput
                        placeholder="Motivo para el operador (opcional)"
                        value={c.motivo}
                        onChange={(e) => cambiar(v.id, { motivo: e.currentTarget.value })}
                      />
                    )}
                  </>
                )}
              </Stack>
            );
          })
        )}
        <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />}>
          Con más de $1,000 el cliente debe aceptar la cancelación. Si queda “en espera”, el folio nuevo se pone solo en
          cuanto la acepte (usa “Actualizar estatus”) y entonces podrás timbrar.
        </Alert>
        <Group justify="flex-end">
          <Button variant="default" onClick={cerrar}>
            Volver
          </Button>
          <Button color="red" disabled={!enviar.length} loading={refacturar.isPending} onClick={confirmar}>
            Cancelar factura y refacturar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
