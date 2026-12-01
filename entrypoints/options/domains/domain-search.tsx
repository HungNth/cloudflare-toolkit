import { Combobox } from "@base-ui/react/combobox";
import { useState } from "react";

import { controlClass } from "../controls";
import { type Domain, searchDomains } from "./domain-catalog";

export function DomainSearch({ domains, disabled, onSelect }: {
  domains: Domain[];
  disabled?: boolean;
  onSelect: (domain: Domain) => void;
}) {
  const [query, setQuery] = useState("");
  const matches = searchDomains(domains, query);

  return (
    <Combobox.Root<Domain>
      items={domains}
      filteredItems={matches}
      filter={null}
      autoHighlight
      openOnInputClick
      disabled={disabled}
      value={null}
      inputValue={query}
      isItemEqualToValue={(a, b) => a.zone.id === b.zone.id}
      itemToStringLabel={(domain) => domain.zone.name}
      itemToStringValue={(domain) => domain.zone.id}
      onInputValueChange={(nextValue, details) => {
        if (details.reason === "item-press") return;
        setQuery(nextValue);
      }}
      onValueChange={(domain) => {
        if (!domain) return;
        setQuery("");
        onSelect(domain);
      }}>
      <div className="grid gap-1.5">
        <Combobox.Label className="text-sm font-medium">Search domains</Combobox.Label>
        <Combobox.Input name="domainSearch" placeholder="Find a domain…" autoComplete="off" className={controlClass} />
      </div>
      <Combobox.Portal>
        <Combobox.Positioner align="start" sideOffset={4} className="z-40 data-closed:pointer-events-none">
          <Combobox.Popup className="toolkit-overlay max-h-80 w-(--anchor-width) min-w-[min(22rem,var(--available-width))] max-w-(--available-width) overflow-auto rounded-xl border border-border bg-card p-1 shadow-lg">
            <Combobox.Empty className="px-3 py-2 text-sm text-muted-foreground empty:p-0">
              {domains.length ? "No matching domains." : "No loaded domains."}
            </Combobox.Empty>
            <Combobox.List className="grid gap-0.5 data-empty:hidden">
              {(domain: Domain) => (
                <Combobox.Item key={domain.zone.id} value={domain}
                  className="toolkit-hover grid min-h-9 cursor-pointer gap-0.5 rounded-lg px-3 py-1.5 text-left text-sm data-highlighted:bg-accent data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-ring">
                  <span className="font-medium wrap-anywhere">{domain.zone.name}</span>
                  <span className="text-xs text-muted-foreground wrap-anywhere">
                    {domain.accountLabel} · {domain.connections.map(({ email }) => email).join(", ")}
                  </span>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
