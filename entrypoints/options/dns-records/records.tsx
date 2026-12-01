import { Popover } from "@base-ui/react/popover";
import { type ComponentProps, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  deleteRecord,
  deleteRecordsBatch,
  deleteZone,
  editableTypes,
  getZone,
  importRecords,
  isCloudflareTokenRejected,
  isCloudflareWriteUnconfirmed,
  isCloudflareZoneUnavailable,
  listRecords,
  patchRecordsBatch,
  saveRecord,
  setZonePaused,
  supportsProxy,
  type DnsRecord,
  type EditableType,
  type RecordFields,
  type Zone,
} from "@/lib/cloudflare";
import { accessConnection, type Connection } from "@/lib/vault";

import { BulkActionBar, BulkDeleteDialog, BulkProxyDialog, proxyEligible, recordCountLabel } from "./bulk-records";
import { Confirm, ErrorMessage, errorMessage, Field, formData, Modal, SelectField, useAction, useDialogState } from "../controls";
import { readRecordSearch, writeRecordSearch } from "../dashboard-navigation";
import { type DnsRecordCache, type ReadToken } from "./dns-record-cache";
import { DomainSetup } from "../domains/domain-onboarding";
import { RemoveDomainDialog } from "../domains/remove-domain";
import { DomainActions, type DomainMutation, type DomainMutationState } from "../domains/domain-actions";
import { ProxyStatus, ProxySwitch } from "./proxy-status";
import { ImportRecordsForm, ZoneFileActions } from "./zone-files";

type EditableRecord = DnsRecord & { type: EditableType };
type RecordDialog =
  | { action: "add" | "import" | "remove-domain" }
  | { action: "edit" | "delete"; record: EditableRecord }
  | { action: "bulk-edit" | "bulk-delete" };

function editable(record: DnsRecord): record is EditableRecord {
  return editableTypes.some((type) => type === record.type);
}

function recordContent(record: DnsRecord) {
  return record.content ?? (record.data ? JSON.stringify(record.data) : undefined);
}

function matchesRecordSearch(record: DnsRecord, term: string) {
  return [record.type, record.name, recordContent(record)].some((value) => value?.toLowerCase().includes(term));
}

function RecordCell({ field, text, id }: { field: "name" | "content"; text: string; id: string }) {
  const cell = useRef<HTMLTableCellElement>(null);
  const preview = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    function measure() {
      const node = preview.current;
      if (node) setClipped(node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(cell.current!);
    return () => observer.disconnect();
  }, [text]);

  const line = <span id={id} ref={preview} className="line-clamp-1 break-all whitespace-pre-wrap">{text}</span>;
  return (
    <td ref={cell} className="px-4 py-1 font-mono">
      {clipped ? (
        <Popover.Root>
          <Popover.Trigger aria-label={`Inspect full ${field}`} aria-describedby={id}
            className="toolkit-hover block min-h-9 w-full cursor-pointer text-left hover:text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            {line}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner align="start" sideOffset={4} className="z-40 data-closed:pointer-events-none">
              <Popover.Popup aria-label={`Full record ${field}`}
                className="toolkit-overlay grid max-h-(--available-height) max-w-[min(32rem,var(--available-width))] gap-2 overflow-auto rounded-xl border border-border bg-card p-3 shadow-lg">
                <FullRecordValue key={text} text={text} />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      ) : line}
    </td>
  );
}

function FullRecordValue({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const { error, run } = useAction();
  return (
    <>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" onClick={() => void run(async () => {
          setCopied(false);
          await navigator.clipboard.writeText(text);
          setCopied(true);
        })}>Copy</Button>
        <span role="status" className="text-sm text-muted-foreground">{copied && <span className="toolkit-notice-enter">Copied</span>}</span>
      </div>
      {error && <ErrorMessage message={error} />}
      <pre className="font-mono text-sm whitespace-pre-wrap wrap-anywhere">{text}</pre>
    </>
  );
}

