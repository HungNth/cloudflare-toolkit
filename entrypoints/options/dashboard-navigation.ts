export type DashboardRoute = { page: "domains" } | { page: "connections" };

export type NavigateDashboard = (route: DashboardRoute, options?: { replace?: boolean }) => void;

export function dashboardHref(route: DashboardRoute) {
  const hash = route.page === "connections" ? "#connections" : "";
  return window.location.pathname + hash;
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
  const route = { page: canRestore && window.location.hash === "#connections" ? "connections" : "domains" } as const;
  writeDashboardRoute(route, sessionId, true);
  return route;
}
