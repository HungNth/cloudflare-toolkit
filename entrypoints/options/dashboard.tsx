import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { listZones, type Zone } from "@/lib/cloudflare";
import { lockVault, removeConnection, storeConnection, accessConnection, type Connection } from "@/lib/vault";

import { Confirm, ErrorMessage, errorMessage, Field, formData, Modal, SelectField, useAction } from "./controls";
import { AddDomainForm } from "./domain-onboarding";
import { Records } from "./records";

interface Domain {
  zone: Zone;
  connections: Connection[];
}

interface Selection {
  zone: Zone;
  connectionId: string;
}

type DashboardView = "domains" | "connections";
type ZoneResult = { zones: Zone[] } | { error: string };

function useZones(sessionId: string, connections: Connection[]) {
  const [results, setResults] = useState<Record<string, ZoneResult>>({});
  const [attempt, setAttempt] = useState(0);
  const createdRevision = useRef(new Map<string, number>());

  useEffect(() => {
    let current = true;
    for (const { id } of connections) {
      const revision = createdRevision.current.get(id);
      async function load() {
        let result: ZoneResult;
        try {
          result = { zones: await listZones(accessConnection(sessionId, id)) };
        } catch (error) {
          result = { error: errorMessage(error) };
        }
        if (createdRevision.current.get(id) !== revision) return;
        if (current) setResults((prior) => ({ ...prior, [id]: result }));
      }
      void load();
    }
    return () => { current = false; };
  }, [sessionId, connections, attempt]);

  return {
    results,
    includeCreated(connectionId: string, zone: Zone) {
      createdRevision.current.set(connectionId, (createdRevision.current.get(connectionId) ?? 0) + 1);
      setResults((prior) => {
        const current = prior[connectionId];
        if (!current || !("zones" in current)) return prior;
        return {
          ...prior,
          [connectionId]: { zones: [...current.zones.filter(({ id }) => id !== zone.id), zone] },
        };
      });
    },
    reload() {
      setResults({});
      setAttempt((value) => value + 1);
    },
  };
}

function groupDomains(connections: Connection[], results: Record<string, ZoneResult>) {
  const domains = new Map<string, Domain>();
  for (const connection of connections) {
    const result = results[connection.id];
    if (!result || !("zones" in result)) continue;
    for (const zone of result.zones) {
      const domain = domains.get(zone.id);
      if (!domain) {
        domains.set(zone.id, { zone, connections: [connection] });
      } else if (!domain.connections.includes(connection)) {
        domain.connections.push(connection);
      }
    }
  }
  return [...domains.values()].sort((a, b) =>
    a.zone.name.localeCompare(b.zone.name) || a.zone.account.name.localeCompare(b.zone.account.name),
  );
}

function domainDestinations(connections: Connection[], results: Record<string, ZoneResult>) {
  return connections.flatMap((connection) => {
    const result = results[connection.id];
    if (!connection.accountToken || !result || !("zones" in result)) return [];
    const account = result.zones[0]?.account;
    if (result.zones.length && (!account?.id || result.zones.some((zone) => zone.account.id !== account.id))) return [];
    return [{ connection, account }];
  });
}

function domainSelection(selected: Selection | undefined, connections: Connection[], results: Record<string, ZoneResult>) {
  if (!selected) return undefined;
  const connection = connections.find(({ id }) => id === selected.connectionId);
  if (!connection) return undefined;
  const result = results[connection.id];
  return {
    connection,
    zone: result && "zones" in result ? result.zones.find(({ id }) => id === selected.zone.id) : selected.zone,
    error: result && "error" in result ? result.error : undefined,
    refreshing: !result,
  };
}

