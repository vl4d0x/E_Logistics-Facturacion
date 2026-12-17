// Panel que se abre bajo una fila de "Facturar pasados": lo esencial para timbrar un servicio que
// ya se hizo (acuse, carga, precio y concepto) y, ya timbrada, la factura con la opción de enviarla.
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Checkbox,
  FileButton,
  Grid,
  Group,
  Modal,
  NumberInput,
  Skeleton,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconCheck,
  IconExternalLink,
  IconFileUpload,
  IconMail,
  IconPencil,
  IconX,
} from "@tabler/icons-react";
import { useState, type ReactNode } from "react";
import { useDebouncedValue } from "@mantine/hooks";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { TotalConIva } from "../../components/TotalConIva";
import { ApiError } from "../../lib/api";
import { fechaCorta } from "../../lib/fecha";
import { pesos } from "../../lib/money";
import { numberInputValue } from "../../lib/numberInput";
import {
  useActualizarFacturacion,
  useFacturacionDetalle,
  useFacturar,
  useGuardarFolio,
  useTerminarConFecha,
} from "../facturacion/api";
import { MercanciasEditable } from "../facturacion/components/EdicionFacturar";
import { MensajeCorreoInput } from "../facturas/components/MensajeCorreoInput";
import { RefacturarAClienteModal } from "../facturas/components/RefacturarAClienteModal";
import {
  useActualizarEstatus,
  useEnviarFactura,
  useFactura,
  usePdfFactura,
  useRefacturar,
  type FacturaDetalle,
} from "../facturas/api";
import { normalizarRef, useRefsRepetidas, useSinAcuse } from "../registroExcel/api";
import { useAgregarAcuseArchivo } from "../servicios/api";
import { AvisoRefRepetida } from "./AvisoRefRepetida";

function Paso({ n, titulo, listo, children }: { n: number; titulo: string; listo: boolean; children: ReactNode }) {
  return (
    <Stack gap={6}>
      <Group gap={6}>
        <Badge size="sm" circle variant={listo ? "filled" : "light"} color={listo ? "green" : "gray"}>
          {listo ? <IconCheck size={10} /> : n}
        </Badge>
        <Text fw={600} size="sm">
          {titulo}
        </Text>
      </Group>
      {children}
    </Stack>
  );
}

export function PanelPasado({
  servicioId,
  fecha,
  facturaId,
  onFacturada,
  onCancelada,
  onCerrar,
  corregirFolio = false,
}: {
  servicioId: string;
  fecha: string;
  facturaId: string | null;
  onFacturada: (facturaId: string) => void;
  /** "Error de folio" canceló la factura pero la nueva no se pudo timbrar: hay que completarla. */
  onCancelada: () => void;
  onCerrar: () => void;
  /** Abre directo en "Error de folio" (panel de folios repetidos). */
  corregirFolio?: boolean;
}) {
  if (facturaId)
    return (
      <FacturaTimbrada
        facturaId={facturaId}
        servicioId={servicioId}
        onFacturada={onFacturada}
        onCancelada={onCancelada}
        onCerrar={onCerrar}
        corregirFolio={corregirFolio}
      />
    );
  return <Captura servicioId={servicioId} fecha={fecha} onFacturada={onFacturada} />;
}

