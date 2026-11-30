import { browser } from "wxt/browser";

import { type Zone } from "@/lib/cloudflare";
import { type Connection } from "@/lib/vault";

export interface Domain {
  zone: Zone;
  accountLabel: string;
  connections: Connection[];
}

export type DomainSort = "name" | "account" | "email";
export interface DomainFilters {
  accountId: string;
  email: string;
}
export type ZoneResult = { zones: Zone[] } | { error: string; accessDenied: boolean };

const domainSortKey = "toolkitDomainSort";

export function isDomainSort(value: unknown): value is DomainSort {
  return value === "name" || value === "account" || value === "email";
}

export async function readDomainSort(): Promise<DomainSort> {
  try {
    const stored = (await browser.storage.local.get(domainSortKey))[domainSortKey];
    return isDomainSort(stored) ? stored : "name";
  } catch {
    return "name";
  }
}

export async function writeDomainSort(sort: DomainSort): Promise<void> {
  try {
    await browser.storage.local.set({ [domainSortKey]: sort });
  } catch {
    // Ignore storage write errors so sorting in the open view continues working.
  }
}

function compareText(a: string, b: string) {
  return a.localeCompare(b, undefined, { sensitivity: "base" }) || a.localeCompare(b);
}

function buildAccountLabels(domains: { zone: Zone }[]) {
  const namesById = new Map<string, string>();
  for (const { zone } of domains) {
    if (!namesById.has(zone.account.id)) {
      namesById.set(zone.account.id, zone.account.name);
    }
  }
  const idsByName = new Map<string, string[]>();
  for (const [id, name] of namesById) {
    const list = idsByName.get(name);
    if (list) list.push(id);
    else idsByName.set(name, [id]);
  }
  const labels = new Map<string, string>();
  for (const [name, ids] of idsByName) {
    const [only, second] = ids;
    if (only && !second) {
      labels.set(only, name);
      continue;
    }
    const maxLen = Math.max(...ids.map((id) => id.length));
    let suffixLen = Math.min(4, maxLen);
    while (suffixLen < maxLen && new Set(ids.map((id) => id.slice(-suffixLen))).size < ids.length) {
      suffixLen++;
    }
    for (const id of ids) {
      const suffix = id.slice(-suffixLen);
      labels.set(id, suffix.length < id.length ? `${name} · …${suffix}` : `${name} · ${id}`);
    }
  }
  return labels;
}

export function groupDomains(connections: Connection[], results: Record<string, ZoneResult>): Domain[] {
  const grouped = new Map<string, { zone: Zone; connections: Connection[] }>();
  for (const connection of connections) {
    const result = results[connection.id];
    if (!result || !("zones" in result)) continue;
    for (const zone of result.zones) {
      const entry = grouped.get(zone.id);
      if (!entry) {
        grouped.set(zone.id, { zone, connections: [connection] });
      } else if (!entry.connections.includes(connection)) {
        entry.connections.push(connection);
      }
    }
  }
  const list = [...grouped.values()];
  const accountLabels = buildAccountLabels(list);
  return list.map(({ zone, connections: available }) => ({
    zone,
    accountLabel: accountLabels.get(zone.account.id) ?? zone.account.name,
    connections: available,
  }));
}

function firstManagementEmail(domain: Domain) {
  return domain.connections.reduce(
    (best, { email }) => (!best || compareText(email, best) < 0 ? email : best),
    "",
  );
}

function compareDomainsByName(a: Domain, b: Domain) {
  return (
    compareText(a.zone.name, b.zone.name) ||
    compareText(a.accountLabel, b.accountLabel) ||
    a.zone.id.localeCompare(b.zone.id)
  );
}

export function sortDomains(domains: Domain[], sort: DomainSort) {
  return [...domains].sort((a, b) => {
    if (sort === "account") {
      return (
        compareText(a.zone.account.name, b.zone.account.name) ||
        compareText(a.zone.name, b.zone.name) ||
        compareText(a.accountLabel, b.accountLabel) ||
        a.zone.id.localeCompare(b.zone.id)
      );
    }
    if (sort === "email") {
      return (
        compareText(firstManagementEmail(a), firstManagementEmail(b)) ||
        compareDomainsByName(a, b)
      );
    }
    return compareDomainsByName(a, b);
  });
}

export function filterDomains(domains: Domain[], filters: DomainFilters) {
  return domains.filter(({ zone, connections }) =>
    (!filters.accountId || zone.account.id === filters.accountId) &&
    (!filters.email || connections.some(({ email }) => email === filters.email)),
  );
}

export function accountFilterOptions(domains: Domain[]) {
  const seen = new Set<string>();
  const options: { id: string; label: string; name: string }[] = [];
  for (const { zone, accountLabel } of domains) {
    if (seen.has(zone.account.id)) continue;
    seen.add(zone.account.id);
    options.push({ id: zone.account.id, label: accountLabel, name: zone.account.name });
  }
  return options.sort((a, b) =>
    compareText(a.name, b.name) || compareText(a.label, b.label) || a.id.localeCompare(b.id),
  );
}

export function emailFilterOptions(domains: Domain[]) {
  const emails = new Set<string>();
  for (const { connections } of domains) {
    for (const { email } of connections) emails.add(email);
  }
  return [...emails].sort(compareText);
}

function searchRank(nameLower: string, normalizedQuery: string) {
  if (nameLower === normalizedQuery) return 0;
  if (nameLower.startsWith(normalizedQuery)) return 1;
  return 2;
}

export function searchDomains(domains: Domain[], query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [...domains].sort(compareDomainsByName);
  }
  return domains
    .filter(({ zone }) => zone.name.toLowerCase().includes(normalized))
    .sort((a, b) => {
      const rankDiff =
        searchRank(a.zone.name.toLowerCase(), normalized) -
        searchRank(b.zone.name.toLowerCase(), normalized);
      return rankDiff || compareDomainsByName(a, b);
    });
}
