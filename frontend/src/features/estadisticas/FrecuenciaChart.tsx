// "Frecuencia de facturación por cliente": por cliente, una barra azul = cada cuántos días se le
// factura (mediana) y un punto naranja = días desde su última factura. Si el punto queda muy a la
// derecha de la barra, a ese cliente no se le ha facturado como de costumbre. Un solo eje (días).
// Colores validados con el validador del skill de dataviz (azul/naranja; el naranja lleva etiqueta).
import { Badge, Group, Stack, Text, Tooltip } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconAlertTriangle, IconMoon } from "@tabler/icons-react";
import { fechaCorta } from "../../lib/fecha";
import type { FrecuenciaCliente } from "./api";

export const CADA = "#2f6fdd"; // el azul del dashboard
export const ULTIMA = "#f47230"; // contraste 2.9:1 → siempre con su número visible y tabla

const ANCHO_NOMBRE = 170;
const ANCHO_VALOR = 300;

function tope(maximo: number) {
  // Eje "redondo": 30, 45, 60, 90, 120, 180…
  for (const t of [30, 45, 60, 90, 120, 180, 270, 365]) if (maximo <= t) return t;
  return Math.ceil(maximo / 100) * 100;
}

function marcas(max: number) {
  const paso = max <= 30 ? 7 : max <= 60 ? 15 : max <= 120 ? 30 : max <= 180 ? 45 : 90;
  const out: number[] = [];
  for (let v = 0; v <= max; v += paso) out.push(v);
  return out;
}

export function EstadoBadge({ estado }: { estado: FrecuenciaCliente["estado"] }) {
  if (estado === "tarde")
    return (
      <Badge
        size="xs"
        tt="none"
        color="yellow"
        variant="light"
        style={{ maxWidth: "none", flexShrink: 0 }}
        leftSection={<IconAlertTriangle size={10} />}
      >
        Más tarde de lo normal
      </Badge>
    );
  if (estado === "inactivo")
    return (
      <Badge
        size="xs"
        tt="none"
        color="gray"
        variant="light"
        style={{ maxWidth: "none", flexShrink: 0 }}
        leftSection={<IconMoon size={10} />}
      >
        Inactivo +90 d
      </Badge>
    );
  return null;
}

function Detalle({ c }: { c: FrecuenciaCliente }) {
  return (
    <Stack gap={2}>
      <Text size="xs" fw={700}>
        {c.cliente}
      </Text>
      <Text size="xs">
        Cada {c.cada_dias} días (lo normal) · promedio {c.promedio_dias} d
      </Text>
      <Text size="xs">
        Entre una y otra: de {c.min_dias} a {c.max_dias} días
      </Text>
      <Text size="xs">
        {c.facturas} facturas en {c.dias_con_factura} días distintos
      </Text>
      <Text size="xs">
        Última: {fechaCorta(c.ultima)} (hace {c.dias_desde_ultima} días)
      </Text>
    </Stack>
  );
}

function Pista({ c, max, pos }: { c: FrecuenciaCliente; max: number; pos: (v: number) => string }) {
  const cada = c.cada_dias as number;
  return (
    <div style={{ position: "relative", flex: 1, height: 22, width: "100%" }}>
      {marcas(max).map((m) => (
        <div
          key={m}
          style={{ position: "absolute", left: pos(m), top: 0, bottom: 0, width: 1, background: "var(--el-line)" }}
        />
      ))}
      {/* Barra: cada cuántos días (desde la base, extremo de datos redondeado) */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 6,
          height: 10,
          width: pos(cada),
          minWidth: 3,
          background: CADA,
          borderRadius: "0 4px 4px 0",
        }}
      />
      {/* Punto: días desde la última factura (anillo del color de la superficie). Si no cabe en la
          escala se queda en el borde derecho; su número va en el texto. */}
      <div
        style={{
          position: "absolute",
          left: pos(c.dias_desde_ultima),
          top: 4,
          width: 14,
          height: 14,
          marginLeft: -7,
          borderRadius: "50%",
          background: ULTIMA,
          boxShadow: "0 0 0 2px var(--el-surface)",
        }}
      />
    </div>
  );
}

