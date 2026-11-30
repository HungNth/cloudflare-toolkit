import { cn } from "cn";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { isCloudflareAccessDenied, listZones, type Zone } from "@/lib/cloudflare";
import { isDomainSort, readDomainSort, writeDomainSort, type DomainSort } from "@/lib/preferences";
import { type Theme } from "@/lib/theme";
import { lockVault, removeConnection, storeConnection, accessConnection, type Connection } from "@/lib/vault";

import { Confirm, ErrorMessage, errorMessage, Field, formData, Modal, SelectField, useAction, useDialogState } from "./controls";
import { dashboardHref, type DashboardRoute, type NavigateDashboard } from "./dashboard-navigation";
import { createDnsRecordCache, type DnsRecordCache } from "./dns-record-cache";
import {
  accountFilterOptions,
  type Domain,
  type DomainFilters,
  emailFilterOptions,
  filterDomains,
  groupDomains,
  sortDomains,
  type ZoneResult,
} from "./domain-catalog";
import { AddDomainForm } from "./domain-onboarding";
import { DomainSearch } from "./domain-search";
import { Records } from "./records";
import { Settings } from "./settings";

const dashboardPages = [["domains", "Domains"], ["connections", "Connections"], ["settings", "Settings"]] as const;
type DashboardPage = (typeof dashboardPages)[number][0];

