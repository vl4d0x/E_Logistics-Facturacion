// Análisis de gasolina. El rendimiento se calcula por unidad y mes, no por viaje: lo que se carga en
// un viaje no es lo que ese viaje consume (`backend/app/modules/combustible/analisis.py`).
import { Alert, Drawer, Group, Select, SimpleGrid, Skeleton, Stack, Table, Text, TextInput, UnstyledButton } from "@mantine/core";
import { IconChevronRight, IconInfoCircle, IconSearch } from "@tabler/icons-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Card } from "../../components/Card";
import { fechaCorta } from "../../lib/fecha";
import { pesos } from "../../lib/money";
import { mesLargo } from "../estadisticas/api";
import { BarrasMes } from "../estadisticas/BarrasMes";
import { useAnalisisGasolina, type MesGasolina, type UnidadGasolina } from "./api";
import { PuntosPeso } from "./PuntosPeso";
import { Relacion } from "./Relacion";

const AZUL = "#2f6fdd";
const NEUTRO = "#9aa0a8";

const num = (v: number, dec = 0) => v.toLocaleString("es-MX", { maximumFractionDigits: dec });
const dinero = (v: number | null) => (v == null ? "—" : pesos(v));
const sinCentavos = (v: number) => pesos(v).replace(/\.\d\d$/, "");
const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);
const rend = (v: number | null) => (v == null ? "—" : v.toFixed(1));

const sinAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Tile({ titulo, valor, nota }: { titulo: string; valor: string; nota: string }) {
  return (
    <Card style={{ height: "100%" }}>
      <Text size="xs" fw={600} tt="uppercase" c="dimmed">
        {titulo}
      </Text>
      <Text fz={28} fw={700} lh={1.2}>
        {valor}
      </Text>
      <Text size="xs" c="dimmed">
        {nota}
      </Text>
    </Card>
  );
}

function DetalleMes({ m }: { m: MesGasolina }) {
  return (
    <Stack gap={0}>
      <Text size="xs" fw={700}>
        {mesLargo(m.mes)}
        {m.en_curso ? " (en curso)" : ""}
      </Text>
      <Text size="xs">{pesos(m.gasto)} en gasolina</Text>
      <Text size="xs">{pesos(m.facturado)} facturado ({m.facturas} {m.facturas === 1 ? "factura" : "facturas"})</Text>
      <Text size="xs">Gasolina: {pct(m.pct_facturado)} de lo facturado</Text>
      <Text size="xs">{dinero(m.precio_litro)} por litro</Text>
    </Stack>
  );
}

function GraficaMes({
  titulo,
  items,
  valor,
  formato,
  color = NEUTRO,
}: {
  titulo: string;
  items: MesGasolina[];
  valor: (m: MesGasolina) => number | null;
  formato: (v: number) => string;
  color?: string;
}) {
  const conDato = items.map((m, i) => ({ v: valor(m), i })).filter((x) => x.v);
  const ultimo = conDato.at(-1)?.i;
  const mayor = conDato.reduce<{ v: number | null; i: number } | null>((a, b) => (!a || b.v! > a.v! ? b : a), null)?.i;
  return (
    <Card>
      <Text fw={600} mb="sm">
        {titulo}
      </Text>
      {conDato.length ? (
        <BarrasMes
          items={items}
          alto={130}
          valor={valor}
          color={() => color}
          etiqueta={(m, i) => (valor(m) && (i === ultimo || i === mayor || items.length <= 6) ? formato(valor(m)!) : null)}
          tooltip={(m) => <DetalleMes m={m} />}
        />
      ) : (
        <Text size="sm" c="dimmed">
          Todavía no hay datos en este periodo.
        </Text>
      )}
    </Card>
  );
}

const TOP = 3;

