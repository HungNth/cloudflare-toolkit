import { Button } from "@/components/ui/button";
import { isDomainSort, type DomainSort } from "@/lib/preferences";
import { type Connection } from "@/lib/vault";

import { ErrorMessage, Modal, SelectField } from "../controls";
import { type Domain, type DomainFilters, type ZoneResult } from "./domain-catalog";
import { DomainSearch } from "./domain-search";
import { DomainStatusBadges } from "./domain-status";

export function ChooseConnection({ open, domain, loading, select, dismiss, onOpenChangeComplete }: {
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

export function DomainList({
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
              <th scope="col" className="px-4 py-3">Status</th>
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
                <td className="px-4 py-3">
                  <DomainStatusBadges status={domain.zone.status} paused={domain.zone.paused} emptyLabel="—" />
                </td>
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