export function Records({ zone, accountLabel, connection, sessionId, recordCache, search, back, discoveryError,
  zoneMutation, runZoneMutation, clearZoneMutation, chooseConnection, onZoneUpdated, onZoneRemoved, onAccessLost }: {
  zone: Zone;
  accountLabel: string;
  connection: Connection;
  sessionId: string;
  recordCache: DnsRecordCache;
  search: ReactNode;
  back: () => void;
  discoveryError?: string;
  zoneMutation?: DomainMutationState;
  runZoneMutation: (kind: DomainMutation, write: () => Promise<void>) => Promise<void>;
  clearZoneMutation: () => void;
  chooseConnection: () => void;
  onZoneUpdated: (zone: Zone) => void;
  onZoneRemoved: () => void;
  onAccessLost: (failure: { message: string; tokenRevoked: boolean }) => void;
}) {
  const [initialCached] = useState(() => recordCache.get(zone.id, connection.id));
  const access = useMemo(() => accessConnection(sessionId, connection.id), [sessionId, connection.id]);
  const [records, setRecords] = useState<DnsRecord[] | undefined>(() => initialCached);
  const [readError, setReadError] = useState("");
  const [loading, setLoading] = useState(() => !initialCached);
  const [refreshing, setRefreshing] = useState(false);
  const zoneMutationBusy = zoneMutation?.status === "pending";
  const [refreshError, setRefreshError] = useState("");
  const [suppressedDiscoveryError, setSuppressedDiscoveryError] = useState<string>();
  const [reloadRequired, setReloadRequired] = useState<"batch" | "import">();
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState(readRecordSearch);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [dialog, setDialog] = useState<RecordDialog>();
  const title = useRef<HTMLHeadingElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const editFocusTarget = useRef<HTMLInputElement | null>(null);
  const mounted = useRef(true);
  const latestReadId = useRef(0);
  const localMutationVersion = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    setSuppressedDiscoveryError(undefined);
  }, [discoveryError]);

  useEffect(() => { title.current?.focus(); }, []);

  useEffect(() => {
    if (attempt === 0 && initialCached) return;
    let current = true;
    const readId = ++latestReadId.current;
    const startMutationVersion = localMutationVersion.current;
    const readToken = recordCache.beginRead(zone.id, connection.id);
    setLoading(true);
    void listRecords(zone.id, accessConnection(sessionId, connection.id)).then(
      (result) => {
        if (!current) return;
        commitReadResult(readId, startMutationVersion, readToken, result);
        setLoading(false);
      },
      (error) => {
        if (!current) return;
        if (readId === latestReadId.current) {
          setReadError(errorMessage(error));
        }
        setLoading(false);
      },
    );
    return () => { current = false; };
  }, [sessionId, connection.id, zone.id, attempt, recordCache, initialCached]);

  const term = query.trim().toLowerCase();
  const matchingRecords = (term ? records?.filter((record) => matchesRecordSearch(record, term)) : records) ?? [];
  const selectedRecords = matchingRecords.filter(({ id }) => selectedIds.has(id));
  if (records && selectedRecords.length < selectedIds.size) {
    setSelectedIds(new Set(selectedRecords.map(({ id }) => id)));
  }
  const eligibleRecords = selectedRecords.filter(proxyEligible);
  const allSelected = matchingRecords.length > 0 && selectedRecords.length === matchingRecords.length;
  const partiallySelected = selectedRecords.length > 0 && !allSelected;
  const bulkEditDialog = useDialogState(dialog?.action === "bulk-edit" ? { selectedCount: selectedRecords.length, eligible: eligibleRecords } : undefined);
  const bulkDeleteDialog = useDialogState(dialog?.action === "bulk-delete" ? { selectedCount: selectedRecords.length, ids: selectedRecords.map(({ id }) => id) } : undefined);
  const deleteDialog = useDialogState(dialog?.action === "delete" ? dialog.record : undefined);
  const recordDialog = useDialogState(dialog && (dialog.action === "add" || dialog.action === "edit") ? dialog : undefined);

  useLayoutEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = partiallySelected;
  }, [partiallySelected]);

  function updateQuery(query: string) {
    writeRecordSearch(query);
    setQuery(query);
  }

  function reloadRecords() {
    setDialog(undefined);
    setNotice("");
    setReadError("");
    setRefreshError("");
    setAttempt((value) => value + 1);
  }

  function commitReadResult(readId: number, startMutationVersion: number, readToken: ReadToken, result: DnsRecord[]) {
    recordCache.commitRead(readToken, result);
    if (readId === latestReadId.current && localMutationVersion.current === startMutationVersion) {
      setRecords(result);
      setReloadRequired(undefined);
      setReadError("");
    }
  }

  async function refreshDomain() {
    if (refreshing || zoneMutationBusy || (loading && !records)) return;
    const readId = ++latestReadId.current;
    const startMutationVersion = localMutationVersion.current;
    const readToken = recordCache.beginRead(zone.id, connection.id);
    const priorDiscoveryError = discoveryError;
    setRefreshing(true);
    setRefreshError("");
    setNotice("");
    const access = accessConnection(sessionId, connection.id);
    try {
      const updatedZone = await getZone(zone.id, access);
      if (zoneMutation?.status === "unconfirmed" && zoneMutation.kind !== "removal" && typeof updatedZone.paused !== "boolean") {
        throw new Error("Cloudflare did not return the domain's paused state.");
      }
      const freshRecords = await listRecords(zone.id, access);
      if (!mounted.current) return;
      onZoneUpdated(updatedZone);
      if (zoneMutation) clearZoneMutation();
      commitReadResult(readId, startMutationVersion, readToken, freshRecords);
      setSuppressedDiscoveryError(priorDiscoveryError);
      setLoading(false);
    } catch (error) {
      if (!mounted.current) return;
      if (isCloudflareZoneUnavailable(error) && zoneMutation?.status === "unconfirmed") {
        if (isCloudflareTokenRejected(error)) recordCache.discardConnection(connection.id);
        else recordCache.discardEntry(zone.id, connection.id);
        setRecords(undefined);
        setReadError(errorMessage(error));
      } else if (isCloudflareZoneUnavailable(error)) {
        onAccessLost({ message: errorMessage(error), tokenRevoked: isCloudflareTokenRejected(error) });
        return;
      }
      if (readId === latestReadId.current) {
        setRefreshError(errorMessage(error));
      }
    } finally {
      if (mounted.current) setRefreshing(false);
    }
  }

  function applyConfirmedUpdate(update: (prior: DnsRecord[]) => DnsRecord[]) {
    localMutationVersion.current++;
    recordCache.applyConfirmedWrite(zone.id, connection.id, update);
    setRecords((prior) => (prior ? update(prior) : prior));
  }

  function markUnconfirmed(kind: "batch" | "import") {
    recordCache.discardEntry(zone.id, connection.id);
    setReloadRequired(kind);
  }

  function toggleAll(checked: boolean) {
    setNotice("");
    setSelectedIds(checked ? new Set(matchingRecords.map(({ id }) => id)) : new Set());
  }

  function toggleRecord(recordId: string, checked: boolean) {
    setNotice("");
    setSelectedIds((prior) => {
      const next = new Set(prior);
      if (checked) next.add(recordId);
      else next.delete(recordId);
      return next;
    });
  }

  async function save(fields: RecordFields, existing?: EditableRecord) {
    const changes = existing
      ? Object.fromEntries(Object.entries(fields).filter(([key, value]) => key !== "type" && value !== existing[key as keyof RecordFields]))
      : fields;
    if (existing && Object.keys(changes).length === 0) {
      setDialog(undefined);
      return;
    }
    const recordId = existing?.id;
    let record: DnsRecord;
    try {
      record = await saveRecord(zone.id, accessConnection(sessionId, connection.id), changes, recordId);
    } catch (error) {
      if (isCloudflareWriteUnconfirmed(error)) recordCache.discardEntry(zone.id, connection.id);
      throw error;
    }
    if (recordId && term && !matchesRecordSearch(record, term)) editFocusTarget.current = searchRef.current;
    applyConfirmedUpdate((prior) => recordId
      ? prior.map((item) => item.id === recordId ? record : item)
      : [...prior, record]);
    setDialog(undefined);
  }

  async function remove(recordId: string) {
    try {
      await deleteRecord(zone.id, accessConnection(sessionId, connection.id), recordId);
    } catch (error) {
      if (isCloudflareWriteUnconfirmed(error)) recordCache.discardEntry(zone.id, connection.id);
      throw new Error(`${connection.email} · ${errorMessage(error)}`);
    }
    applyConfirmedUpdate((prior) => prior.filter(({ id }) => id !== recordId));
    setDialog(undefined);
  }

  async function uploadZoneFile(file: File, proxied: boolean) {
    const { result, errors, messages } = await importRecords(zone.id, accessConnection(sessionId, connection.id), file, proxied);
    localMutationVersion.current++;
    recordCache.invalidateZone(zone.id, true);
    const counts: string[] = [];
    if (typeof result?.total_records_parsed === "number") counts.push(`Parsed ${recordCountLabel(result.total_records_parsed, "DNS record")}`);
    if (typeof result?.recs_added === "number") counts.push(`${counts.length ? "added" : "Added"} ${recordCountLabel(result.recs_added, "DNS record")}`);
    const summary = counts.length ? `${counts.join(", ")}.` : errors.length ? "DNS import finished." : "DNS records imported.";
    setRecords(undefined);
    reloadRecords();
    setNotice([
      summary,
      errors.length ? `Cloudflare reported errors. ${errors.join(" ")}` : "",
      messages.length ? `Cloudflare reported notices. ${messages.join(" ")}` : "",
    ].filter(Boolean).join("\n"));
  }

  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Button type="button" variant="link" className="px-0" onClick={back}>Back to domains</Button>
        <div className="w-full sm:w-80">{search}</div>
      </div>
      <ZoneFileActions zone={zone} access={access} email={connection.email}
        importDisabled={loading || Boolean(reloadRequired)}
        onImport={() => { setNotice(""); setDialog({ action: "import" }); }}
        heading={<div className="grid min-w-0 gap-2">
          <h1 ref={title} tabIndex={-1} className="text-3xl font-semibold tracking-tight">DNS Records</h1>
          <p className="wrap-anywhere text-lg font-semibold">{zone.name}</p>
          <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <div><dt className="text-muted-foreground">Cloudflare account</dt><dd className="wrap-anywhere">{accountLabel}</dd></div>
            <div><dt className="text-muted-foreground">Management email</dt><dd className="wrap-anywhere">{connection.email}</dd></div>
          </dl>
        </div>}>
        <Button type="button" disabled={!records} onClick={() => setDialog({ action: "add" })}>Add record</Button>
      </ZoneFileActions>
      <DomainSetup zone={zone} refresh={() => void refreshDomain()} refreshing={refreshing}
        actions={<DomainActions zone={zone} disabled={zoneMutationBusy || zoneMutation?.status === "unconfirmed" || refreshing}
          onRemove={() => setDialog({ action: "remove-domain" })}
          setPaused={(paused) => runZoneMutation(paused ? "pause" : "resume", async () => {
            await setZonePaused(zone.id, paused, accessConnection(sessionId, connection.id));
            onZoneUpdated({ ...zone, paused });
          })} />}
        refreshDisabled={zoneMutationBusy || (loading && !records)}
        refreshError={refreshError || (discoveryError !== suppressedDiscoveryError ? discoveryError : undefined)}>
        {zoneMutation && "message" in zoneMutation && <ErrorMessage message={zoneMutation.message} />}
        {zoneMutation?.status === "denied" && (
          <Button type="button" variant="outline" className="justify-self-start" onClick={chooseConnection}>Choose a different connection</Button>
        )}
      </DomainSetup>
      {(readError || reloadRequired) && (
        <div className="grid gap-2">
          <ErrorMessage message={readError
            ? `${connection.email} · ${readError}`
            : `Cloudflare did not confirm the ${reloadRequired === "import" ? "import" : "bulk DNS change"}. Reload DNS records before retrying.`} />
          <Button type="button" variant="outline" className="justify-self-start" disabled={loading}
            onClick={reloadRecords}>{reloadRequired || !readError ? "Reload DNS records" : "Retry"}</Button>
        </div>
      )}
      {notice && <p key={notice} role="status" className="toolkit-notice-enter rounded-xl border border-border bg-muted px-4 py-3 text-sm whitespace-pre-line wrap-anywhere">{notice}</p>}
      {!readError && !records && <p role="status" className="text-sm text-muted-foreground">Loading DNS records…</p>}
      {records && selectedRecords.length > 0 && (
        <BulkActionBar selectedCount={selectedRecords.length} eligibleCount={eligibleRecords.length}
          disabled={Boolean(reloadRequired) || loading}
          onEdit={() => { setNotice(""); setDialog({ action: "bulk-edit" }); }}
          onDelete={() => { setNotice(""); setDialog({ action: "bulk-delete" }); }} />
      )}
      {records && (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1 sm:max-w-80">
            <Field ref={searchRef} label="Search DNS records" name="recordSearch" autoComplete="off"
              value={query} onChange={(event) => updateQuery(event.currentTarget.value)} />
          </div>
          {query && <Button type="button" variant="outline" onClick={() => {
            updateQuery("");
            searchRef.current?.focus();
          }}>Clear search</Button>}
        </div>
      )}
      {records && (
        <div role="region" aria-label="DNS Records table" tabIndex={0}
          className="overflow-x-auto rounded-xl border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <table aria-label={`DNS records for ${zone.name}`} className="w-full min-w-[70rem] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-15" />
              <col className="w-28" />
              <col className="w-[26%]" />
              <col className="w-[18%]" />
              <col className="w-[8%]" />
              <col className="w-[8%]" />
              <col className="w-[12%]" />
              <col />
            </colgroup>
            <thead className="border-b border-border bg-muted text-[13px] font-semibold">
              <tr>
                <th scope="col" className="px-2 py-1">
                  <label className="flex min-h-9 min-w-9 cursor-pointer items-center justify-center">
                    <input ref={selectAllRef} type="checkbox" aria-label={term ? "Select all matching DNS records" : "Select all DNS records"}
                      checked={allSelected} disabled={!matchingRecords.length || loading}
                      className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      onChange={(event) => toggleAll(event.currentTarget.checked)} />
                  </label>
                </th>
                {["Type", "Name", "Content", "TTL", "Priority", "Proxy status", "Actions"].map((heading) => (
                  <th key={heading} scope="col" className="px-4 py-3 whitespace-nowrap">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border [&:has(tr:nth-child(5))_tr:nth-child(even)]:bg-accent">
              {matchingRecords.map((record) => (
                <tr key={record.id}>
                  <td className="px-2 py-1">
                    <label className="flex min-h-9 min-w-9 cursor-pointer items-center justify-center">
                      <input type="checkbox" aria-label={`Select ${record.type} ${record.name}`}
                        aria-describedby={`record-content-${record.id}`}
                        checked={selectedIds.has(record.id)} disabled={loading}
                        className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onChange={(event) => toggleRecord(record.id, event.currentTarget.checked)} />
                    </label>
                  </td>
                  <th scope="row" className="px-4 py-1 font-medium whitespace-nowrap">{record.type}</th>
                  <RecordCell field="name" id={`record-name-${record.id}`} text={record.name} />
                  <RecordCell field="content" id={`record-content-${record.id}`}
                    text={recordContent(record) ?? "–"} />
                  <td className="px-4 py-2 whitespace-nowrap">{record.ttl === 1 ? "Auto" : `${record.ttl} s`}</td>
                  <td className="px-4 py-2">{record.priority ?? "–"}</td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {supportsProxy(record.type) && record.proxied != null
                      ? <ProxyStatus proxied={record.proxied} />
                      : "–"}
                  </td>
                  <td className="px-2 py-1">
                    {editable(record) && (
                      <div className="flex gap-1">
                        <Button type="button" variant="link" aria-label={`Edit ${record.type} ${record.name}`} aria-describedby={`record-content-${record.id}`}
                          onClick={() => setDialog({ action: "edit", record })}>Edit</Button>
                        <Button type="button" variant="ghost" aria-label={`Delete ${record.type} ${record.name}`} aria-describedby={`record-content-${record.id}`}
                          onClick={() => setDialog({ action: "delete", record })}>Delete</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!records.length && <p className="p-4 text-sm text-muted-foreground">No DNS records in this domain.</p>}
        </div>
      )}
      {records && (
        <p role="status" className="text-sm text-muted-foreground empty:sr-only">
          {records.length > 0 && !matchingRecords.length && "No matching DNS records"}
        </p>
      )}
      <BulkProxyDialog open={bulkEditDialog.open} zone={zone} accountLabel={accountLabel} email={connection.email}
        selectedCount={bulkEditDialog.value?.selectedCount ?? 0}
        eligible={bulkEditDialog.value?.eligible ?? []}
        dismiss={() => setDialog(undefined)} onOpenChangeComplete={bulkEditDialog.onOpenChangeComplete}
        onApply={(patches) => patchRecordsBatch(zone.id, accessConnection(sessionId, connection.id), patches)}
        onComplete={(updated) => {
          if (updated.length > 0) {
            const byId = new Map(updated.map((record) => [record.id, record]));
            applyConfirmedUpdate((prior) => prior.map((record) => byId.get(record.id) ?? record));
          }
          setSelectedIds(new Set());
          setNotice(`Updated ${recordCountLabel(updated.length, "DNS record")}.`);
          setDialog(undefined);
        }}
        onUnconfirmed={() => markUnconfirmed("batch")}
        onReload={reloadRecords} />
      <BulkDeleteDialog open={bulkDeleteDialog.open} zone={zone} accountLabel={accountLabel} email={connection.email}
        selectedCount={bulkDeleteDialog.value?.selectedCount ?? 0}
        dismiss={() => setDialog(undefined)} onOpenChangeComplete={bulkDeleteDialog.onOpenChangeComplete}
        onConfirm={() => deleteRecordsBatch(
          zone.id,
          accessConnection(sessionId, connection.id),
          bulkDeleteDialog.value?.ids ?? [],
        )}
        onComplete={(deletedIds) => {
          if (deletedIds.length > 0) {
            const deleted = new Set(deletedIds);
            applyConfirmedUpdate((prior) => prior.filter(({ id }) => !deleted.has(id)));
          }
          setSelectedIds(new Set());
          setNotice(`Deleted ${recordCountLabel(deletedIds.length, "DNS record")}.`);
          setDialog(undefined);
        }}
        onUnconfirmed={() => markUnconfirmed("batch")}
        onReload={reloadRecords} />
      <Confirm open={deleteDialog.open} title="Delete DNS record?"
        description={deleteDialog.value
          ? `Delete ${deleteDialog.value.type} ${deleteDialog.value.name} in ${zone.name} (${accountLabel}) using ${connection.email}? Current value is ${deleteDialog.value.content ?? "–"}.`
          : ""}
        actionLabel="Delete record" dismiss={() => setDialog(undefined)}
        onOpenChangeComplete={deleteDialog.onOpenChangeComplete}
        confirm={() => deleteDialog.value ? remove(deleteDialog.value.id) : Promise.resolve()} />
      <RecordForm open={recordDialog.open} zone={zone} accountLabel={accountLabel} email={connection.email}
        record={recordDialog.value?.action === "edit" ? recordDialog.value.record : undefined}
        finalFocus={recordDialog.value?.action === "edit" ? () => {
          const target = editFocusTarget.current;
          editFocusTarget.current = null;
          return target ?? true;
        } : undefined}
        dismiss={() => setDialog(undefined)} onOpenChangeComplete={recordDialog.onOpenChangeComplete} save={save} />
      <RemoveDomainDialog open={dialog?.action === "remove-domain"} zone={zone} access={access} accountLabel={accountLabel}
        dismiss={() => setDialog(undefined)} remove={async () => {
          await runZoneMutation("removal", async () => {
            await deleteZone(zone.id, access);
            onZoneRemoved();
          });
          setDialog(undefined);
        }} />
      <ImportRecordsForm open={dialog?.action === "import"} zone={zone} accountLabel={accountLabel} email={connection.email}
        dismiss={() => setDialog(undefined)} upload={uploadZoneFile} onUnconfirmed={() => markUnconfirmed("import")}
        reloadRequired={reloadRequired === "import"} reload={reloadRecords} />
    </section>
  );
}

function formatTxt(value: string) {
  // Preserve existing quoted character strings and escape plain text for the DNS API.
  return /^(?:"(?:[^"\\]|\\.)*"(?:\s+|$))+$/.test(value)
    ? value
    : `"${value.replace(/["\\]/g, "\\$&")}"`;
}

const valueLabel: Record<EditableType, string> = {
  A: "IPv4 address",
  AAAA: "IPv6 address",
  CNAME: "Target hostname",
  MX: "Mail server",
  TXT: "Text",
};

function RecordForm({ open, zone, accountLabel, email, record, dismiss, onOpenChangeComplete, save, finalFocus }: {
  open: boolean;
  zone: Zone;
  accountLabel: string;
  email: string;
  record?: EditableRecord;
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  save: (fields: RecordFields, record?: EditableRecord) => Promise<void>;
  finalFocus?: ComponentProps<typeof Modal>["finalFocus"];
}) {
  return (
    <Modal open={open} title={record ? "Edit DNS record" : "Add DNS record"} description={`${zone.name} · ${accountLabel} · ${email}`}
      dismiss={dismiss} onOpenChangeComplete={onOpenChangeComplete} disablePointerDismissal finalFocus={finalFocus}>
      <RecordFormBody zone={zone} email={email} record={record} dismiss={dismiss} save={save} />
    </Modal>
  );
}

function RecordFormBody({ zone, email, record, dismiss, save }: {
  zone: Zone;
  email: string;
  record?: EditableRecord;
  dismiss: () => void;
  save: (fields: RecordFields, record?: EditableRecord) => Promise<void>;
}) {
  const [type, setType] = useState<EditableType>(record?.type ?? "A");
  const [proxied, setProxied] = useState(record?.proxied ?? false);
  const { busy, error, run } = useAction();
  const canProxy = supportsProxy(type) && record?.proxiable !== false;

  return (
    <form className="grid gap-4" onSubmit={(event) => {
      const data = formData(event);
      void run(async () => {
        const name = String(data.get("name")).trim();
        const content = String(data.get("content"));
        const fields: RecordFields = {
          type,
          name: name === "@" ? zone.name : name,
          content: type === "TXT" && content ? formatTxt(content) : content.trim(),
          ttl: canProxy && proxied ? 1 : Number(data.get("ttl")),
        };
        if (!fields.name || !fields.content) throw new Error("Enter a name and value.");
        if (fields.ttl !== 1 && (fields.ttl < 30 || fields.ttl > 86400)) {
          throw new Error("Enter 1 for Auto TTL or a value from 30 to 86400 seconds. The minimum depends on the zone plan.");
        }
        if (type === "MX") fields.priority = Number(data.get("priority"));
        if (canProxy) fields.proxied = proxied;
        await save(fields, record);
      });
    }}>
      {record ? <p className="text-sm font-medium">Type · {type}</p> : (
        <SelectField label="Type" value={type} onChange={(event) => {
          const chosen = editableTypes.find((value) => value === event.target.value);
          if (chosen) setType(chosen);
        }}>
          {editableTypes.map((value) => <option key={value}>{value}</option>)}
        </SelectField>
      )}
      <Field label="Name" name="name" required maxLength={255} placeholder={zone.name} defaultValue={record?.name} />
      <p className="text-sm text-muted-foreground">Enter the full hostname or @ for the domain itself.</p>
      <Field key={type} label={valueLabel[type]} name="content" required defaultValue={record?.content} />
      {type === "MX" && <Field label="Priority" name="priority" type="number" required min={0} max={65535} defaultValue={record?.priority} />}
      {canProxy && <ProxySwitch checked={proxied} onCheckedChange={setProxied} disabled={busy} />}
      {canProxy && proxied
        ? <p className="text-sm text-muted-foreground">TTL is Auto while this record is proxied.</p>
        : <Field label="TTL (seconds, 1 for Auto)" name="ttl" type="number" required min={1} max={86400} defaultValue={record?.ttl ?? 1} />}
      {error && <ErrorMessage message={`${email} · ${error}`} />}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save record"}</Button>
      </div>
    </form>
  );
}
