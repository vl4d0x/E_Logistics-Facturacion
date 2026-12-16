// Cobranza → Comprobantes: los comprobantes de pago (REP) ya timbrados. Lista con buscador y, al
// abrir uno, un cajón con lo que pagó, sus archivos, el envío y la cancelación.
import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  CopyButton,
  Divider,
  Drawer,
  Group,
  Modal,
  Radio,
  SegmentedControl,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconCheck, IconCopy, IconDownload, IconMail, IconRefresh, IconSearch, IconShieldCheck } from "@tabler/icons-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Card } from "../../components/Card";
import { descargarArchivo, usePdf } from "../facturas/api";
import {
  pesos,
  useActualizarEstatusRep,
  useCancelarRep,
  useComprobantes,
  useEnviarRep,
  type Comprobante,
} from "./api";
import { FORMAS_PAGO } from "./formasPago";

const ESTADO: Record<Comprobante["estado"], { texto: string; color: string }> = {
  timbrado: { texto: "Vigente", color: "green" },
  cancelacion_pendiente: { texto: "En espera", color: "orange" },
  cancelado: { texto: "Cancelado", color: "gray" },
};

type Filtro = "todos" | Comprobante["estado"];

const fecha = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "short", year: "numeric" }) : "—";

const rutaArchivo = (id: string, formato: "pdf" | "xml" | "acuse") => `/api/v1/reps/${id}/descargar?formato=${formato}`;

function EstadoBadges({ c }: { c: Comprobante }) {
  return (
    <Group gap={4}>
      <Badge color={ESTADO[c.estado].color} variant="light">
        {ESTADO[c.estado].texto}
      </Badge>
      {c.de_prueba && (
        <Badge color="blue" variant="outline">
          Prueba
        </Badge>
      )}
    </Group>
  );
}

