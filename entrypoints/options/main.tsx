import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import { CloudflareBrand } from "@/components/cloudflare-logo";
import { ThemeMenu } from "@/components/theme-menu";
import { useTheme } from "@/lib/theme";
import { readVault, watchVault, type VaultState } from "@/lib/vault";
import "@/styles/theme.css";

import { Dashboard } from "./dashboard";
import { type DashboardRoute, type NavigateDashboard, restoreDashboardRoute, writeDashboardRoute } from "./dashboard-navigation";
import { VaultScreen } from "./vault-screen";

function App() {
  const theme = useTheme();
  const [vault, setVault] = useState<VaultState>();
  const [failed, setFailed] = useState(false);
  const [route, setRoute] = useState<DashboardRoute>({ page: "domains" });

  useEffect(() => {
    let revision = 0;
    let resolvedVault: VaultState | undefined;
    function restore() {
      if (resolvedVault) setRoute(restoreDashboardRoute(resolvedVault.status === "unlocked" ? resolvedVault.sessionId : undefined));
    }
    function refresh() {
      const current = ++revision;
      void readVault().then((state) => {
        if (revision === current) {
          resolvedVault = state;
          restore();
          setVault(state);
        }
      }, () => {
        if (revision === current) {
          resolvedVault = undefined;
          setVault(undefined);
          setFailed(true);
        }
      });
    }
    window.addEventListener("popstate", restore);
    const stop = watchVault(refresh);
    refresh();
    return () => {
      revision++;
      stop();
      window.removeEventListener("popstate", restore);
    };
  }, []);

  const navigate: NavigateDashboard = (destination, { replace = false } = {}) => {
    if (vault?.status !== "unlocked") return;
    writeDashboardRoute(destination, vault.sessionId, replace);
    setRoute(destination);
  };

  return (
    <div className="min-h-dvh bg-background font-sans text-foreground">
      <header className="sticky top-0 z-30 h-14 border-b border-border bg-card/80 backdrop-blur-lg">
        <div className="flex h-full w-full items-center justify-between gap-3 px-4 lg:px-6">
          <span className="inline-flex items-center gap-2">
            <CloudflareBrand size="md" />
          </span>
          <ThemeMenu theme={theme} />
        </div>
      </header>
      {vault?.status === "unlocked"
        ? <Dashboard key={vault.sessionId} sessionId={vault.sessionId} connections={vault.connections}
            route={route} navigate={navigate} theme={theme} />
        : vault
          ? <VaultScreen key={vault.status} create={vault.status === "new"} />
          : <main className="mx-auto max-w-screen-2xl p-8">
              {failed
                ? <p role="alert">Could not read the vault. Reload the page to try again.</p>
                : <p role="status">Loading vault…</p>}
            </main>}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
