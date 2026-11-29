import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import { readVault, watchVault, type VaultState } from "@/lib/vault";
import "@/styles/theme.css";

import { Dashboard } from "./dashboard";
import { VaultScreen } from "./vault-screen";

function App() {
  const [vault, setVault] = useState<VaultState>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let revision = 0;
    function refresh() {
      const current = ++revision;
      void readVault().then((state) => {
        if (revision === current) setVault(state);
      }, () => {
        if (revision === current) {
          setVault(undefined);
          setFailed(true);
        }
      });
    }
    const stop = watchVault(refresh);
    refresh();
    return () => {
      revision++;
      stop();
    };
  }, []);

  return (
    <div className="min-h-dvh bg-muted font-sans text-foreground">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center gap-3 px-4 sm:px-8">
          <span aria-hidden="true" className="h-5 w-1 rounded-full bg-primary" />
          <span className="font-semibold">Cloudflare Toolkit</span>
        </div>
      </header>
      {vault?.status === "unlocked"
        ? <Dashboard key={vault.sessionId} sessionId={vault.sessionId} connections={vault.connections} />
        : vault
          ? <VaultScreen key={vault.status} create={vault.status === "new"} />
          : <main className="mx-auto max-w-7xl p-8">
              {failed
                ? <p role="alert">Could not read the vault. Reload the page to try again.</p>
                : <p role="status">Loading vault…</p>}
            </main>}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
