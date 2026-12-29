// Captura rápida de gasolina: un renglón por servicio; litros + importe y Enter.
import { ActionIcon, Button, Group, NumberInput, SegmentedControl, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDownload, IconSearch, IconTrash } from "@tabler/icons-react";
import { useState, type FormEvent } from "react";
import { Card } from "../../components/Card";
import { descargarArchivo } from "../../lib/descargar";
import { fechaCorta } from "../../lib/fecha";
import { pesos } from "../../lib/money";
import { numberInputValue } from "../../lib/numberInput";
import { useAgregarCarga, useEliminarCarga, useGasolina, type ServicioGasolina } from "./api";

type Filtro = "sin" | "con" | "todos";

function avisarError(e: Error) {
  notifications.show({ color: "red", title: "No se pudo guardar", message: e.message });
}

function Renglon({ servicio }: { servicio: ServicioGasolina }) {
  const [id, setId] = useState(() => crypto.randomUUID());
  const [fecha, setFecha] = useState(servicio.fecha);
  const [litros, setLitros] = useState<number | null>(null);
  const [importe, setImporte] = useState<number | null>(null);
  const agregar = useAgregarCarga();
  const eliminar = useEliminarCarga();

  const completo = !!fecha && !!litros && litros > 0 && !!importe && importe > 0;
  const precio = completo ? importe / litros : null;
  // Atrapa el error típico de capturar litros e importe al revés o un dígito de más.
  const precioRaro = precio !== null && (precio < 18 || precio > 35);

  function guardar(e: FormEvent) {
    e.preventDefault();
    if (!completo || agregar.isPending) return;
    agregar.mutate(
      { servicioId: servicio.servicio_id, id, fecha, litros, importe },
      {
        onSuccess: () => {
          setId(crypto.randomUUID());
          setLitros(null);
          setImporte(null);
          notifications.show({ color: "green", message: `Gasolina guardada en el servicio #${servicio.numero}` });
        },
        onError: avisarError,
      },
    );
  }

  return (
    <Card>
      <Stack gap="xs">
        <div>
          <Text size="sm" fw={700}>
            {fechaCorta(servicio.fecha)} · #{servicio.numero} · {servicio.cliente}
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
            </Text>
            <ActionIcon
              variant="subtle"
              color="red"
              aria-label="Eliminar carga"
              onClick={() => {
                if (window.confirm(`¿Eliminar la carga de ${pesos(c.importe)}?`)) {
                  eliminar.mutate(c.id, { onError: avisarError });
                }
              }}
            >
              <IconTrash size={16} />
            </ActionIcon>
          </Group>
        ))}

        <form onSubmit={guardar}>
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
            <Button type="submit" disabled={!completo} loading={agregar.isPending}>
              {servicio.cargas.length ? "Agregar otra" : "Guardar"}
            </Button>
          </Group>
        </form>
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
    setSinAlEntrar(new Set(data.items.filter((s) => !s.cargas.length).map((s) => s.servicio_id)));
  }

  const texto = q.trim().toLowerCase();
  const items = (data?.items ?? [])
    .filter((s) =>
      filtro === "todos" ? true : filtro === "con" ? s.cargas.length > 0 : !s.cargas.length || sinAlEntrar?.has(s.servicio_id),
    )
    .filter(
      (s) =>
        !texto ||
        [`#${s.numero}`, fechaCorta(s.fecha), s.cliente, s.destinos, s.unidad, s.operador]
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
        <Button
          variant="default"
          leftSection={<IconDownload size={16} />}
          onClick={() => descargarArchivo("/api/v1/export/combustible.xlsx", "gasolina.xlsx")}
        >
          Descargar Excel
        </Button>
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
        <Renglon key={s.servicio_id} servicio={s} />
      ))}
      {items.length > limite && (
        <Button variant="subtle" onClick={() => setLimite(limite + 30)}>
          Ver más ({items.length - limite})
        </Button>
      )}
    </Stack>
  );
}
