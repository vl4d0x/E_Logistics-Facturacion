// Captura rápida de gasolina: un renglón por servicio; litros + importe y Enter.
import { ActionIcon, Badge, Button, Checkbox, Group, NumberInput, SegmentedControl, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconChartBar, IconDownload, IconPencil, IconSearch, IconTrash } from "@tabler/icons-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Card } from "../../components/Card";
import { descargarArchivo } from "../../lib/descargar";
import { fechaCorta } from "../../lib/fecha";
import { pesos } from "../../lib/money";
import { numberInputValue } from "../../lib/numberInput";
import { useEliminarCarga, useGasolina, useGuardarCarga, type Carga, type ServicioGasolina } from "./api";

type Filtro = "sin" | "con" | "todos";

function avisarError(e: Error) {
  notifications.show({ color: "red", title: "No se pudo guardar", message: e.message });
}

function Renglon({ servicio }: { servicio: ServicioGasolina }) {
  const [id, setId] = useState<string>(() => crypto.randomUUID());
  const [fecha, setFecha] = useState(servicio.fecha);
  const [litros, setLitros] = useState<number | null>(null);
  const [importe, setImporte] = useState<number | null>(null);
  const [odometro, setOdometro] = useState<number | null>(null);
  const [lleno, setLleno] = useState(false);
  const [editando, setEditando] = useState(false);
  const guardarCarga = useGuardarCarga();
  const eliminar = useEliminarCarga();

  const completo = !!fecha && !!litros && litros > 0 && !!importe && importe > 0;
  const precio = completo ? importe / litros : null;
  // Atrapa el error típico de capturar litros e importe al revés o un dígito de más.
  const precioRaro = precio !== null && (precio < 18 || precio > 35);

  function limpiar() {
    setId(crypto.randomUUID());
    setEditando(false);
    setFecha(servicio.fecha);
    setLitros(null);
    setImporte(null);
    setOdometro(null);
    setLleno(false);
  }

  function editar(c: Carga) {
    setId(c.id);
    setEditando(true);
    setFecha(c.fecha);
    setLitros(Number(c.litros));
    setImporte(Number(c.importe));
    setOdometro(c.odometro_km);
    setLleno(!!c.tanque_lleno);
  }

  function guardar(e: FormEvent) {
    e.preventDefault();
    if (!completo || guardarCarga.isPending) return;
    guardarCarga.mutate(
      { servicioId: servicio.servicio_id, id, editar: editando, fecha, litros, importe, odometro_km: odometro, tanque_lleno: lleno },
      {
        onSuccess: () => {
          limpiar();
          notifications.show({ color: "green", message: servicio.numero ? `Gasolina guardada en el servicio #${servicio.numero}` : "Gasolina guardada" });
        },
        onError: avisarError,
      },
    );
  }

  return (
    <Card>
      <Stack gap="xs">
        <div>
          <Text size="sm" fw={700} component="div">
            {fechaCorta(servicio.fecha)}
            {servicio.numero ? ` · #${servicio.numero}` : ""} · {servicio.cliente}
            {!servicio.servicio_id && (
              <Badge ml={8} size="sm" variant="light" color="gray">
                Sin servicio en la app
              </Badge>
            )}
          </Text>
          <Text size="xs" c="dimmed">
            {[servicio.destinos, servicio.unidad, servicio.operador, servicio.km ? `${servicio.km} km` : null]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </div>

        {servicio.cargas.map((c) => (
          <Group key={c.id} gap="xs">
            <Text size="sm">
              {fechaCorta(c.fecha)} · {Number(c.litros)} L · {pesos(c.importe)} · {pesos(c.precio_litro)}/L
              {c.odometro_km ? ` · odómetro ${c.odometro_km.toLocaleString("es-MX")}` : ""}
              {c.tanque_lleno ? " · tanque lleno" : ""}
              {c.nota && (
                <Text span size="xs" c="dimmed" display="block">
                  {c.nota}
                </Text>
              )}
            </Text>
            <ActionIcon variant="subtle" color="gray" aria-label="Editar carga" onClick={() => editar(c)}>
              <IconPencil size={16} />
            </ActionIcon>
            <ActionIcon
              variant="subtle"
              color="red"
              aria-label="Eliminar carga"
              onClick={() => {
                if (window.confirm(`¿Eliminar la carga de ${pesos(c.importe)}?`)) {
                  eliminar.mutate(c.id, { onError: avisarError });
                  if (editando && id === c.id) limpiar();
                }
              }}
            >
              <IconTrash size={16} />
            </ActionIcon>
          </Group>
        ))}

        {(servicio.servicio_id || editando) && (<form onSubmit={guardar}>
          <Group align="flex-end" gap="xs">
            <TextInput type="date" label="Fecha de carga" value={fecha} onChange={(e) => setFecha(e.currentTarget.value)} />
            <NumberInput
              label="Litros"
              inputMode="decimal"
              decimalScale={3}
              hideControls
              w={120}
              value={litros ?? ""}
              onChange={(v) => setLitros(numberInputValue(v))}
            />
            <NumberInput
              label="Importe"
              inputMode="decimal"
              prefix="$"
              decimalScale={2}
              hideControls
              w={130}
              value={importe ?? ""}
              onChange={(v) => setImporte(numberInputValue(v))}
            />
            <NumberInput
              label="Odómetro (opcional)"
              inputMode="numeric"
              allowDecimal={false}
              allowNegative={false}
              thousandSeparator=","
              hideControls
              w={160}
              value={odometro ?? ""}
              onChange={(v) => setOdometro(numberInputValue(v))}
            />
            <Checkbox label="Tanque lleno" checked={lleno} onChange={(e) => setLleno(e.currentTarget.checked)} mb={9} />
            <Button type="submit" disabled={!completo} loading={guardarCarga.isPending}>
              {editando ? "Guardar cambios" : servicio.cargas.length ? "Agregar otra" : "Guardar"}
            </Button>
            {editando && (
              <Button variant="subtle" color="gray" onClick={limpiar}>
                Cancelar
              </Button>
            )}
          </Group>
        </form>)}
        {precio !== null && (
          <Text size="xs" c={precioRaro ? "orange" : "dimmed"}>
            {pesos(precio)} por litro{precioRaro ? " · revisa, se sale de lo normal" : ""}
          </Text>
        )}
      </Stack>
    </Card>
  );
}

export function GasolinaPage() {
  const { data, isLoading, isError } = useGasolina();
  const [filtro, setFiltro] = useState<Filtro>("sin");
  const [q, setQ] = useState("");
  const [limite, setLimite] = useState(30);
  // Lo que se guarda en esta visita se queda a la vista aunque el filtro sea "Sin gasolina".
  const [sinAlEntrar, setSinAlEntrar] = useState<Set<string> | null>(null);
  if (data && !sinAlEntrar) {
    setSinAlEntrar(new Set(data.items.filter((s) => !s.cargas.length).map((s) => s.clave)));
  }

  const texto = q.trim().toLowerCase();
  const items = (data?.items ?? [])
    .filter((s) =>
      filtro === "todos" ? true : filtro === "con" ? s.cargas.length > 0 : !s.cargas.length || sinAlEntrar?.has(s.clave),
    )
    .filter(
      (s) =>
        !texto ||
        [s.numero ? `#${s.numero}` : "sin servicio", fechaCorta(s.fecha), s.cliente, s.destinos, s.unidad, s.operador]
          .join(" ")
          .toLowerCase()
          .includes(texto),
    );

  return (
    <Stack gap="md">
      <Group justify="space-between">
        <SegmentedControl
          value={filtro}
          onChange={(v) => setFiltro(v as Filtro)}
          data={[
            { value: "sin", label: "Sin gasolina" },
            { value: "con", label: "Con gasolina" },
            { value: "todos", label: "Todos" },
          ]}
        />
        <Group gap="xs">
          <Button component={Link} to="/admin/estadisticas/gasolina" variant="default" leftSection={<IconChartBar size={16} />}>
            Ver análisis
          </Button>
          <Button
            variant="default"
            leftSection={<IconDownload size={16} />}
            onClick={() => descargarArchivo("/api/v1/export/combustible.xlsx", "gasolina.xlsx")}
          >
            Descargar Excel
          </Button>
        </Group>
      </Group>
      <TextInput
        placeholder="Buscar por cliente, unidad, operador, destino, fecha o #"
        leftSection={<IconSearch size={16} />}
        value={q}
        onChange={(e) => setQ(e.currentTarget.value)}
      />
      {isLoading && <Text c="dimmed">Cargando…</Text>}
      {isError && <Text c="red">No se pudieron cargar los servicios.</Text>}
      {data && !items.length && <Text c="dimmed">No hay servicios con este filtro.</Text>}
      {items.slice(0, limite).map((s) => (
        <Renglon key={s.clave} servicio={s} />
      ))}
      {items.length > limite && (
        <Button variant="subtle" onClick={() => setLimite(limite + 30)}>
          Ver más ({items.length - limite})
        </Button>
      )}
    </Stack>
  );
}
