import { useRoutes } from "react-router";
import { getSolidRoutes } from "@solidxai/core-ui";

import { solidUiModuleRuntime } from "./solid-ui-modules";

export function AppRoutes() {
  const routes = getSolidRoutes({
    ...solidUiModuleRuntime.routes,
    layoutId: import.meta.env.VITE_SOLIDX_LAYOUT,
  });

  return useRoutes(routes);
}
