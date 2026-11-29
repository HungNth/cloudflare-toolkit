import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { listZones, type Zone } from "@/lib/cloudflare";
import { lockVault, removeConnection, storeConnection, accessConnection, type Connection } from "@/lib/vault";

import { Confirm, ErrorMessage, errorMessage, Field, formData, Modal, useAction } from "./controls";
import { Records } from "./records";

interface Domain {
  zone: Zone;
  connections: Connection[];
}

type ZoneResult = { zones: Zone[] } | { error: string };

function useZones(sessionId: string, connections: Connection[]) {
  const [results, setResults] = useState<Record<string, ZoneResult>>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    for (const { id } of connections) {
      async function load() {
        let result: ZoneResult;
        try {
          result = { zones: await listZones(accessConnection(sessionId, id)) };
        } catch (error) {
          result = { error: errorMessage(error) };
        }
        if (current) setResults((prior) => ({ ...prior, [id]: result }));
      }
      void load();
    }
    return () => { current = false; };
  }, [sessionId, connections, attempt]);

  return {
    results,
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

export function Dashboard({ sessionId, connections }: { sessionId: string; connections: Connection[] }) {
  const [view, setView] = useState<"domains" | "connections">("domains");
  const [selected, setSelected] = useState<{ zone: Zone; connectionId: string }>();
  const [choose, setChoose] = useState<string>();
  const [form, setForm] = useState<{ connection?: Connection }>();
  const [remove, setRemove] = useState<Connection>();
  const { results, reload } = useZones(sessionId, connections);
  const lock = useAction();
  const domains = groupDomains(connections, results);
  const selectedConnection = connections.find(({ id }) => id === selected?.connectionId);
  const chosenDomain = domains.find(({ zone }) => zone.id === choose);
  const loading = connections.some(({ id }) => !results[id]);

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
      <main className="min-w-0">
        {selected && selectedConnection ? (
          <Records key={`${selected.zone.id}:${selectedConnection.id}`} zone={selected.zone}
            connection={selectedConnection} sessionId={sessionId} back={() => navigate("domains")} />
        ) : (
          <div className="grid gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-3xl font-semibold tracking-tight">{view === "domains" ? "Domains" : "Connections"}</h1>
              <Button type="button" onClick={() => setForm({})}>Add connection</Button>
            </div>
            {view === "domains"
              ? <DomainList connections={connections} results={results} domains={domains} loading={loading}
                  select={({ zone, connections: available }) => {
                    const [only, other] = available;
                    if (only && !other) open(zone, only.id);
                    else setChoose(zone.id);
                  }} />
              : <ConnectionList connections={connections} results={results}
                  replace={(connection) => setForm({ connection })} remove={setRemove} />}
            {connections.length > 0 && <Button type="button" variant="outline" className="justify-self-start" onClick={reload}>Refresh domains</Button>}
          </div>
        )}
      </main>
      {chosenDomain && (
        <Modal title="Choose a connection" description={`${chosenDomain.zone.name} · ${chosenDomain.zone.account.name}`} dismiss={() => setChoose(undefined)}>
          <ul className="grid gap-2">
            {chosenDomain.connections.map(({ id, email }, index) => (
              <li key={id}>
                <Button type="button" variant="outline" className="w-full wrap-anywhere" disabled={loading}
                  onClick={() => open(chosenDomain.zone, id)}>
                  {email}{chosenDomain.connections.filter((connection) => connection.email === email).length > 1 && ` · Connection ${index + 1}`}
                </Button>
              </li>
            ))}
          </ul>
          <Button type="button" variant="ghost" onClick={() => setChoose(undefined)}>Cancel</Button>
        </Modal>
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

function ConnectionForm({ sessionId, connection, dismiss }: {
  sessionId: string;
  connection?: Connection;
  dismiss: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <Modal title={connection ? "Replace API token" : "Add Cloudflare connection"}
      description="Use a scoped Cloudflare user API token with Zone Read and DNS Edit for the domains you want to manage."
      dismiss={dismiss} busy={busy}>
      <form className="grid gap-4" onSubmit={(event) => {
        const data = formData(event);
        void run(async () => {
          const token = String(data.get("token")).trim();
          if (!token) throw new Error("Enter an API token.");
          const email = connection?.email ?? String(data.get("email")).trim();
          await storeConnection(sessionId, email, token, connection?.id);
          dismiss();
        });
      }}>
        {connection
          ? <p className="wrap-anywhere text-sm font-medium">{connection.email}</p>
          : <Field label="Management email" name="email" type="email" autoComplete="off" required />}
        <Field label="Cloudflare API token" name="token" type="password" autoComplete="off" required />
        {error && <ErrorMessage message={error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
          <Button type="submit" disabled={busy}>{connection ? "Replace token" : "Save connection"}</Button>
        </div>
      </form>
    </Modal>
  );
}
