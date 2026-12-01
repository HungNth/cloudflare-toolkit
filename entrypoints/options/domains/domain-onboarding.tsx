import { type ReactNode, useEffect, useState } from "react";
import { Collapsible } from "@base-ui/react/collapsible";

import { Button, buttonVariants } from "@/components/ui/button";
import { createZone, ZoneCreationUnconfirmed, type Zone } from "@/lib/cloudflare";
import { accessConnection, type Connection } from "@/lib/vault";

import { ErrorMessage, Field, formData, Modal, SelectField, useAction } from "../controls";

interface Destination {
  connection: Connection;
  account: Zone["account"] | undefined;
}

export function AddDomainForm({ open, sessionId, destinations, dismiss, refresh, created }: {
  open: boolean;
  sessionId: string;
  destinations: Destination[];
  dismiss: () => void;
  refresh: () => void;
  created: (zone: Zone, connectionId: string) => void;
}) {
  return (
    <Modal open={open} title="Add domain" description="Add a domain you already own to Cloudflare with Full setup."
      dismiss={dismiss}>
      <AddDomainBody sessionId={sessionId} destinations={destinations} dismiss={dismiss} refresh={refresh} created={created} />
    </Modal>
  );
}

function AddDomainBody({ sessionId, destinations, dismiss, refresh, created }: {
  sessionId: string;
  destinations: Destination[];
  dismiss: () => void;
  refresh: () => void;
  created: (zone: Zone, connectionId: string) => void;
}) {
  const [connectionId, setConnectionId] = useState(destinations.length === 1 ? destinations[0]?.connection.id ?? "" : "");
  const [unconfirmed, setUnconfirmed] = useState(false);
  const { busy, error, run } = useAction();
  const destination = destinations.find(({ connection }) => connection.id === connectionId);

  return (
    <form className="grid gap-4" onSubmit={(event) => {
      const data = formData(event);
      if (!destination || busy || unconfirmed) return;
      void run(async () => {
        try {
          const access = accessConnection(sessionId, connectionId);
          const accountId = destination.account?.id ?? String(data.get("accountId")).trim().toLowerCase();
          const zone = await createZone(String(data.get("domain")).trim(), accountId, access);
          created(zone, connectionId);
        } catch (error) {
          if (error instanceof ZoneCreationUnconfirmed) setUnconfirmed(true);
          throw error;
        }
      });
    }}>
      <SelectField label="Cloudflare account" name="connection" value={connectionId} required disabled={busy || unconfirmed}
        onChange={(event) => setConnectionId(event.target.value)}>
        <option value="" disabled>Select an account</option>
        {destinations.map(({ connection, account }, index) => (
          <option key={connection.id} value={connection.id}>
            {account?.name ?? "No visible domains"} · {connection.email}
            {destinations.some((other) => other.connection.id !== connection.id &&
              other.connection.email === connection.email && other.account?.name === account?.name) &&
              ` · Connection ${index + 1}`}
          </option>
        ))}
      </SelectField>
      {destination && !destination.account && (
        <div className="grid gap-1">
          <Field key={connectionId} label="Account ID" name="accountId" required maxLength={32} autoComplete="off"
            aria-describedby="account-id-help" disabled={busy || unconfirmed} />
          <p id="account-id-help" className="text-sm text-muted-foreground">
            Select the intended account in Cloudflare Dashboard and use <strong>Copy account ID</strong> in search.
          </p>
        </div>
      )}
      <Field label="Apex domain" name="domain" placeholder="example.com" maxLength={254} autoComplete="off"
        required disabled={busy || unconfirmed} />
      {destinations.length === 0 && <ErrorMessage message="No Account API Token connection is available. Check Connections and try again." />}
      {error && <ErrorMessage message={error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
        {unconfirmed
          ? <Button type="button" onClick={refresh}>Refresh domains</Button>
          : <Button type="submit" disabled={!destination || busy}>{busy ? "Creating…" : "Create zone"}</Button>}
      </div>
    </form>
  );
}

const domainStatusColors = new Map([
  ["active", "text-success"],
  ["pending", "text-warning"],
]);

function useNameserverCopy() {
  const [copied, setCopied] = useState<{ nameserver: string }>();
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => {
      setCopied((current) => current === copied ? undefined : current);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function copy(nameserver: string) {
    void run(async () => {
      try {
        await navigator.clipboard.writeText(nameserver);
        setCopied({ nameserver });
      } catch (error) {
        setCopied((current) => current?.nameserver === nameserver ? undefined : current);
        throw error;
      }
    });
  }

  return { copiedNameserver: copied?.nameserver, copying: busy, copyError: error, copy };
}

function NameserverList({ zone, copiedNameserver, copying, copy }: {
  zone: Zone;
  copiedNameserver?: string;
  copying: boolean;
  copy: (nameserver: string) => void;
}) {
  const nameservers = zone.type === "full" && Array.isArray(zone.name_servers)
    ? zone.name_servers.filter((name) => typeof name === "string" && name)
    : [];
  if (!nameservers.length) return null;

  return (
    <div className="grid gap-2 text-sm">
      <h2 className="font-semibold">Cloudflare nameservers</h2>
      <ul className="grid gap-1">
        {nameservers.map((nameserver) => {
          const confirmed = copiedNameserver === nameserver;
          return (
            <li key={nameserver} className="flex flex-wrap items-center gap-2">
              <span className="wrap-anywhere font-mono text-xs">{nameserver}</span>
              <Button type="button" variant="outline" size="xs" className="w-16 aria-disabled:cursor-not-allowed"
                aria-label={`${confirmed ? "Copied" : "Copy"} ${nameserver}`}
                disabled={copying} focusableWhenDisabled onClick={() => copy(nameserver)}>
                {confirmed ? <span className="text-success">Copied</span> : "Copy"}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function DomainSetup({ zone, refresh, refreshing, refreshDisabled, refreshError, actions, children }: {
  zone: Zone;
  refresh: () => void;
  refreshing: boolean;
  refreshDisabled?: boolean;
  refreshError?: string;
  actions: ReactNode;
  children?: ReactNode;
}) {
  const { copiedNameserver, copying, copyError, copy } = useNameserverCopy();

  const refreshButton = (
    <Button type="button" variant="outline" disabled={refreshing || refreshDisabled} onClick={refresh}>
      {refreshing ? "Refreshing…" : "Refresh domain"}
    </Button>
  );
  if (!zone.status) {
    return (
      <section aria-label="Domain setup" className="grid justify-items-start gap-2">
        {zone.paused && <strong className="text-warning">Paused</strong>}
        {refreshError && <ErrorMessage message={refreshError} />}
        <div className="flex items-center gap-2">{refreshButton}{actions}</div>
        {children}
      </section>
    );
  }

  const dnsUrl = `https://dash.cloudflare.com/${encodeURIComponent(zone.account.id)}/${encodeURIComponent(zone.name)}/dns/records`;
  return (
    <section aria-label="Domain setup" className="grid gap-3 rounded-xl border border-border bg-card p-4">
      <Collapsible.Root key={zone.status} defaultOpen={zone.status !== "active"} className="grid">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Collapsible.Trigger render={<Button variant="ghost" className="grow justify-start" />}>
            <span aria-hidden="true" className="size-2 -rotate-45 border-r-2 border-b-2 transition-transform duration-180 ease-out group-aria-expanded/button:rotate-45 motion-reduce:transition-none" />
            <span role="status">
              Domain status <strong className={domainStatusColors.get(zone.status)}>{zone.status.charAt(0).toUpperCase() + zone.status.slice(1)}</strong>
              {zone.paused && <strong className="ml-2 rounded bg-muted px-2 py-1 text-xs text-warning">Paused</strong>}
            </span>
          </Collapsible.Trigger>
          {refreshButton}
          {actions}
        </div>
        {refreshError && <div className="mt-3"><ErrorMessage message={refreshError} /></div>}
        <Collapsible.Panel className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-out data-starting-style:h-0 data-ending-style:h-0 motion-reduce:transition-none [&[hidden]:not([hidden='until-found'])]:hidden">
          <div className="grid gap-3 pt-3">
            <NameserverList zone={zone} copiedNameserver={copiedNameserver} copying={copying} copy={copy} />
            {zone.status === "pending" && (
              <p className="text-sm text-muted-foreground">
                Review your DNS records or use <strong>Import and Export</strong> to import a BIND zone file before changing nameservers at your registrar.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <a className={buttonVariants({ variant: "link" })} href={dnsUrl} target="_blank" rel="noreferrer">Open Cloudflare DNS</a>
            </div>
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
      {children}
      <span role="status" className="sr-only">{copiedNameserver && !copying && !copyError && `Copied ${copiedNameserver}`}</span>
      {copyError && <ErrorMessage message={`Could not copy nameserver. ${copyError}`} />}
    </section>
  );
}