export function Dashboard({ sessionId, connections }: { sessionId: string; connections: Connection[] }) {
  const [view, setView] = useState<DashboardView>("domains");
  const [selected, setSelected] = useState<Selection>();
  const [choose, setChoose] = useState<string>();
  const [addingDomain, setAddingDomain] = useState(false);
  const [form, setForm] = useState<{ connection?: Connection }>();
  const [remove, setRemove] = useState<Connection>();
  const { results, reload, includeCreated } = useZones(sessionId, connections);
  const domains = groupDomains(connections, results);
  const selection = domainSelection(selected, connections, results);
  const zone = selection?.zone;
  const chosenDomain = domains.find(({ zone }) => zone.id === choose);
  const loading = connections.some(({ id }) => !results[id]);
  const destinations = domainDestinations(connections, results);

  function open(zone: Zone, connectionId: string) {
    setSelected({ zone, connectionId });
    setChoose(undefined);
  }

  function navigate(page: typeof view) {
    setView(page);
    setSelected(undefined);
  }

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-8 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-8 md:py-10">
      <DashboardNavigation view={view} navigate={navigate} sessionId={sessionId} />
      <main className="min-w-0">
        {selection && zone ? (
          <Records key={`${zone.id}:${selection.connection.id}`} zone={zone}
            connection={selection.connection} sessionId={sessionId} back={() => navigate("domains")}
            refreshing={selection.refreshing} refreshError={selection.error}
            refresh={() => {
              setSelected({ zone, connectionId: selection.connection.id });
              reload();
            }} />
        ) : (
          <DashboardCatalog view={view} canAddDomain={destinations.length > 0} unavailable={Boolean(selection)}
            hasConnections={connections.length > 0} addConnection={() => setForm({})} addDomain={() => setAddingDomain(true)}
            refresh={() => { setSelected(undefined); reload(); }}>
            {view === "domains"
              ? <DomainList connections={connections} results={results} domains={domains} loading={loading}
                  select={({ zone, connections: available }) => {
                    const [only, other] = available;
                    if (only && !other) open(zone, only.id);
                    else setChoose(zone.id);
                  }} />
              : <ConnectionList connections={connections} results={results}
                  replace={(connection) => setForm({ connection })} remove={setRemove} />}
          </DashboardCatalog>
        )}
      </main>
      {chosenDomain && (
        <ChooseConnection domain={chosenDomain} loading={loading}
          select={(id) => open(chosenDomain.zone, id)} dismiss={() => setChoose(undefined)} />
      )}
      {addingDomain && (
        <AddDomainForm sessionId={sessionId} destinations={destinations} dismiss={() => setAddingDomain(false)}
          refresh={() => { setAddingDomain(false); reload(); }}
          created={(zone, connectionId) => {
            setAddingDomain(false);
            includeCreated(connectionId, zone);
            open(zone, connectionId);
          }} />
      )}
      {form && <ConnectionForm sessionId={sessionId} connection={form.connection} dismiss={() => setForm(undefined)} />}
      {remove && (
        <Confirm title="Remove connection?" description={`Remove the saved token for ${remove.email} from this device.`}
          actionLabel="Remove connection" dismiss={() => setRemove(undefined)} confirm={async () => {
            await removeConnection(sessionId, remove.id);
            setRemove(undefined);
          }} />
      )}
    </div>
  );
}

function DashboardNavigation({ view, navigate, sessionId }: {
  view: DashboardView;
  navigate: (view: DashboardView) => void;
  sessionId: string;
}) {
  const lock = useAction();
  return (
    <aside className="flex flex-wrap items-start gap-2 md:flex-col">
      <nav aria-label="Toolkit" className="flex flex-wrap gap-1 md:w-full md:flex-col">
        <Button variant={view === "domains" ? "outline" : "ghost"} aria-current={view === "domains" ? "page" : undefined}
          type="button" className="md:justify-start" onClick={() => navigate("domains")}>Domains</Button>
        <Button variant={view === "connections" ? "outline" : "ghost"} aria-current={view === "connections" ? "page" : undefined}
          type="button" className="md:justify-start" onClick={() => navigate("connections")}>Connections</Button>
      </nav>
      <div className="md:mt-4 md:w-full md:border-t md:border-border md:pt-4">
        <Button type="button" variant="ghost" disabled={lock.busy} onClick={() => void lock.run(() => lockVault(sessionId))}>Lock vault</Button>
        {lock.error && <ErrorMessage message={lock.error} />}
      </div>
    </aside>
  );
}

function DashboardCatalog({ view, canAddDomain, unavailable, hasConnections, addConnection, addDomain, refresh, children }: {
  view: DashboardView;
  canAddDomain: boolean;
  unavailable: boolean;
  hasConnections: boolean;
  addConnection: () => void;
  addDomain: () => void;
  refresh: () => void;
  children: ReactNode;
}) {
  const showAddDomain = view === "domains" && canAddDomain;
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">{view === "domains" ? "Domains" : "Connections"}</h1>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant={showAddDomain ? "outline" : "default"} onClick={addConnection}>Add connection</Button>
          {showAddDomain && <Button type="button" onClick={addDomain}>Add domain</Button>}
        </div>
      </div>
      {unavailable && <ErrorMessage message="This domain is no longer available through the selected connection." />}
      {children}
      {hasConnections && <Button type="button" variant="outline" className="justify-self-start" onClick={refresh}>Refresh domains</Button>}
    </div>
  );
}

function ChooseConnection({ domain, loading, select, dismiss }: {
  domain: Domain;
  loading: boolean;
  select: (id: string) => void;
  dismiss: () => void;
}) {
  return (
    <Modal title="Choose a connection" description={`${domain.zone.name} · ${domain.zone.account.name}`} dismiss={dismiss}>
      <ul className="grid gap-2">
        {domain.connections.map(({ id, email }, index) => (
          <li key={id}>
            <Button type="button" variant="outline" className="w-full wrap-anywhere" disabled={loading}
              onClick={() => select(id)}>
              {email}{domain.connections.filter((connection) => connection.email === email).length > 1 && ` · Connection ${index + 1}`}
            </Button>
          </li>
        ))}
      </ul>
      <Button type="button" variant="ghost" onClick={dismiss}>Cancel</Button>
    </Modal>
  );
}

