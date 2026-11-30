export type DashboardRoute =
  | { page: "domains" }
  | { page: "connections" }
  | { page: "records"; zoneId: string; connectionId: string };

export type NavigateDashboard = (route: DashboardRoute, options?: { replace?: boolean }) => void;

export function dashboardHref(route: DashboardRoute) {
  const path = window.location.pathname;
  if (route.page === "records") {
    return path + "#records?" + new URLSearchParams({ zone: route.zoneId, connection: route.connectionId });
  }
  return path + (route.page === "connections" ? "#connections" : "");
}

export function writeDashboardRoute(route: DashboardRoute, sessionId: string | undefined, replace: boolean) {
  const href = dashboardHref(route);
  const current = window.location.pathname + window.location.search + window.location.hash;
  const sameSession = window.history.state?.dashboardSession === sessionId;
  if (current === href && sameSession) return;
  const state = sessionId ? { dashboardSession: sessionId } : null;
  if (replace) window.history.replaceState(state, "", href);
  else window.history.pushState(state, "", href);
}

export function restoreDashboardRoute(sessionId: string | undefined): DashboardRoute {
  const entrySession = window.history.state?.dashboardSession;
  const canRestore = sessionId && (!entrySession || entrySession === sessionId);
  let route: DashboardRoute = { page: "domains" };
  if (canRestore) {
    const hash = window.location.hash;
    if (hash === "#connections") route = { page: "connections" };
    if (hash.startsWith("#records?")) {
      const params = new URLSearchParams(hash.slice("#records?".length));
      const zoneId = params.get("zone");
      const connectionId = params.get("connection");
      if (zoneId && connectionId) route = { page: "records", zoneId, connectionId };
    }
  }
  writeDashboardRoute(route, sessionId, true);
  return route;
}