function Captura({
  servicioId,
  fecha,
  onFacturada,
}: {
  servicioId: string;
  fecha: string;
  onFacturada: (id: string) => void;
}) {
  const { data: d, refetch } = useFacturacionDetalle(servicioId);
  const actualizar = useActualizarFacturacion(servicioId);
  const guardarFolio = useGuardarFolio(servicioId);
  const subirAcuse = useAgregarAcuseArchivo(servicioId);
  const sinAcuse = useSinAcuse();
  const terminar = useTerminarConFecha(servicioId);
  const facturar = useFacturar(servicioId);
  const [subtotal, setSubtotal] = useState<number | null>(null);
  const [descripcion, setDescripcion] = useState<string | null>(null);
  const [verAvisos, setVerAvisos] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [timbrando, setTimbrando] = useState(false);

  if (!d) return <Skeleton height={260} />;

  const destinos = d.ubicaciones.filter((u) => u.tipo === "Destino");
  const modoAcuse = d.modo_acuse ?? "escaneo";
  const pideFolio = modoAcuse === "referencia" || d.concepto.requiere_folio;
  const pideEscaneo = modoAcuse === "escaneo";
  // Este flujo termina el servicio al timbrar: "aún no está terminado" no es algo que corregir aquí.
  const sinTerminar = d.validacion.checks.some((c) => c.regla === "servicio_terminado" && c.nivel === "error");
  const errores = d.validacion.checks.filter((c) => c.nivel === "error" && c.regla !== "servicio_terminado");
  const avisos = d.validacion.checks.filter((c) => c.nivel === "warning");
  const conError = (...campos: string[]) => errores.some((e) => e.campo && campos.includes(e.campo));
  const subtotalActual = subtotal ?? (d.montos ? Number(d.montos.subtotal) : null);
  const textoConcepto = descripcion ?? d.concepto.descripcion;
  const folioDe = (viajeId: string) => d.concepto.folios.find((f) => f.viaje_id === viajeId)?.folio ?? "";
  const repetidas = d.concepto.folios.filter((f) => f.folio && f.repetida_en?.length);
  const repetidaEn = (viajeId: string) => repetidas.find((f) => f.viaje_id === viajeId)?.repetida_en;
  const escaneoDe = (viajeId: string) => d.acuses.find((a) => a.viaje_id === viajeId && a.tipo === "escaneo" && a.url);

  async function refrescarConcepto() {
    const { data } = await refetch();
    if (data?.concepto.descripcion_autogenerada) setDescripcion(null);
  }

  function guardarSubtotal() {
    if (
      subtotalActual != null &&
      subtotalActual > 0 &&
      String(subtotalActual) !== String(Number(d!.montos?.subtotal))
    ) {
      actualizar.mutate({ subtotal: subtotalActual });
    }
  }

  async function timbrar() {
    setTimbrando(true);
    try {
      if (sinTerminar) await terminar.mutateAsync();
      const { data: fresco } = await refetch();
      const bloqueo = fresco?.validacion.checks.find((c) => c.nivel === "error");
      if (!fresco?.montos || bloqueo) {
        setConfirmar(false);
        notifications.show({
          color: "red",
          title: "Falta algo",
          message: bloqueo?.mensaje ?? "Revisa el precio",
        });
        return;
      }
      // La REF se guardó justo antes de abrir la confirmación: el aviso aún no se había visto.
      const vistas = new Set(repetidas.map((f) => `${f.viaje_id}-${f.folio}`));
      if (fresco.concepto.folios.some((f) => f.folio && f.repetida_en?.length && !vistas.has(`${f.viaje_id}-${f.folio}`)))
        return;
      const res = await facturar.mutateAsync(fresco.montos.total);
      setConfirmar(false);
      notifications.show({ color: "green", message: "Factura timbrada" });
      onFacturada(res.factura.id);
    } catch (err) {
      setConfirmar(false);
      notifications.show({
        color: "red",
        title: "No se pudo timbrar",
        message: err instanceof ApiError ? err.message : "Error inesperado",
        autoClose: false,
      });
    } finally {
      setTimbrando(false);
    }
  }

  const REGLAS_ACUSE = ["acuse_por_entrega", "reescaneo_pendiente", "folio_cliente_presente"];
  const acusesListos = !errores.some((c) => REGLAS_ACUSE.includes(c.regla));
  const cargaLista = !!d.sin_carta_porte || !conError("mercancias");

  return (
    <Stack gap="md" py="xs">
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, md: 6 }}>
          <Stack gap="lg">
            <Paso n={1} titulo={pideEscaneo ? "Acuse escaneado" : "Acuse (REF)"} listo={acusesListos}>
              {destinos.map((u) => {
                const escaneo = escaneoDe(u.viaje_id);
                return (
                  <Stack key={u.viaje_id} gap={4} pl={24}>
                    <Group gap="xs" justify="space-between" wrap="nowrap">
                      <Text size="sm" truncate>
                        {u.lugar.nombre ?? "Destino"}
                      </Text>
                      {modoAcuse !== "ninguno" && (
                        <Checkbox
                          size="xs"
                          label="No tiene"
                          checked={!!u.sin_acuse}
                          disabled={sinAcuse.isPending}
                          onChange={(e) =>
                            sinAcuse.mutate(
                              {
                                viajeId: u.viaje_id,
                                sinAcuse: e.currentTarget.checked,
                              },
                              { onSuccess: () => void refrescarConcepto() },
                            )
                          }
                        />
                      )}
                    </Group>
                    {!u.sin_acuse && (
                      <Group gap="xs" wrap="nowrap">
                        {pideFolio && (
                          <TextInput
                            size="xs"
                            style={{ flex: 1 }}
                            placeholder="REF / folio"
                            aria-label={`REF de ${u.lugar.nombre ?? "destino"}`}
                            defaultValue={folioDe(u.viaje_id)}
                            key={`${u.viaje_id}-${folioDe(u.viaje_id)}`}
                            onBlur={(e) => {
                              const v = e.currentTarget.value.trim();
                              if (v !== folioDe(u.viaje_id))
                                guardarFolio.mutate(
                                  { viajeId: u.viaje_id, folio: v },
                                  { onSuccess: () => void refrescarConcepto() },
                                );
                            }}
                          />
                        )}
                        {pideEscaneo && (
                          <>
                            <FileButton
                              accept="application/pdf"
                              onChange={(file) =>
                                file &&
                                subirAcuse.mutate({ viajeId: u.viaje_id, file }, { onSuccess: () => void refetch() })
                              }
                            >
                              {(props) => (
                                <Button
                                  {...props}
                                  size="xs"
                                  variant={escaneo ? "default" : "light"}
                                  leftSection={<IconFileUpload size={14} />}
                                  loading={subirAcuse.isPending && subirAcuse.variables?.viajeId === u.viaje_id}
                                >
                                  {escaneo ? "Cambiar PDF" : "Subir PDF"}
                                </Button>
                              )}
                            </FileButton>
                            {escaneo?.url && (
                              <Anchor href={escaneo.url} target="_blank" rel="noreferrer" size="xs">
                                Ver
                              </Anchor>
                            )}
                          </>
                        )}
                      </Group>
                    )}
                    {pideFolio && !u.sin_acuse && (
                      <AvisoRefRepetida folio={folioDe(u.viaje_id)} servicios={repetidaEn(u.viaje_id)} />
                    )}
                    {u.reescaneo && (
                      <Text size="xs" c="var(--el-warning-text)">
                        Re-escaneo pedido: sube el PDF nuevo.
                      </Text>
                    )}
                  </Stack>
                );
              })}
            </Paso>

            <Paso n={2} titulo="Carga" listo={cargaLista}>
              <Stack gap="xs" pl={24}>
                <Switch
                  size="xs"
                  label="Factura sin Carta Porte"
                  checked={!!d.sin_carta_porte}
                  disabled={actualizar.isPending}
                  onChange={(e) =>
                    actualizar.mutate({
                      sin_carta_porte: e.currentTarget.checked,
                    })
                  }
                />
                {!d.sin_carta_porte && (
                  <MercanciasEditable
                    servicioId={servicioId}
                    clienteId={d.cliente_id}
                    mercancias={d.mercancias}
                    ubicaciones={d.ubicaciones}
                  />
                )}
              </Stack>
            </Paso>
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 6 }}>
          <Stack gap="lg">
            <Paso n={3} titulo="Precio" listo={!!d.montos && !conError("subtotal", "precio")}>
              <Stack gap={4} pl={24}>
                <Group gap="xs" align="flex-end">
                  <NumberInput
                    size="xs"
                    label="Subtotal"
                    prefix="$"
                    thousandSeparator=","
                    decimalScale={2}
                    min={0}
                    w={160}
                    value={subtotalActual ?? ""}
                    onChange={(v) => setSubtotal(numberInputValue(v))}
                    onBlur={guardarSubtotal}
                  />
                  {d.precio_sugerido.monto && subtotalActual == null && (
                    <Button
                      size="xs"
                      variant="subtle"
                      onClick={() => {
                        const n = Number(d.precio_sugerido.monto);
                        setSubtotal(n);
                        actualizar.mutate({ subtotal: n });
                      }}
                    >
                      Usar sugerido {pesos(d.precio_sugerido.monto)}
                    </Button>
                  )}
                </Group>
                <TotalConIva subtotal={subtotalActual} regimenReceptor={d.receptor.regimen_receptor} />
              </Stack>
            </Paso>

            <Paso
              n={4}
              titulo="Concepto"
              listo={!errores.some((c) => c.campo === "concepto" && !REGLAS_ACUSE.includes(c.regla))}
            >
              <Stack gap={4} pl={24}>
                <Textarea
                  autosize
                  minRows={4}
                  styles={{ input: { fontFamily: "monospace", fontSize: 12 } }}
                  value={textoConcepto}
                  onChange={(e) => setDescripcion(e.currentTarget.value)}
                  onBlur={() => {
                    if (textoConcepto !== d.concepto.descripcion)
                      actualizar.mutate({
                        descripcion_concepto: textoConcepto,
                      });
                  }}
                />
                {!d.concepto.descripcion_autogenerada && (
                  <Button
                    variant="subtle"
                    size="compact-xs"
                    w="fit-content"
                    onClick={() => {
                      setDescripcion(null);
                      actualizar.mutate({ descripcion_concepto: null });
                    }}
                  >
                    Regenerar con los datos del servicio
                  </Button>
                )}
              </Stack>
            </Paso>
          </Stack>
        </Grid.Col>
      </Grid>

      {errores.length > 0 && (
        <Alert color="red" variant="light" p="xs" icon={<IconX size={16} />}>
          <Stack gap={2}>
            {errores.slice(0, 4).map((c) => (
              <Text key={c.regla + c.mensaje} size="sm">
                {c.mensaje}
              </Text>
            ))}
            {errores.length > 4 && (
              <Text size="xs" c="dimmed">
                y {errores.length - 4} más — ábrelo en{" "}
                <Anchor component={Link} to={`/admin/servicios/${servicioId}/facturar`} size="xs">
                  Facturar
                </Anchor>
              </Text>
            )}
          </Stack>
        </Alert>
      )}

      <Group justify="space-between" wrap="wrap" gap="xs">
        <Group gap="md">
          {avisos.length > 0 && (
            <Anchor component="button" size="xs" c="var(--el-warning-text)" onClick={() => setVerAvisos((v) => !v)}>
              <IconAlertTriangle size={12} /> {avisos.length} aviso
              {avisos.length === 1 ? "" : "s"}
            </Anchor>
          )}
          <Anchor component={Link} to={`/admin/servicios/${servicioId}/facturar`} size="xs">
            Abrir en Facturar (ruta, unidad, receptor…)
          </Anchor>
        </Group>
        <Button
          disabled={errores.length > 0 || !d.montos}
          onClick={() => setConfirmar(true)}
          title={errores[0]?.mensaje}
        >
          {d.montos ? `Facturar · ${pesos(d.montos.total)}` : "Facturar"}
        </Button>
      </Group>
      {verAvisos && (
        <Stack gap={2}>
          {avisos.map((c) => (
            <Text key={c.regla + c.mensaje} size="xs" c="dimmed">
              • {c.mensaje}
            </Text>
          ))}
        </Stack>
      )}

      <Modal opened={confirmar} onClose={() => !timbrando && setConfirmar(false)} title="Confirmar timbrado" centered>
        <Stack>
          <Text size="sm">
            Factura a <b>{d.receptor.razon_social}</b> por <b>{pesos(d.montos?.total)}</b> ({d.receptor.metodo_pago}).
            Para corregirla después habrá que cancelarla ante el SAT.
          </Text>
          {repetidas.length > 0 && (
            <Alert color="orange" variant="light" icon={<IconAlertTriangle size={16} />} title="Folio repetido" p="xs">
              {repetidas.map((f) => (
                <AvisoRefRepetida key={f.viaje_id} folio={f.folio!} servicios={f.repetida_en} />
              ))}
            </Alert>
          )}
          {sinTerminar && (
            <Text size="sm" c="dimmed">
              El operador no cerró el servicio: se marcará terminado con su fecha ({fechaCorta(fecha)}).
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" disabled={timbrando} onClick={() => setConfirmar(false)}>
              Volver
            </Button>
            <Button color={repetidas.length ? "orange" : undefined} loading={timbrando} onClick={timbrar}>
              {repetidas.length ? "Timbrar con folio repetido" : "Timbrar"}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

function FacturaTimbrada({
  facturaId,
  servicioId,
  onFacturada,
  onCancelada,
  onCerrar,
  corregirFolio,
}: {
  facturaId: string;
  servicioId: string;
  onFacturada: (facturaId: string) => void;
  onCancelada: () => void;
  onCerrar: () => void;
  corregirFolio: boolean;
}) {
  const { data: f } = useFactura(facturaId);
  const pdf = usePdfFactura(facturaId, true);
  const enviar = useEnviarFactura(facturaId);
  const [correos, setCorreos] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState("");
  const [corrigiendo, setCorrigiendo] = useState(corregirFolio);
  const actualizarEstatus = useActualizarEstatus(facturaId);
  const [otroCliente, setOtroCliente] = useState<{ id: string; nombre: string } | null>(null);

  if (!f) return <Skeleton height={260} />;
  const destinatarios = correos ?? f.emails_cliente.join(", ");
  const enviada = !!f.enviado_at;

  return (
    <>
      <RefacturarAClienteModal
        factura={f}
        cliente={otroCliente}
        onClose={() => setOtroCliente(null)}
        onListo={onFacturada}
        onSinTimbrar={onCancelada}
      />
      <Grid gap="lg" py="xs">
        <Grid.Col span={{ base: 12, md: 7 }}>
          {pdf.url ? (
            <iframe
              src={`${pdf.url}#view=FitH&navpanes=0`}
              title={`Factura ${f.serie ?? ""}${f.folio ?? ""}`}
              style={{
                width: "100%",
                height: 460,
                border: "1px solid var(--el-line)",
                borderRadius: 8,
              }}
            />
          ) : pdf.error ? (
            <Alert color="yellow">No se pudo cargar la vista previa; ábrela en el detalle de la factura.</Alert>
          ) : (
            <Skeleton height={460} />
          )}
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 5 }}>
          {corrigiendo && f.estado === "timbrada" ? (
            <ErrorDeFolio
              factura={f}
              servicioId={servicioId}
              onVolver={() => setCorrigiendo(false)}
              onFacturada={onFacturada}
              onCancelada={onCancelada}
            />
          ) : f.estado !== "timbrada" ? (
            <Stack gap="sm">
              <Alert color="orange" variant="light" icon={<IconAlertTriangle size={16} />} p="xs">
                Factura{" "}
                <b>
                  {f.serie}
                  {f.folio}
                </b>{" "}
                {f.estado === "cancelacion_pendiente"
                  ? "con cancelación en espera de que el cliente la acepte."
                  : "cancelada."}
                {f.refacturar_folios && (
                  <> Al aceptarse se pondrá el folio {Object.values(f.refacturar_folios).join(", ")}.</>
                )}
              </Alert>
              {f.estado === "cancelacion_pendiente" && (
                <>
                  <Text size="sm" c="dimmed">
                    Cuando el cliente la acepte, usa “Actualizar estatus”; el servicio volverá a “Por facturar” para
                    timbrar la nueva.
                  </Text>
                  <Button
                    variant="default"
                    loading={actualizarEstatus.isPending}
                    onClick={async () => {
                      // mutateAsync: al refrescarse la lista este panel puede desmontarse.
                      const res = await actualizarEstatus.mutateAsync(undefined).catch(() => null);
                      if (res?.estado === "cancelada" && !res.refacturada_a) onCancelada();
                    }}
                  >
                    Actualizar estatus
                  </Button>
                </>
              )}
              {f.refacturar_cliente_pendiente_id && f.refacturar_cliente_pendiente && !f.refacturada_a && (
                <Button
                  color="orange"
                  onClick={() =>
                    setOtroCliente({ id: f.refacturar_cliente_pendiente_id!, nombre: f.refacturar_cliente_pendiente! })
                  }
                >
                  Timbrar y enviar ya a {f.refacturar_cliente_pendiente}
                </Button>
              )}
              <Anchor component={Link} to={`/admin/facturas/${f.id}`} size="xs">
                <IconExternalLink size={12} /> Abrir la factura
              </Anchor>
            </Stack>
          ) : (
            <Stack gap="sm">
              <Alert color="green" variant="light" icon={<IconCheck size={16} />} p="xs">
                Factura{" "}
                <b>
                  {f.serie}
                  {f.folio}
                </b>{" "}
                timbrada · {pesos(f.total)}
              </Alert>
              {enviada ? (
                <Text size="sm">Enviada a {f.envio_destinatarios?.join(", ")}.</Text>
              ) : (
                <>
                  <TextInput
                    size="xs"
                    label="Enviar a (separados por coma)"
                    value={destinatarios}
                    onChange={(e) => setCorreos(e.currentTarget.value)}
                  />
                  <MensajeCorreoInput size="xs" value={mensaje} onChange={setMensaje} />
                  {f.envio_destinatarios && !f.envio_error && (
                    <Text size="xs" c="dimmed">
                      Solo se envió de prueba a {f.envio_destinatarios.join(", ")}.
                    </Text>
                  )}
                  {f.envio_error && (
                    <Text size="xs" c="red">
                      Falló el envío: {f.envio_error}
                    </Text>
                  )}
                  <Button
                    leftSection={<IconMail size={16} />}
                    loading={enviar.isPending}
                    disabled={!destinatarios.trim()}
                    onClick={() =>
                      enviar.mutate(
                        {
                          to: destinatarios
                            .split(",")
                            .map((c) => c.trim())
                            .filter(Boolean),
                          mensaje: mensaje.trim() || undefined,
                        },
                        { onSuccess: () => setMensaje("") },
                      )
                    }
                  >
                    Enviar al cliente
                  </Button>
                </>
              )}
              <Button variant="default" onClick={onCerrar}>
                {enviada ? "Listo" : "No enviar por ahora"}
              </Button>
              {f.refacturar_a?.map((c) => (
                <Button key={c.id} variant="light" color="orange" onClick={() => setOtroCliente(c)}>
                  Refacturar a {c.nombre}
                </Button>
              ))}
              {f.origen === "app" && f.servicio_id && (
                <Button
                  variant="light"
                  color="orange"
                  leftSection={<IconPencil size={16} />}
                  onClick={() => setCorrigiendo(true)}
                >
                  Error de folio
                </Button>
              )}
              <Anchor component={Link} to={`/admin/facturas/${f.id}`} size="xs">
                <IconExternalLink size={12} /> Abrir la factura (descargas, cancelar)
              </Anchor>
            </Stack>
          )}
        </Grid.Col>
      </Grid>
    </>
  );
}