function useZones(sessionId: string, connections: Connection[], recordCache: DnsRecordCache) {
  const [results, setResults] = useState<Record<string, ZoneResult>>({});
  const [attempt, setAttempt] = useState(0);
  const zoneRevision = useRef(new Map<string, number>());

  useEffect(() => {
    let current = true;
    for (const { id } of connections) {
      const revision = zoneRevision.current.get(id);
      async function load() {
        let result: ZoneResult;
        try {
          result = { zones: await listZones(accessConnection(sessionId, id)) };
        } catch (error) {
          result = { error: errorMessage(error), accessDenied: isCloudflareAccessDenied(error) };
        }
        if (zoneRevision.current.get(id) !== revision) return;
        if (!current) return;
        if ("error" in result && result.accessDenied) recordCache.discardConnection(id);
        else if ("zones" in result) recordCache.retainZonesForConnection(id, result.zones.map((zone) => zone.id));
        setResults((prior) => ({ ...prior, [id]: result }));
      }
      void load();
    }
    return () => { current = false; };
  }, [sessionId, connections, attempt, recordCache]);

  function updateConnectionResult(connectionId: string, updater: (current: ZoneResult | undefined) => ZoneResult | undefined) {
    zoneRevision.current.set(connectionId, (zoneRevision.current.get(connectionId) ?? 0) + 1);
    setResults((prior) => {
      const next = updater(prior[connectionId]);
      return next && next !== prior[connectionId] ? { ...prior, [connectionId]: next } : prior;
    });
  }

  return {
    results,
    includeCreated(connectionId: string, zone: Zone) {
      updateConnectionResult(connectionId, (current) => {
        if (!current || !("zones" in current)) return current;
        return { zones: [...current.zones.filter(({ id }) => id !== zone.id), zone] };
      });
    },
    updateZone(connectionId: string, zone: Zone) {
      updateConnectionResult(connectionId, (current) => {
        if (!current || !("zones" in current)) return current;
        const exists = current.zones.some(({ id }) => id === zone.id);
        return {
          zones: exists ? current.zones.map((item) => (item.id === zone.id ? zone : item)) : [...current.zones, zone],
        };
      });
    },
    loseZoneAccess(connectionId: string, zoneId: string, failure: { message: string; tokenRevoked: boolean }) {
      updateConnectionResult(connectionId, (current) => {
        if (failure.tokenRevoked || !current || !("zones" in current)) {
          return { error: failure.message, accessDenied: true };
        }
        return { zones: current.zones.filter(({ id }) => id !== zoneId) };
      });
    },
    reload({ keepResults = false } = {}) {
      if (!keepResults) setResults({});
      setAttempt((value) => value + 1);
    },
  };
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

function useRecordsDestination(route: DashboardRoute, connections: Connection[], results: Record<string, ZoneResult>) {
  const [confirmed, setConfirmed] = useState<{ zone: Zone; connectionId: string }>();
  const connection = route.page === "records" ? connections.find(({ id }) => id === route.connectionId) : undefined;
  const result = connection ? results[connection.id] : undefined;
  const discovered = result && "zones" in result ? result.zones : undefined;
  const failure = result && "error" in result ? result : undefined;
  const zoneId = route.page === "records" ? route.zoneId : undefined;
  const listed = discovered?.find(({ id }) => id === zoneId);
  const previous = confirmed && confirmed.connectionId === connection?.id && confirmed.zone.id === zoneId
    ? confirmed.zone : undefined;

  if (connection && listed && listed !== previous) setConfirmed({ zone: listed, connectionId: connection.id });
  else if (confirmed && !previous) setConfirmed(undefined);

  const unavailable = route.page === "records"
    ? !connection
      ? "The selected connection was removed. Choose a connection from Domains."
      : failure?.accessDenied || (discovered && !listed)
        ? "This domain is no longer available through the selected connection."
        : undefined
    : undefined;

  return {
    connection,
    zone: listed ?? previous,
    unavailable,
    error: failure?.error,
    setRefreshedZone(connectionId: string, zone: Zone) {
      setConfirmed((current) =>
        current && current.connectionId === connectionId && current.zone.id === zone.id
          ? { zone, connectionId }
          : current,
      );
    },
  };
}

export function Dashboard({ sessionId, connections, route, navigate, theme }: {
  sessionId: string;
  connections: Connection[];
  route: DashboardRoute;
  navigate: NavigateDashboard;
  theme: Theme;
}) {
  const view = route.page === "records" ? "domains" : route.page;
  const [catalogNotice, setCatalogNotice] = useState<string>();
  const [choose, setChoose] = useState<string>();
  const [addingDomain, setAddingDomain] = useState<number>();
  const [form, setForm] = useState<{ connection?: Connection }>();
  const [remove, setRemove] = useState<Connection>();
  const [sort, setSort] = useState<DomainSort>("name");
  const [filters, setFilters] = useState<DomainFilters>({ accountId: "", email: "" });
  const sortTouched = useRef(false);
  const [openRevision, setOpenRevision] = useState(0);
  const navigationRevision = useRef(0);
  const [recordCache] = useState(createDnsRecordCache);
  const { results, reload, includeCreated, updateZone, loseZoneAccess } = useZones(sessionId, connections, recordCache);

  useEffect(() => () => recordCache.dispose(), [recordCache]);

  useEffect(() => {
    recordCache.retainConnections(connections.map(({ id }) => id));
  }, [recordCache, connections]);
  const domains = groupDomains(connections, results);
  const visibleDomains = sortDomains(filterDomains(domains, filters), sort);
  const accounts = accountFilterOptions(domains);
  const emails = emailFilterOptions(domains);
  const { connection, zone, unavailable, error: zoneError, setRefreshedZone } = useRecordsDestination(route, connections, results);
  if (unavailable && (catalogNotice !== unavailable || choose !== undefined)) {
    setCatalogNotice(unavailable);
    setChoose(undefined);
  }
  const openDomain = zone ? domains.find((domain) => domain.zone.id === zone.id) : undefined;
  const chosenDomain = domains.find(({ zone }) => zone.id === choose);
  const chooseDialog = useDialogState(chosenDomain);
  const connectionDialog = useDialogState(form);
  const removeDialog = useDialogState(remove);
  const destinationKey = route.page === "records"
    ? `records:${route.zoneId}:${route.connectionId}:${openRevision}`
    : route.page;
  const loading = connections.some(({ id }) => !results[id]);
  const destinations = domainDestinations(connections, results);

  useEffect(() => {
    let current = true;
    void readDomainSort().then((saved) => {
      if (current && !sortTouched.current) setSort(saved);
    });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    window.addEventListener("popstate", closeDestination);
    return () => window.removeEventListener("popstate", closeDestination);
  }, []);

  useEffect(() => {
    if (unavailable) navigate({ page: "domains" }, { replace: true });
  }, [unavailable, navigate]);

  function updateSort(next: DomainSort) {
    sortTouched.current = true;
    setSort(next);
    void writeDomainSort(next);
  }

  function open(zone: Zone, connectionId: string) {
    closeDestination();
    setOpenRevision((revision) => revision + 1);
    navigate({ page: "records", zoneId: zone.id, connectionId });
  }

  function selectDomain(domain: Domain) {
    const [only, other] = domain.connections;
    if (only && !other) open(domain.zone, only.id);
    else setChoose(domain.zone.id);
  }

  function closeDestination() {
    navigationRevision.current++;
    setCatalogNotice(undefined);
    setChoose(undefined);
    setAddingDomain(undefined);
    setForm(undefined);
    setRemove(undefined);
  }

  function navigatePage(page: DashboardPage) {
    closeDestination();
    navigate({ page });
  }

  return (
    <div className="w-full md:grid md:min-h-[calc(100dvh-3.5rem)] md:grid-cols-[14rem_minmax(0,1fr)]">
      <DashboardNavigation view={view} navigate={navigatePage} sessionId={sessionId} />
      <main className="min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div key={destinationKey} className="toolkit-page-enter mx-auto w-full max-w-screen-2xl">
          {connection && zone && !unavailable ? (
            <Records key={`${zone.id}:${connection.id}:${openRevision}`} zone={zone}
              accountLabel={openDomain?.accountLabel ?? zone.account.name}
              connection={connection} sessionId={sessionId} recordCache={recordCache}
              search={<DomainSearch domains={domains} disabled={loading} onSelect={selectDomain} />}
              back={() => navigatePage("domains")}
              discoveryError={zoneError}
              onZoneUpdated={(updatedZone) => {
                updateZone(connection.id, updatedZone);
                setRefreshedZone(connection.id, updatedZone);
              }}
              onAccessLost={(failure) => {
                if (failure.tokenRevoked) recordCache.discardConnection(connection.id);
                else recordCache.discardEntry(zone.id, connection.id);
                loseZoneAccess(connection.id, zone.id, failure);
              }} />
          ) : route.page === "records" && !unavailable ? (
            <section className="grid gap-5">
              <Button type="button" variant="link" className="justify-self-start px-0"
                onClick={() => navigatePage("domains")}>Back to domains</Button>
              <h1 className="text-3xl font-semibold tracking-tight">DNS Records</h1>
              {zoneError ? (
                <>
                  <ErrorMessage message={zoneError} />
                  <Button type="button" variant="outline" className="justify-self-start" onClick={() => reload()}>Retry</Button>
                </>
              ) : <p role="status">Loading domain…</p>}
            </section>
          ) : view === "settings" ? <Settings theme={theme} sessionId={sessionId} /> : (
            <DashboardCatalog view={view} canAddDomain={destinations.length > 0} notice={unavailable ?? catalogNotice}
              hasConnections={connections.length > 0} addConnection={() => setForm({})}
              addDomain={() => setAddingDomain(navigationRevision.current)}
              refresh={() => {
                setCatalogNotice(undefined);
                reload();
              }}>
              {view === "domains"
                ? <DomainList connections={connections} results={results} domains={visibleDomains}
                    allDomains={domains} accounts={accounts} emails={emails} sort={sort} onSortChange={updateSort}
                    filters={filters} onFiltersChange={setFilters} loading={loading}
                    select={selectDomain} />
                : <ConnectionList connections={connections} results={results}
                    replace={(connection) => setForm({ connection })} remove={setRemove} />}
            </DashboardCatalog>
          )}
        </div>
      </main>
      <ChooseConnection open={chooseDialog.open} domain={chooseDialog.value} loading={loading}
        select={(id) => {
          if (chooseDialog.value) open(chooseDialog.value.zone, id);
        }}
        dismiss={() => setChoose(undefined)} onOpenChangeComplete={chooseDialog.onOpenChangeComplete} />
      <AddDomainForm open={addingDomain !== undefined} sessionId={sessionId} destinations={destinations}
        dismiss={() => setAddingDomain(undefined)}
        refresh={() => { setAddingDomain(undefined); reload(); }}
        created={(zone, connectionId) => {
          if (addingDomain !== navigationRevision.current) {
            reload({ keepResults: true });
            return;
          }
          includeCreated(connectionId, zone);
          setAddingDomain(undefined);
          open(zone, connectionId);
        }} />
      <ConnectionForm open={connectionDialog.open} sessionId={sessionId} connection={connectionDialog.value?.connection}
        dismiss={() => setForm(undefined)} onOpenChangeComplete={connectionDialog.onOpenChangeComplete} />
      <Confirm open={removeDialog.open} title="Remove connection?"
        description={removeDialog.value ? `Remove the saved token for ${removeDialog.value.email} from this device.` : ""}
        actionLabel="Remove connection" dismiss={() => setRemove(undefined)}
        onOpenChangeComplete={removeDialog.onOpenChangeComplete} confirm={async () => {
          if (!removeDialog.value) return;
          await removeConnection(sessionId, removeDialog.value.id);
          setRemove(undefined);
        }} />
    </div>
  );
}

function DashboardNavigation({ view, navigate, sessionId }: {
  view: DashboardPage;
  navigate: (page: DashboardPage) => void;
  sessionId: string;
}) {
  const lock = useAction();
  return (
    <aside className="border-b border-border bg-background px-4 py-3 md:sticky md:top-14 md:flex md:h-[calc(100dvh-3.5rem)] md:flex-col md:overflow-y-auto md:border-r md:border-b-0 md:px-3 md:py-5">
      <p className="mb-1.5 px-3 text-[11px] font-medium tracking-[0.05em] text-muted-foreground uppercase">Workspace</p>
      <nav aria-label="Toolkit" className="flex flex-wrap gap-1 md:w-full md:flex-col">
        {dashboardPages.map(([page, label]) => (
          <a key={page} href={dashboardHref({ page })} aria-current={view === page ? "page" : undefined}
            className={cn(
              "toolkit-hover flex min-h-9 items-center rounded-lg px-3 text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              view === page
                ? "bg-accent font-semibold text-foreground"
                : "font-medium text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
            onClick={(event) => {
              if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              event.preventDefault();
              navigate(page);
            }}>
            {label}
          </a>
        ))}
      </nav>
      <div className="mt-3 border-t border-border pt-3 md:mt-4 md:w-full">
        <Button type="button" variant="ghost" className="w-full justify-start text-[13px] text-muted-foreground hover:text-foreground"
          disabled={lock.busy} onClick={() => void lock.run(() => lockVault(sessionId))}>Lock vault</Button>
        {lock.error && <ErrorMessage message={lock.error} />}
      </div>
    </aside>
  );
}

function DashboardCatalog({ view, canAddDomain, notice, hasConnections, addConnection, addDomain, refresh, children }: {
  view: "domains" | "connections";
  canAddDomain: boolean;
  notice?: string;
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
      {notice && <ErrorMessage message={notice} />}
      {children}
      {hasConnections && <Button type="button" variant="outline" className="justify-self-start" onClick={refresh}>Refresh domains</Button>}
    </div>
  );
}

function ChooseConnection({ open, domain, loading, select, dismiss, onOpenChangeComplete }: {
  open: boolean;
  domain?: Domain;
  loading: boolean;
  select: (id: string) => void;
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
}) {
  return (
    <Modal open={open} title="Choose a connection"
      description={domain ? `${domain.zone.name} · ${domain.accountLabel}` : ""}
      dismiss={dismiss} onOpenChangeComplete={onOpenChangeComplete}>
      {domain && (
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
      )}
      <Button type="button" variant="ghost" onClick={dismiss}>Cancel</Button>
    </Modal>
  );
}

function DomainList({
  connections, results, domains, allDomains, accounts, emails, sort, onSortChange, filters, onFiltersChange, loading, select,
}: {
  connections: Connection[];
  results: Record<string, ZoneResult>;
  domains: Domain[];
  allDomains: Domain[];
  accounts: { id: string; label: string }[];
  emails: string[];
  sort: DomainSort;
  onSortChange: (sort: DomainSort) => void;
  filters: DomainFilters;
  onFiltersChange: (filters: DomainFilters) => void;
  loading: boolean;
  select: (domain: Domain) => void;
}) {
  const hasFilter = Boolean(filters.accountId || filters.email);
  return (
    <>
      {connections.map(({ id, email }) => {
        const result = results[id];
        return result && "error" in result
          ? <ErrorMessage key={id} message={`${email} · ${result.error}`} />
          : null;
      })}
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(14rem,1.4fr)_repeat(3,minmax(0,1fr))_auto]">
        <DomainSearch domains={allDomains} disabled={loading} onSelect={select} />
        <SelectField label="Sort by" name="sort" value={sort} onChange={(event) => {
          const next = event.target.value;
          if (isDomainSort(next)) onSortChange(next);
        }}>
          <option value="name">Domain A–Z</option>
          <option value="account">Cloudflare account</option>
          <option value="email">Management email</option>
        </SelectField>
        <SelectField label="Cloudflare account" name="accountFilter" value={filters.accountId}
          onChange={(event) => onFiltersChange({ ...filters, accountId: event.target.value })}>
          <option value="">All accounts</option>
          {accounts.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </SelectField>
        <SelectField label="Management email" name="emailFilter" value={filters.email}
          onChange={(event) => onFiltersChange({ ...filters, email: event.target.value })}>
          <option value="">All emails</option>
          {emails.map((email) => <option key={email} value={email}>{email}</option>)}
        </SelectField>
        {hasFilter && (
          <Button type="button" variant="outline" onClick={() => onFiltersChange({ accountId: "", email: "" })}>
            Clear filters
          </Button>
        )}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted text-[13px] font-semibold">
            <tr>
              <th scope="col" className="px-4 py-3">Domain</th>
              <th scope="col" className="px-4 py-3">Cloudflare account</th>
              <th scope="col" className="px-4 py-3">Management email</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border [&:has(tr:nth-child(5))_tr:nth-child(even)]:bg-accent">
            {domains.map((domain) => (
              <tr key={domain.zone.id}>
                <th scope="row" className="px-2 py-1 font-normal">
                  <Button type="button" variant="link" disabled={loading} onClick={() => select(domain)}>{domain.zone.name}</Button>
                </th>
                <td className="px-4 py-3">{domain.accountLabel}</td>
                <td className="px-4 py-3 wrap-anywhere">
                  {domain.connections.map(({ id, email }) => <div key={id}>{email}</div>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <p role="status" className="p-4 text-sm text-muted-foreground">Loading domains…</p>}
        {!loading && !domains.length && (
          <p className="p-4 text-sm text-muted-foreground">
            {allDomains.length > 0
              ? "No domains match the current filters."
              : connections.length ? "No domains are available. Check your connections." : "Add a Cloudflare connection to see your domains."}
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
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {connections.map((connection) => {
        const result = results[connection.id];
        return (
          <li key={connection.id} className="grid gap-3 px-4 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="min-w-0">
              <p className="wrap-anywhere font-medium">{connection.email}</p>
              <p className="text-sm text-muted-foreground">{connection.accountToken ? "Account API Token" : "User API Token"}</p>
              {result && "error" in result
                ? <p role="alert" className="toolkit-notice-enter mt-1 rounded-lg border border-destructive/30 bg-destructive-muted px-3 py-2 text-sm text-destructive">{result.error}</p>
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

function ConnectionForm({ open, sessionId, connection, dismiss, onOpenChangeComplete }: {
  open: boolean;
  sessionId: string;
  connection?: Connection;
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
}) {
  return (
    <Modal open={open} title={connection ? "Replace API token" : "Add Cloudflare connection"}
      description="Use a scoped token with Zone Read to list domains. DNS Read or DNS Edit controls access to DNS records."
      dismiss={dismiss} onOpenChangeComplete={onOpenChangeComplete}>
      <ConnectionFormBody sessionId={sessionId} connection={connection} dismiss={dismiss} />
    </Modal>
  );
}

function ConnectionFormBody({ sessionId, connection, dismiss }: {
  sessionId: string;
  connection?: Connection;
  dismiss: () => void;
}) {
  const [tokenType, setTokenType] = useState<TokenType>(
    connection ? (connection.accountToken ? "account" : "user") : "account",
  );
  const { busy, error, run } = useAction();
  return (
    <form className="grid gap-4" onSubmit={(event) => {
      const data = formData(event);
      void run(async () => {
        const token = String(data.get("token")).trim();
        if (!token) throw new Error("Enter an API token.");
        const email = connection?.email ?? String(data.get("email")).trim();
        const resolvedType = detectTokenType(token) ?? tokenType;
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
        onChange={(event) => {
          const detected = detectTokenType(event.currentTarget.value);
          if (detected) setTokenType(detected);
        }} />
      {error && <ErrorMessage message={error} />}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button type="submit" disabled={busy}>{connection ? "Replace token" : "Save connection"}</Button>
      </div>
    </form>
  );
}