function Numeros({ c }: { c: FrecuenciaCliente }) {
  return (
    <Text size="xs" lh={1.3} style={{ whiteSpace: "nowrap" }}>
      cada <b>{c.cada_dias} d</b> · hace {c.dias_desde_ultima} d
    </Text>
  );
}

function Eje({ max, pos, angosto }: { max: number; pos: (v: number) => string; angosto: boolean }) {
  return (
    <Group gap={0} wrap="nowrap" align="flex-end">
      {!angosto && (
        <Text size="10px" c="dimmed" ta="right" style={{ width: ANCHO_NOMBRE, flexShrink: 0, paddingRight: 8 }}>
          días →
        </Text>
      )}
      <div style={{ position: "relative", flex: 1, height: 14, marginRight: angosto ? 10 : 0 }}>
        {marcas(max).map((m) => (
          <Text
            key={m}
            size="10px"
            c="dimmed"
            style={{ position: "absolute", left: pos(m), transform: "translateX(-50%)", lineHeight: 1 }}
          >
            {m}
          </Text>
        ))}
      </div>
      {!angosto && <div style={{ width: ANCHO_VALOR, flexShrink: 0 }} />}
    </Group>
  );
}

export function FrecuenciaChart({ items }: { items: FrecuenciaCliente[] }) {
  // En el teléfono cada cliente ocupa dos renglones: nombre y valores arriba, barra a todo lo ancho.
  const angosto = useMediaQuery("(max-width: 640px)") ?? false;
  const conFrecuencia = items.filter((c) => c.cada_dias !== null);
  if (!conFrecuencia.length) return null;
  // El eje lo marca la frecuencia (lo que se compara entre clientes); los puntos que se salen
  // (clientes que llevan mucho sin factura) se quedan en el borde con su número.
  const max = tope(Math.max(...conFrecuencia.map((c) => c.cada_dias as number)) * 2.5);
  const pos = (v: number) => `${(Math.min(v, max) / max) * 100}%`;
  const fuera = conFrecuencia.some((c) => c.dias_desde_ultima > max);

  return (
    <Stack
      gap={angosto ? 10 : 6}
      role="img"
      aria-label="Frecuencia de facturación por cliente: cada cuántos días y días desde la última"
    >
      <Eje max={max} pos={pos} angosto={angosto} />
      {conFrecuencia.map((c) => (
        <Tooltip key={c.cliente_id} label={<Detalle c={c} />} position="top-start" withArrow openDelay={80}>
          {angosto ? (
            <Stack gap={2} style={{ cursor: "default" }}>
              <Group justify="space-between" gap={6} wrap="nowrap">
                <Text size="sm" fw={500} truncate>
                  {c.cliente}
                </Text>
                <EstadoBadge estado={c.estado} />
              </Group>
              <Numeros c={c} />
              <div style={{ paddingRight: 10 }}>
                <Pista c={c} max={max} pos={pos} />
              </div>
            </Stack>
          ) : (
            <Group gap={0} wrap="nowrap" align="center" style={{ minHeight: 26, cursor: "default" }}>
              <Text size="sm" truncate style={{ width: ANCHO_NOMBRE, flexShrink: 0, paddingRight: 8 }}>
                {c.cliente}
              </Text>
              <Pista c={c} max={max} pos={pos} />
              <Group gap={6} wrap="nowrap" style={{ width: ANCHO_VALOR, flexShrink: 0, paddingLeft: 18 }}>
                <Numeros c={c} />
                <EstadoBadge estado={c.estado} />
              </Group>
            </Group>
          )}
        </Tooltip>
      ))}
      {fuera && (
        <Text size="10px" c="dimmed">
          Un punto en el borde derecho lleva más días sin factura de los que caben en la escala ({max} días); el número
          exacto está a su lado.
        </Text>
      )}
    </Stack>
  );
}