/** "Error de folio": se escriben los folios correctos, se cancela la factura (motivo 02) y se
 * timbra la nueva con los mismos datos. Si la cancelación queda en espera del cliente, el folio
 * se pone al aceptarse y la nueva se timbra desde "Por facturar". */
function ErrorDeFolio({
  factura,
  servicioId,
  onVolver,
  onFacturada,
  onCancelada,
}: {
  factura: FacturaDetalle;
  servicioId: string;
  onVolver: () => void;
  onFacturada: (facturaId: string) => void;
  onCancelada: () => void;
}) {
  const client = useQueryClient();
  const { data: d, refetch } = useFacturacionDetalle(servicioId);
  const refacturar = useRefacturar(factura.id);
  const facturar = useFacturar(servicioId);
  const [folios, setFolios] = useState<Record<string, string>>({});
  const [confirmar, setConfirmar] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [escritos] = useDebouncedValue(Object.values(folios), 400);
  const { data: repetidas } = useRefsRepetidas(d?.cliente_id ?? null, escritos, servicioId);

  if (!d) return <Skeleton height={200} />;
  const destinos = d.concepto.folios.filter((x) => !x.sin_acuse);
  const valor = (viajeId: string, actual: string | null) => folios[viajeId] ?? actual ?? "";
  const cambios = destinos
    .map((x) => ({
      viaje_id: x.viaje_id,
      folio: valor(x.viaje_id, x.folio).trim(),
      actual: x.folio ?? "",
    }))
    .filter((c) => c.folio && c.folio !== c.actual);
  const nombre = `${factura.serie ?? ""}${factura.folio ?? ""}`;
  /** Sin cambiar: lo que ya se sabía del folio timbrado; al escribir otro, se consulta. */
  const repetidaEn = (x: (typeof destinos)[number]) => {
    const v = valor(x.viaje_id, x.folio).trim();
    return v === (x.folio ?? "") ? x.repetida_en : repetidas?.[normalizarRef(v)];
  };

  async function ejecutar() {
    setTrabajando(true);
    let cancelada = false;
    try {
      const res = await refacturar.mutateAsync({
        cambios: cambios.map(({ viaje_id, folio }) => ({ viaje_id, folio })),
      });
      if (res.estado !== "cancelada") {
        setConfirmar(false);
        notifications.show({
          color: "orange",
          autoClose: 12000,
          title: "Cancelación en espera",
          message: `El cliente debe aceptar la cancelación de ${nombre}. Al aceptarse se pone el folio correcto y la nueva se timbra desde “Por facturar”.`,
        });
        onVolver();
        return;
      }
      cancelada = true;
      const { data: fresco } = await refetch();
      const bloqueo = fresco?.validacion.checks.find((c) => c.nivel === "error");
      if (!fresco?.montos || bloqueo) throw new Error(bloqueo?.mensaje ?? "Revisa el precio");
      const nueva = await facturar.mutateAsync(fresco.montos.total);
      client.invalidateQueries({ queryKey: ["servicios"] });
      client.invalidateQueries({ queryKey: ["facturas"] });
      setConfirmar(false);
      notifications.show({
        color: "green",
        message: `Se canceló ${nombre} y se timbró la factura nueva con el folio correcto`,
      });
      onFacturada(nueva.factura.id);
    } catch (err) {
      setConfirmar(false);
      // Si falló la cancelación, el aviso ya lo dio useRefacturar.
      if (cancelada) {
        client.invalidateQueries({ queryKey: ["servicios"] });
        notifications.show({
          color: "red",
          title: `${nombre} se canceló, pero no se pudo timbrar la nueva`,
          message: `${err instanceof ApiError || err instanceof Error ? err.message : "Error inesperado"}. Complétala aquí y factúrala.`,
          autoClose: false,
        });
        onCancelada();
      }
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <Stack gap="sm">
      <Text fw={600} size="sm">
        Corregir el folio de {nombre}
      </Text>
      <Text size="xs" c="dimmed">
        Escribe el folio correcto. Se cancela {nombre} ante el SAT (motivo 02) y se timbra una nueva por{" "}
        {pesos(factura.total)} con los mismos datos.
      </Text>
      {destinos.length === 0 ? (
        <Text size="sm" c="dimmed">
          Este servicio no tiene destinos con folio.
        </Text>
      ) : (
        destinos.map((x) => (
          <Stack key={x.viaje_id} gap={4}>
            <TextInput
              size="xs"
              label={x.destino}
              description={x.folio ? `En la factura: ${x.folio}` : "Sin folio en la factura"}
              placeholder="REF / folio correcto"
              value={valor(x.viaje_id, x.folio)}
              onChange={(e) => {
                const v = e.currentTarget.value;
                setFolios((prev) => ({ ...prev, [x.viaje_id]: v }));
              }}
            />
            <AvisoRefRepetida folio={valor(x.viaje_id, x.folio)} servicios={repetidaEn(x)} />
          </Stack>
        ))
      )}
      {Number(factura.total) > 1000 && (
        <Text size="xs" c="var(--el-warning-text)">
          Pasa de $1,000: el cliente puede tener que aceptar la cancelación. Si queda en espera, la nueva se timbra
          cuando la acepte.
        </Text>
      )}
      <Group justify="flex-end" gap="xs">
        <Button variant="default" size="xs" onClick={onVolver}>
          Volver
        </Button>
        <Button color="red" size="xs" disabled={!cambios.length} onClick={() => setConfirmar(true)}>
          Cancelar y timbrar la nueva
        </Button>
      </Group>

      <Modal opened={confirmar} onClose={() => !trabajando && setConfirmar(false)} title="Corregir folio" centered>
        <Stack>
          <Text size="sm">
            Se cancela la factura <b>{nombre}</b> de <b>{factura.cliente_nombre}</b> ({pesos(factura.total)}) y se
            timbra una nueva con:
          </Text>
          <Stack gap={2}>
            {cambios.map((c) => (
              <Text key={c.viaje_id} size="sm">
                • {destinos.find((x) => x.viaje_id === c.viaje_id)?.destino}: {c.actual || "sin folio"} →{" "}
                <b>{c.folio}</b>
              </Text>
            ))}
            {destinos
              .filter((x) => cambios.some((c) => c.viaje_id === x.viaje_id))
              .map((x) => (
                <AvisoRefRepetida key={x.viaje_id} folio={valor(x.viaje_id, x.folio)} servicios={repetidaEn(x)} />
              ))}
          </Stack>
          <Group justify="flex-end">
            <Button variant="default" disabled={trabajando} onClick={() => setConfirmar(false)}>
              Volver
            </Button>
            <Button color="red" loading={trabajando} onClick={ejecutar}>
              Cancelar y timbrar
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