function Tabla({
  titulo,
  nota,
  columnas,
  children,
  limite,
  buscador,
}: {
  titulo: string;
  nota: string;
  columnas: string[];
  children: ReactNode[];
  /** Renglones visibles antes de "Ver más"; sin límite se ven todos. */
  limite?: number;
  buscador?: ReactNode;
}) {
  const [verTodos, setVerTodos] = useState(false);
  return (
    <Card>
      <Text fw={600}>{titulo}</Text>
      <Text size="xs" c="dimmed" mb="sm">
        {nota}
      </Text>
      {buscador}
      <Table.ScrollContainer minWidth={640}>
        <Table highlightOnHover style={{ fontVariantNumeric: "tabular-nums" }}>
          <Table.Thead>
            <Table.Tr>
              {columnas.map((c, i) => (
                <Table.Th key={c} ta={i ? "right" : "left"}>
                  {c}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>{limite && !verTodos ? children.slice(0, limite) : children}</Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {!!limite && children.length > limite && (
        <UnstyledButton onClick={() => setVerTodos(!verTodos)} mt="xs">
          <Text size="sm" c="blue">
            {verTodos ? "Ver menos" : `Ver más (${children.length - limite})`}
          </Text>
        </UnstyledButton>
      )}
    </Card>
  );
}

function Celdas({ valores }: { valores: string[] }) {
  return valores.map((v, i) => (
    <Table.Td key={i} ta="right">
      {v}
    </Table.Td>
  ));
}

function DetalleUnidad({ unidad }: { unidad: UnidadGasolina }) {
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        La gasolina estimada reparte lo cargado en el mes entre los servicios, según sus km.
      </Text>
      {unidad.detalle.map((s) => (
        <Card key={s.servicio_id ?? s.cargas[0].id} style={{ padding: 14 }}>
          {s.servicio_id ? (
            <Text size="sm" fw={700} component={Link} to={`/admin/servicios/${s.servicio_id}`} c="inherit">
              {fechaCorta(s.fecha)} · #{s.numero} · {s.cliente}
            </Text>
          ) : (
            <Text size="sm" fw={700}>
              {fechaCorta(s.fecha)} · {s.cliente}
            </Text>
          )}
          <Text size="xs" c="dimmed">
            {[s.destinos, s.operador, s.km ? `${num(s.km, 1)} km` : "sin km"].filter(Boolean).join(" · ")}
          </Text>
          {s.costo_estimado != null && <Text size="xs">Gasolina estimada: {pesos(s.costo_estimado)}</Text>}
          {s.cargas.map((c) => (
            <Text key={c.id} size="sm">
              Cargó {num(Number(c.litros), 3)} L · {pesos(c.importe)} · {pesos(c.precio_litro)}/L
              {c.odometro_km ? ` · odómetro ${num(c.odometro_km)}` : ""}
              {c.tanque_lleno ? " · tanque lleno" : ""}
              {c.estimado ? " · estimado" : ""}
            </Text>
          ))}
        </Card>
      ))}
    </Stack>
  );
}

export function AnalisisGasolinaPage() {
  const [periodo, setPeriodo] = useState("12");
  const [unidadId, setUnidadId] = useState<string | null>(null);
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [buscarDestino, setBuscarDestino] = useState("");
  const { data, isError } = useAnalisisGasolina(periodo, unidadId, clienteId);
  const r = data?.resumen;
  const unidad = data?.unidades.find((u) => u.unidad === abierta);
  const busca = sinAcentos(buscarDestino.trim());
  const destinos = (data?.destinos ?? []).filter((d) => sinAcentos(d.destinos).includes(busca));

  return (
    <Stack gap="md">
      <Group gap="sm">
        <Select
          aria-label="Periodo"
          allowDeselect={false}
          value={periodo}
          onChange={(v) => v && setPeriodo(v)}
          data={[
            {
              group: "Periodo",
              items: [
                { value: "6", label: "Últimos 6 meses" },
                { value: "12", label: "Últimos 12 meses" },
                { value: "0", label: "Todo" },
              ],
            },
            { group: "Un mes", items: (data?.opciones.meses ?? []).map((m) => ({ value: m, label: mesLargo(m) })) },
          ]}
        />
        <Select
          aria-label="Unidad"
          placeholder="Todas las unidades"
          clearable
          value={unidadId}
          onChange={setUnidadId}
          data={data?.opciones.unidades ?? []}
        />
        <Select
          aria-label="Cliente"
          placeholder="Todos los clientes"
          clearable
          searchable
          value={clienteId}
          onChange={setClienteId}
          data={data?.opciones.clientes ?? []}
        />
      </Group>

      <Alert color="blue" variant="light" icon={<IconInfoCircle size={18} />} title="La exactitud depende de los km capturados">
        El rendimiento y los costos se calculan con los km de cada destino. Si alguno está mal capturado, estos resultados
        serán menos exactos.
        {!!r?.servicios_sin_km &&
          ` Hay ${r.servicios_sin_km} ${r.servicios_sin_km === 1 ? "servicio" : "servicios"} sin km en lo que estás viendo.`}
      </Alert>

      {isError && <Text c="red">No se pudo cargar el análisis.</Text>}
      {!data && !isError && <Skeleton height={420} />}
      {data && r && (
        <>
          <div className="el-grid-tiles">
            <Tile
              titulo="Gasto en gasolina"
              valor={sinCentavos(r.gasto)}
              nota={r.gasto_es_estimado ? "estimado según los km de este cliente" : "suma de las cargas"}
            />
            <Tile titulo="Litros" valor={`${num(r.litros)} L`} nota={`${rend(r.km_litro)} km por litro`} />
            <Tile titulo="Costo por km" valor={dinero(r.costo_km)} nota="solo gasolina" />
            <Tile titulo="Gasolina / facturado" valor={pct(r.pct_facturado)} nota={`de ${sinCentavos(r.facturado)} facturado sin IVA`} />
          </div>
          {r.servicios_medibles < r.servicios && (
            <Text size="xs" c="dimmed">
              Los promedios usan {r.servicios_medibles} de {r.servicios} servicios. Los demás no tienen km o su unidad no
              tiene cargas capturadas ese mes.
            </Text>
          )}

          <Relacion
            titulo="Por cliente: lo cobrado contra la gasolina"
            nota={
              unidadId
                ? "Solo servicios facturados en la app con esta camioneta. Sin IVA; la gasolina es estimada según los km."
                : "Todas sus facturas (también las del Facturador), sin IVA. La gasolina es estimada según los km."
            }
            todos="Todos los clientes"
            filas={data.comparar.clientes}
            vacio="No hay facturas ni gasolina en este periodo."
            limite={TOP}
          />
          <Relacion
            titulo="Por camioneta: el flete contra la gasolina"
            nota="Solo servicios registrados y facturados en la app, con gasolina y km de ese mes: las facturas del Facturador no dicen qué camioneta se usó."
            todos="Todas las camionetas"
            filas={data.comparar.unidades}
            vacio="En este periodo no hay servicios facturados en la app con gasolina capturada."
          />

          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
            <GraficaMes titulo="Gasolina por mes" items={data.meses} valor={(m) => m.gasto} formato={sinCentavos} color={AZUL} />
            <GraficaMes titulo="Facturado por mes" items={data.meses} valor={(m) => m.facturado} formato={sinCentavos} />
            <GraficaMes
              titulo="Gasolina como % de lo facturado"
              items={data.meses}
              valor={(m) => m.pct_facturado}
              formato={(v) => pct(v)}
              color={AZUL}
            />
            <GraficaMes titulo="Precio promedio por litro" items={data.meses} valor={(m) => m.precio_litro} formato={pesos} />
          </SimpleGrid>

          <Text size="xs" c="dimmed">
            {unidadId
              ? "Con una camioneta elegida, lo facturado solo cuenta servicios registrados en la app: las facturas del Facturador Electrónico no dicen qué camioneta se usó."
              : "Lo facturado es sin IVA, por fecha de la factura, e incluye las importadas del Facturador Electrónico."}
          </Text>

          <Tabla titulo="Por mes" nota="Gasolina contra lo facturado, del más reciente al más antiguo." limite={TOP} columnas={["Mes", "Facturas", "Facturado", "Gasolina", "Gasolina / facturado", "$/litro"]}>
            {[...data.meses].reverse().map((m) => (
              <Table.Tr key={m.mes}>
                <Table.Td>
                  {mesLargo(m.mes)}
                  {m.en_curso ? " (en curso)" : ""}
                </Table.Td>
                <Celdas
                  valores={[
                    m.facturas ? num(m.facturas) : "—",
                    m.facturado ? pesos(m.facturado) : "—",
                    m.gasto ? pesos(m.gasto) : "—",
                    pct(m.pct_facturado),
                    dinero(m.precio_litro),
                  ]}
                />
              </Table.Tr>
            ))}
          </Tabla>

          <Tabla
            titulo="Por camioneta"
            nota="Km/L y $/km usan servicios con km, en meses con cargas. Toca una camioneta para ver sus servicios. Tanque lleno: km/L entre dos cargas a tanque lleno con odómetro, el dato más confiable."
            columnas={["Camioneta", "Km", "Litros", "Gasto", "Km/L", "Km/L tanque lleno", "$/km"]}
          >
            {data.unidades.map((u) => (
              <Table.Tr key={u.unidad}>
                <Table.Td>
                  <UnstyledButton onClick={() => setAbierta(u.unidad)}>
                    <Group gap={4} wrap="nowrap">
                      <Text size="sm" fw={600}>
                        {u.unidad}
                      </Text>
                      <IconChevronRight size={14} />
                    </Group>
                  </UnstyledButton>
                </Table.Td>
                <Celdas
                  valores={[
                    u.km_medibles ? num(u.km_medibles) : "—",
                    num(u.litros, 1),
                    pesos(u.gasto),
                    rend(u.km_litro),
                    rend(u.km_litro_tanque_lleno),
                    dinero(u.costo_km),
                  ]}
                />
              </Table.Tr>
            ))}
          </Tabla>

          <Tabla
            titulo="Por cliente"
            nota={`Gasolina estimada según los km de sus servicios. Un % alto significa que ese cliente deja menos.${unidadId ? "" : " Facturado: todas sus facturas en los meses con gasolina."}`}
            limite={TOP}
            columnas={["Cliente", "Viajes con gasolina", "Km", "Gasolina estimada", "Facturado", "Gasolina / facturado"]}
          >
            {data.clientes.filter((c) => c.gasto_estimado).map((c) => (
              <Table.Tr key={c.cliente}>
                <Table.Td>{c.cliente}</Table.Td>
                <Celdas
                  valores={[
                    num(c.servicios_medibles),
                    num(c.km_medibles),
                    pesos(c.gasto_estimado),
                    c.facturado ? pesos(c.facturado) : "—",
                    pct(c.pct_facturado),
                  ]}
                />
              </Table.Tr>
            ))}
          </Tabla>

          <Tabla
            titulo="Por destino"
            nota="Promedio por servicio, para revisar tarifas. La gasolina es estimada; lo cobrado solo sale en servicios de la app, porque el Facturador no guarda el destino."
            limite={busca ? undefined : TOP}
            buscador={
              <TextInput
                aria-label="Buscar destino"
                placeholder="Buscar destino"
                leftSection={<IconSearch size={16} />}
                maw={320}
                mb="sm"
                value={buscarDestino}
                onChange={(e) => setBuscarDestino(e.currentTarget.value)}
              />
            }
            columnas={["Destinos", "Servicios", "Km", "Gasolina", "Cobrado", "Gasolina / cobrado"]}
          >
            {destinos.map((d) => (
              <Table.Tr key={d.destinos}>
                <Table.Td>{d.destinos}</Table.Td>
                <Celdas
                  valores={[
                    num(d.servicios),
                    d.km_promedio == null ? "—" : num(d.km_promedio),
                    dinero(d.costo_promedio),
                    dinero(d.facturado_promedio),
                    pct(d.pct_facturado),
                  ]}
                />
              </Table.Tr>
            ))}
          </Tabla>
          {!!busca && !destinos.length && (
            <Text size="sm" c="dimmed">
              Ningún destino coincide con “{buscarDestino.trim()}” en este periodo.
            </Text>
          )}

          <Card>
            <Text fw={600}>Peso de la carga contra rendimiento</Text>
            <Text size="xs" c="dimmed" mb="sm">
              Un punto por camioneta y mes. Usa los kg capturados en el servicio, que pueden ser el peso sugerido y no el
              real.
            </Text>
            {data.peso.length >= 3 ? (
              <PuntosPeso puntos={data.peso} />
            ) : (
              <Text size="sm" c="dimmed">
                Hacen falta al menos 3 puntos (camioneta y mes con gasolina, km y kg) para comparar.
              </Text>
            )}
          </Card>
        </>
      )}

      <Drawer opened={!!unidad} onClose={() => setAbierta(null)} position="right" size="lg" title={unidad?.unidad}>
        {unidad && <DetalleUnidad unidad={unidad} />}
      </Drawer>
    </Stack>
  );
}