function DomainList({ connections, results, domains, loading, select }: {
  connections: Connection[];
  results: Record<string, ZoneResult>;
  domains: Domain[];
  loading: boolean;
  select: (domain: Domain) => void;
}) {
  return (
    <>
      {connections.map(({ id, email }) => {
        const result = results[id];
        return result && "error" in result
          ? <ErrorMessage key={id} message={`${email} · ${result.error}`} />
          : null;
      })}
      <div className="overflow-x-auto rounded-lg border border-border bg-background">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted">
            <tr>
              <th scope="col" className="px-4 py-3">Domain</th>
              <th scope="col" className="px-4 py-3">Cloudflare account</th>
              <th scope="col" className="px-4 py-3">Management email</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {domains.map(({ zone, connections: available }) => (
              <tr key={zone.id}>
                <th scope="row" className="px-2 py-1 font-normal">
                  <Button type="button" variant="link" disabled={loading} onClick={() => select({ zone, connections: available })}>{zone.name}</Button>
                </th>
                <td className="px-4 py-3">{zone.account.name}</td>
                <td className="px-4 py-3 wrap-anywhere">
                  {available.map(({ id, email }) => <div key={id}>{email}</div>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <p role="status" className="p-4 text-sm text-muted-foreground">Loading domains…</p>}
        {!loading && !domains.length && (
          <p className="p-4 text-sm text-muted-foreground">
            {connections.length ? "No domains are available. Check your connections." : "Add a Cloudflare connection to see your domains."}
          </p>
        )}
      </div>
    </>
  );
}

function ConnectionList({ connections, results, replace, remove }: {
  connections: Connection[];
  results: Record<string, ZoneResult>;
  replace: (connection: Connection) => void;
  remove: (connection: Connection) => void;
}) {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-background">
      {connections.map((connection) => {
        const result = results[connection.id];
        return (
          <li key={connection.id} className="grid gap-3 px-4 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="min-w-0">
              <p className="wrap-anywhere font-medium">{connection.email}</p>
              <p className="text-sm text-muted-foreground">{connection.accountToken ? "Account API Token" : "User API Token"}</p>
              {result && "error" in result
                ? <p role="alert" className="text-sm text-destructive">{result.error}</p>
                : <p className="text-sm text-muted-foreground">{result ? `${result.zones.length} domains` : "Checking access…"}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => replace(connection)}>Replace token</Button>
              <Button type="button" variant="ghost" onClick={() => remove(connection)}>Remove</Button>
            </div>
          </li>
        );
      })}
      {!connections.length && <li className="p-4 text-sm text-muted-foreground">No Cloudflare connections yet.</li>}
    </ul>
  );
}

type TokenType = "account" | "user";

function detectTokenType(token: string): TokenType | undefined {
  const trimmed = token.trim();
  if (trimmed.startsWith("cfat_")) return "account";
  if (trimmed.startsWith("cfut_")) return "user";
  return undefined;
}

function ConnectionForm({ sessionId, connection, dismiss }: {
  sessionId: string;
  connection?: Connection;
  dismiss: () => void;
}) {
  const [tokenType, setTokenType] = useState<TokenType>(
    connection ? (connection.accountToken ? "account" : "user") : "account",
  );
  const { busy, error, run } = useAction();
  return (
    <Modal title={connection ? "Replace API token" : "Add Cloudflare connection"}
      description="Use a scoped token with Zone Read to list domains. DNS Read or DNS Edit controls access to DNS records."
      dismiss={dismiss} busy={busy}>
      <form className="grid gap-4" onSubmit={(event) => {
        const data = formData(event);
        void run(async () => {
          const token = String(data.get("token")).trim();
          if (!token) throw new Error("Enter an API token.");
          const email = connection?.email ?? String(data.get("email")).trim();
          const resolvedType = connection ? tokenType : (detectTokenType(token) ?? tokenType);
          await storeConnection(sessionId, {
            email, token, accountToken: resolvedType === "account",
          }, connection?.id);
          dismiss();
        });
      }}>
        {connection
          ? <p className="wrap-anywhere text-sm font-medium">{connection.email}</p>
          : <Field label="Management email" name="email" type="email" autoComplete="off" required />}
        <SelectField label="Token type" name="tokenType" value={tokenType}
          onChange={(event) => setTokenType(event.target.value === "account" ? "account" : "user")}>
          <option value="account">Account API Token</option>
          <option value="user">User API Token</option>
        </SelectField>
        <Field label="Cloudflare API token" name="token" type="password" autoComplete="off" required
          onChange={connection ? undefined : (event) => {
            const detected = detectTokenType(event.currentTarget.value);
            if (detected) setTokenType(detected);
          }} />
        {error && <ErrorMessage message={error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
          <Button type="submit" disabled={busy}>{connection ? "Replace token" : "Save connection"}</Button>
        </div>
      </form>
    </Modal>
  );
}
