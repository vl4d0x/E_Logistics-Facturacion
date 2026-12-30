import { Stack, Tabs } from "@mantine/core";
import { Outlet, useLocation, useNavigate } from "react-router-dom";

export function EstadisticasLayout() {
  const navigate = useNavigate();
  const enGasolina = useLocation().pathname.endsWith("/gasolina");
  return (
    <Stack gap="md">
      <Tabs
        value={enGasolina ? "gasolina" : "facturacion"}
        onChange={(v) => navigate(v === "gasolina" ? "/admin/estadisticas/gasolina" : "/admin/estadisticas")}
      >
        <Tabs.List>
          <Tabs.Tab value="facturacion">Facturación</Tabs.Tab>
          <Tabs.Tab value="gasolina">Gasolina</Tabs.Tab>
        </Tabs.List>
      </Tabs>
      <Outlet />
    </Stack>
  );
}
