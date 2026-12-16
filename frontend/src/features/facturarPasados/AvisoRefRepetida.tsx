// "Este folio ya está en #12 del 03/10": aviso (no bloquea) de REF repetida en otro servicio.
import { Anchor, Text } from "@mantine/core";
import { Fragment } from "react";
import { Link } from "react-router-dom";
import { fechaCorta } from "../../lib/fecha";

export function AvisoRefRepetida({
  folio,
  servicios,
}: {
  folio: string;
  servicios?: { servicio_id: string; numero: number; fecha: string }[];
}) {
  if (!folio.trim() || !servicios?.length) return null;
  return (
    <Text size="xs" c="var(--el-warning-text)">
      ⚠ El folio <b>{folio.trim()}</b> ya está en{" "}
      {servicios.slice(0, 3).map((s, i) => (
        <Fragment key={s.servicio_id}>
          {i > 0 && ", "}
          <Anchor component={Link} to={`/admin/servicios/${s.servicio_id}`} target="_blank" size="xs">
            #{s.numero}
          </Anchor>{" "}
          del {fechaCorta(s.fecha)}
        </Fragment>
      ))}
      {servicios.length > 3 && ` y ${servicios.length - 3} más`}. Revísalo antes de timbrar.
    </Text>
  );
}
