import { Textarea } from "@mantine/core";

/** Mensaje opcional que se agrega al correo de una factura, solo en ese envío. */
export function MensajeCorreoInput({
  value,
  onChange,
  size,
}: {
  value: string;
  onChange: (mensaje: string) => void;
  size?: "xs" | "sm";
}) {
  return (
    <Textarea
      size={size}
      label="Mensaje (opcional)"
      description="Se agrega después del texto normal del correo, solo en este envío."
      placeholder="Ej. Les comparto la factura corregida."
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      maxLength={2000}
      autosize
      minRows={2}
      maxRows={8}
    />
  );
}
