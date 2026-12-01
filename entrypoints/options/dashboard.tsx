import { cn } from "cn";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { isCloudflareAccessDenied, listZones, type Zone } from "@/lib/cloudflare";
import { isDomainSort, readDomainSort, writeDomainSort, type DomainSort } from "@/lib/preferences";
import { type Theme } from "@/lib/theme";
import { lockVault, removeConnection, accessConnection, type Connection } from "@/lib/vault";

import { ConnectionForm, ConnectionList } from "./connections/connections";
import { Confirm, ErrorMessage, errorMessage, useAction, useDialogState } from "./controls";
import { dashboardHref, type DashboardRoute, type NavigateDashboard } from "./dashboard-navigation";
import { createDnsRecordCache, type DnsRecordCache } from "./dns-records/dns-record-cache";
import {
  accountFilterOptions,
  type Domain,
  type DomainFilters,
  emailFilterOptions,
  filterDomains,
  groupDomains,
  sortDomains,
  type ZoneResult,
} from "./domains/domain-catalog";
import { AddDomainForm } from "./domains/domain-onboarding";
import { useDomainMutations } from "./domains/domain-actions";
import { ChooseConnection, DomainList } from "./domains/domain-list";
import { DomainSearch } from "./domains/domain-search";
import { Records } from "./dns-records/records";
import { Settings } from "./settings/settings";

const dashboardPages = [["domains", "Domains"], ["connections", "Connections"], ["settings", "Settings"]] as const;
type DashboardPage = (typeof dashboardPages)[number][0];

function useZones(sessionId: string, connections: Connection[], recordCache: DnsRecordCache) {
  const [results, setResults] = useState<Record<string, ZoneResult>>({});
  const [attempt, setAttempt] = useState(0);
  const zoneRevision = useRef(new Map<string, number>());
  const removedDuringDiscovery = useRef(new Set<string>());

  useEffect(() => recordCache.onZoneRemoved((zoneId) => {
    removedDuringDiscovery.current.add(zoneId);
    setResults((prior) => Object.fromEntries(Object.entries(prior).map(([id, result]) =>
      [id, "zones" in result ? { zones: result.zones.filter((zone) => zone.id !== zoneId) } : result],
    )));
  }), [recordCache]);

  useEffect(() => {
    let current = true;
    const removed = new Set<string>();
    removedDuringDiscovery.current = removed;
    for (const { id } of connections) {
      const revision = zoneRevision.current.get(id);
      async function load() {
        let result: ZoneResult;
        try {
          const zones = await listZones(accessConnection(sessionId, id));
          result = { zones: zones.filter((zone) => !removed.has(zone.id)) };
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
      if (removedDuringDiscovery.current.has(zone.id)) return;
      zoneRevision.current.set(connectionId, (zoneRevision.current.get(connectionId) ?? 0) + 1);
      setResults((prior) => {
        let changed = false;
        const nextEntries = Object.entries(prior).map(([id, current]) => {
          if (!current || !("zones" in current)) return [id, current] as const;
          const exists = current.zones.some((item) => item.id === zone.id);
          if (id === connectionId) {
            changed = true;
            return [id, {
              zones: exists ? current.zones.map((item) => (item.id === zone.id ? zone : item)) : [...current.zones, zone],
            }] as const;
          }
          if (!exists) return [id, current] as const;
          zoneRevision.current.set(id, (zoneRevision.current.get(id) ?? 0) + 1);
          changed = true;
          return [id, {
            zones: current.zones.map((item) =>
              item.id === zone.id ? { ...item, status: zone.status, paused: zone.paused } : item),
          }] as const;
        });
        return changed ? Object.fromEntries(nextEntries) : prior;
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
  const mutations = useDomainMutations();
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
  const openedAt = navigationRevision.current;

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
              zoneMutation={mutations.stateFor(zone.id, connection.id)}
              runZoneMutation={(kind, write) => mutations.run(zone.id, connection, kind, write)}
              clearZoneMutation={() => mutations.clear(zone.id)}
              chooseConnection={() => {
                mutations.clear(zone.id);
                if (openDomain && openDomain.connections.length > 1) setChoose(zone.id);
                else navigatePage("connections");
              }}
              onZoneRemoved={() => {
                recordCache.removeZone(zone.id);
                if (navigationRevision.current === openedAt) navigatePage("domains");
              }}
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