export function ComprobantesTab() {
  const [params, setParams] = useSearchParams();
  const { data, isLoading, isError } = useComprobantes();
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [busqueda, setBusqueda] = useState("");
  const items = data?.items ?? [];
  const abierto = items.find((c) => c.id === params.get("rep"));

  const texto = busqueda.trim().toLowerCase();
  const coinciden = items.filter(
    (c) =>
      !texto ||
      [c.folio, c.cliente.nombre_comercial, c.num_operacion, c.uuid_fiscal, c.monto, ...c.facturas.map((f) => f.folio)].some(
        (v) => v?.toLowerCase().includes(texto),
      ),
  );
  const visibles = coinciden.filter((c) => filtro === "todos" || c.estado === filtro);
  const cuenta = (e: Filtro) => coinciden.filter((c) => e === "todos" || c.estado === e).length;
  const abrir = (id: string | null) => setParams(id ? { tab: "comprobantes", rep: id } : { tab: "comprobantes" });

  if (isLoading) return <Skeleton height={260} />;
  if (isError)
    return (
      <Alert color="red" variant="light">
        No se pudieron cargar los comprobantes.
      </Alert>
    );

  return (
    <Card>
      <Group justify="space-between" mb="md" gap="sm">
        <SegmentedControl
          maw="100%"
          style={{ overflowX: "auto" }}
          value={filtro}
          onChange={(v) => setFiltro(v as Filtro)}
          data={[
            { value: "todos", label: `Todos (${cuenta("todos")})` },
            { value: "timbrado", label: `Vigentes (${cuenta("timbrado")})` },
            { value: "cancelacion_pendiente", label: `En espera (${cuenta("cancelacion_pendiente")})` },
            { value: "cancelado", label: `Cancelados (${cuenta("cancelado")})` },
          ]}
        />
        <TextInput
          placeholder="Cliente, folio o factura"
          aria-label="Buscar comprobante"
          leftSection={<IconSearch size={16} />}
          value={busqueda}
          onChange={(e) => setBusqueda(e.currentTarget.value)}
          w={260}
        />
      </Group>

      {visibles.length === 0 ? (
        <Text c="dimmed" ta="center" py="xl">
          {items.length === 0 ? "Aún no hay comprobantes de pago." : "Ningún comprobante coincide."}
        </Text>
      ) : (
        <Table verticalSpacing="sm" highlightOnHover className="el-cardtable">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Folio</Table.Th>
              <Table.Th>Cliente</Table.Th>
              <Table.Th>Pago</Table.Th>
              <Table.Th>Facturas</Table.Th>
              <Table.Th ta="right">Monto</Table.Th>
              <Table.Th>Estado</Table.Th>
              <Table.Th>Correo</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {visibles.map((c) => (
              <Table.Tr key={c.id} style={{ cursor: "pointer" }} onClick={() => abrir(c.id)}>
                <Table.Td data-label="Folio">
                  <Anchor component="button" type="button" size="sm" fw={600}>
                    {c.folio || "—"}
                  </Anchor>
                </Table.Td>
                <Table.Td>{c.cliente.nombre_comercial}</Table.Td>
                <Table.Td data-label="Pago">{fecha(c.fecha_pago)}</Table.Td>
                <Table.Td data-label="Facturas">
                  {c.facturas
                    .slice(0, 2)
                    .map((f) => f.folio)
                    .join(", ") || "—"}
                  {c.facturas.length > 2 && ` +${c.facturas.length - 2}`}
                </Table.Td>
                <Table.Td ta="right" data-label="Monto" fw={600}>
                  {pesos(c.monto)}
                </Table.Td>
                <Table.Td>
                  <EstadoBadges c={c} />
                </Table.Td>
                <Table.Td data-label="Correo">
                  <Text span size="sm" c={c.enviado_at ? "green" : "dimmed"}>
                    {c.enviado_at ? "Enviado" : "Sin enviar"}
                  </Text>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}

      <Drawer
        opened={!!abierto}
        onClose={() => abrir(null)}
        position="right"
        size="lg"
        title={
          abierto && (
            <Group gap="xs">
              <Text fw={600}>Comprobante {abierto.folio}</Text>
              <EstadoBadges c={abierto} />
            </Group>
          )
        }
      >
        {abierto && (
          <Detalle
            key={abierto.id}
            c={abierto}
            emisorRfc={data?.emisor_rfc ?? null}
            modoPrueba={!!data?.email_modo_prueba}
          />
        )}
      </Drawer>
    </Card>
  );
}

function Detalle({ c, emisorRfc, modoPrueba }: { c: Comprobante; emisorRfc: string | null; modoPrueba: boolean }) {
  const pdf = usePdf(rutaArchivo(c.id, "pdf"));
  const enviar = useEnviarRep();
  const estatus = useActualizarEstatusRep();
  const [correos, setCorreos] = useState(c.emails_cliente.join(", "));
  const [cancelando, setCancelando] = useState(false);
  const [bajando, setBajando] = useState<string | null>(null);
  const para = correos
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const forma = FORMAS_PAGO.find((f) => f.value === c.forma_pago)?.label.slice(5) ?? c.forma_pago;
  // Página pública del SAT; el total de un comprobante de pago siempre es 0.
  const sat =
    c.uuid_fiscal && emisorRfc && !c.de_prueba
      ? `https://verificacfdi.facturaelectronica.sat.gob.mx/default.aspx?${new URLSearchParams({ id: c.uuid_fiscal, re: emisorRfc, rr: c.cliente.rfc, tt: "0" })}`
      : null;

  async function bajar(formato: "pdf" | "xml" | "acuse") {
    setBajando(formato);
    await descargarArchivo(rutaArchivo(c.id, formato), `${c.folio}.${formato === "xml" ? "xml" : "pdf"}`);
    setBajando(null);
  }
  const botonBajar = (formato: "pdf" | "xml" | "acuse", texto: string) => (
    <Button
      variant="default"
      leftSection={<IconDownload size={16} />}
      loading={bajando === formato}
      onClick={() => bajar(formato)}
    >
      {texto}
    </Button>
  );

  return (
    <Stack gap="lg">
      <div>
        <Text fz={30} fw={700} lh={1.2}>
          {pesos(c.monto)}
        </Text>
        <Text>{c.cliente.nombre_comercial}</Text>
        <Text size="sm" c="dimmed">
          {fecha(c.fecha_pago)} · {forma}
          {c.num_operacion && ` · Ref. ${c.num_operacion}`}
        </Text>
      </div>

      {c.estado === "cancelacion_pendiente" && (
        <Alert color="orange" variant="light" title="Falta que el cliente acepte la cancelación">
          <Button
            size="xs"
            variant="default"
            leftSection={<IconRefresh size={14} />}
            loading={estatus.isPending}
            onClick={() => estatus.mutate({ id: c.id })}
          >
            Revisar si ya aceptó
          </Button>
        </Alert>
      )}
      {c.cancelacion_rechazada && (
        <Alert color="red" variant="light">
          La cancelación no procedió: el comprobante sigue vigente.
        </Alert>
      )}
      {c.falta_reponer && (
        <Alert color="blue" variant="light" title="El pago quedó sin comprobante">
          <Button component={Link} to={`/admin/cobranza/pagos/${c.pago_id}`} size="xs" variant="default">
            Ir al pago
          </Button>
        </Alert>
      )}

      <Group gap="xs">
        {botonBajar("pdf", "PDF")}
        {botonBajar("xml", "XML")}
        {c.estado === "cancelado" && !c.de_prueba && botonBajar("acuse", "Acuse de cancelación")}
        {sat && (
          <Button
            component="a"
            href={sat}
            target="_blank"
            rel="noreferrer"
            variant="default"
            leftSection={<IconShieldCheck size={16} />}
          >
            Verificar en el SAT
          </Button>
        )}
      </Group>

      <div>
        <Text fw={600} mb={4}>
          Facturas pagadas
        </Text>
        <Stack gap={0}>
          {c.facturas.map((f, i) => (
            <Group
              key={`${f.folio}-${i}`}
              justify="space-between"
              py={8}
              wrap="nowrap"
              style={{ borderBottom: "1px solid var(--el-line)" }}
            >
              <div>
                {f.id ? (
                  <Anchor component={Link} to={`/admin/facturas/${f.id}`} size="sm" fw={600}>
                    {f.folio}
                  </Anchor>
                ) : (
                  <Text size="sm" fw={600}>
                    {f.folio}
                  </Text>
                )}
                <Text size="xs" c="dimmed">
                  Pago {f.num_parcialidad ?? "—"} · {Number(f.saldo) > 0 ? `resta ${pesos(f.saldo)}` : "liquidada"}
                </Text>
              </div>
              <Text size="sm">{pesos(f.pagado)}</Text>
            </Group>
          ))}
        </Stack>
      </div>

      {c.estado === "timbrado" && (
        <div>
          <Text fw={600} mb={4}>
            Enviar por correo
          </Text>
          <Group gap="xs" align="flex-start">
            <TextInput
              style={{ flex: 1, minWidth: 200 }}
              aria-label="Correos, separados por coma"
              placeholder="correo@cliente.com, otro@cliente.com"
              value={correos}
              onChange={(e) => setCorreos(e.currentTarget.value)}
            />
            <Button
              leftSection={<IconMail size={16} />}
              disabled={!para.length}
              loading={enviar.isPending}
              onClick={() => enviar.mutate({ id: c.id, body: { to: para } })}
            >
              {c.enviado_at ? "Reenviar" : "Enviar"}
            </Button>
          </Group>
          <Text size="xs" c="dimmed" mt={4}>
            {modoPrueba
              ? "Modo prueba: no le llega al cliente."
              : c.enviado_at
                ? `Enviado el ${fecha(c.enviado_at)}`
                : "Aún no se envía."}
          </Text>
        </div>
      )}

      {pdf.error ? (
        <Text size="sm" c="dimmed">
          No se pudo mostrar el PDF.
        </Text>
      ) : pdf.url ? (
        <iframe
          src={`${pdf.url}#view=FitH&navpanes=0`}
          title={`Comprobante ${c.folio}`}
          style={{ width: "100%", height: 420, border: "1px solid var(--el-line)", borderRadius: 8 }}
        />
      ) : (
        <Skeleton height={420} />
      )}

      {c.uuid_fiscal && (
        <Group gap={4} wrap="nowrap">
          <Text size="xs" c="dimmed" style={{ wordBreak: "break-all" }}>
            Folio fiscal: {c.uuid_fiscal}
          </Text>
          <CopyButton value={c.uuid_fiscal}>
            {({ copied, copy }) => (
              <Tooltip label={copied ? "Copiado" : "Copiar"}>
                <ActionIcon variant="subtle" color={copied ? "green" : "gray"} onClick={copy} aria-label="Copiar folio fiscal">
                  {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                </ActionIcon>
              </Tooltip>
            )}
          </CopyButton>
        </Group>
      )}

      <Divider />
      <Group justify="space-between">
        <Button component={Link} to={`/admin/cobranza/pagos/${c.pago_id}`} variant="subtle" color="gray">
          Ver el pago
        </Button>
        {c.estado === "timbrado" && !c.de_prueba && (
          <Button color="red" variant="light" onClick={() => setCancelando(true)}>
            Cancelar comprobante
          </Button>
        )}
      </Group>

      <CancelarModal c={c} opened={cancelando} onClose={() => setCancelando(false)} />
    </Stack>
  );
}

function CancelarModal({ c, opened, onClose }: { c: Comprobante; opened: boolean; onClose: () => void }) {
  const cancelar = useCancelarRep();
  const [motivo, setMotivo] = useState("02");
  return (
    <Modal opened={opened} onClose={() => !cancelar.isPending && onClose()} title={`Cancelar comprobante ${c.folio}`} centered>
      <Stack>
        <Text size="sm">
          {c.cliente.nombre_comercial} · <b>{pesos(c.monto)}</b>
        </Text>
        <Radio.Group label="¿Por qué?" value={motivo} onChange={setMotivo}>
          <Stack gap="xs" mt="xs">
            <Radio value="02" label="Tiene un error" />
            <Radio value="03" label="El pago no se hizo" />
          </Stack>
        </Radio.Group>
        <Text size="sm" c="dimmed">
          Se cancela ante el SAT y el cliente puede tener que aceptarla. El pago sigue registrado en Cobranza.
        </Text>
        <Group justify="flex-end">
          <Button variant="default" disabled={cancelar.isPending} onClick={onClose}>
            Volver
          </Button>
          <Button
            color="red"
            loading={cancelar.isPending}
            onClick={() => cancelar.mutate({ id: c.id, body: { motivo } }, { onSuccess: onClose })}
          >
            Cancelar comprobante
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
