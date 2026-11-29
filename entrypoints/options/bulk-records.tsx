import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { DnsBatchUnconfirmed, supportsProxy, type DnsBatchPatch, type DnsRecord, type Zone } from "@/lib/cloudflare";

import { AlertModal, ErrorMessage, Field, Modal, SelectField, useAction } from "./controls";

type ProxyChoice = "proxied" | "dns_only";
type ProxyDialogStatus = ProxyChoice | "mixed";

export function proxyEligible(record: DnsRecord) {
  return supportsProxy(record.type) && record.proxiable !== false;
}

export function recordCountLabel(count: number, noun = "record") {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

function initialProxyStatus(eligible: DnsRecord[]): ProxyDialogStatus {
  const first = eligible[0]?.proxied === true;
  return eligible.every((record) => (record.proxied === true) === first)
    ? (first ? "proxied" : "dns_only")
    : "mixed";
}

function buildProxyPatches(eligible: DnsRecord[], proxied: boolean): DnsBatchPatch[] {
  return eligible
    .filter((record) => (record.proxied === true) !== proxied)
    .map(({ id }) => (proxied ? { id, proxied: true, ttl: 1 } : { id, proxied: false }));
}

export function BulkActionBar({ selectedCount, eligibleCount, disabled, onEdit, onDelete }: {
  selectedCount: number;
  eligibleCount: number;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div role="region" aria-label="Bulk DNS actions"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted px-4 py-3">
      <p className="text-sm font-medium">{recordCountLabel(selectedCount)} selected</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={disabled || eligibleCount === 0} onClick={onEdit}>
          Edit {recordCountLabel(eligibleCount)}
        </Button>
        <Button type="button" variant="destructive" disabled={disabled} onClick={onDelete}>
          Delete {recordCountLabel(selectedCount)}
        </Button>
      </div>
    </div>
  );
}

function useBatchAction(onUnconfirmed: () => void) {
  const [unconfirmed, setUnconfirmed] = useState(false);
  const { busy, error, run } = useAction();

  function submit(action: () => Promise<void>) {
    void run(async () => {
      try {
        await action();
      } catch (caught) {
        if (caught instanceof DnsBatchUnconfirmed) {
          setUnconfirmed(true);
          onUnconfirmed();
        }
        throw caught;
      }
    });
  }

  return { busy, error, unconfirmed, submit };
}

export function BulkProxyDialog({ zone, accountLabel, email, selectedCount, eligible, dismiss, onApply, onComplete, onUnconfirmed, onReload }: {
  zone: Zone;
  accountLabel: string;
  email: string;
  selectedCount: number;
  eligible: DnsRecord[];
  dismiss: () => void;
  onApply: (patches: DnsBatchPatch[]) => Promise<DnsRecord[]>;
  onComplete: (updated: DnsRecord[]) => void;
  onUnconfirmed: () => void;
  onReload: () => void;
}) {
  const initial = initialProxyStatus(eligible);
  const [status, setStatus] = useState<ProxyDialogStatus>(initial);
  const { busy, error, unconfirmed, submit } = useBatchAction(onUnconfirmed);
  const ineligibleCount = selectedCount - eligible.length;

  return (
    <Modal title="Edit Proxy status" description={`${zone.name} · ${accountLabel} · ${email}`}
      dismiss={dismiss} busy={busy} disablePointerDismissal>
      <form className="grid gap-4" onSubmit={(event) => {
        event.preventDefault();
        if (status === "mixed" || busy || unconfirmed) return;
        const patches = buildProxyPatches(eligible, status === "proxied");
        if (patches.length === 0) {
          onComplete([]);
          return;
        }
        submit(async () => onComplete(await onApply(patches)));
      }}>
        <p className="text-sm text-muted-foreground">
          Applies to {recordCountLabel(eligible.length)} eligible for proxying.
          {ineligibleCount > 0 && ` ${recordCountLabel(ineligibleCount)} selected ${ineligibleCount === 1 ? "record cannot" : "records cannot"} be proxied and will stay unchanged.`}
        </p>
        <SelectField label="Proxy status" name="proxyStatus" value={status} disabled={busy || unconfirmed}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "proxied" || next === "dns_only") setStatus(next);
          }}>
          {initial === "mixed" && <option value="mixed" disabled>Mixed</option>}
          <option value="proxied">Proxied</option>
          <option value="dns_only">DNS only</option>
        </SelectField>
        {status === "proxied" && (
          <p className="text-sm text-muted-foreground">Records switched to Proxied will use Auto TTL.</p>
        )}
        {error && <ErrorMessage message={`${email} · ${error}`} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
          {unconfirmed
            ? <Button type="button" onClick={onReload}>Reload DNS records</Button>
            : <Button type="submit" disabled={busy || status === "mixed"}>{busy ? "Saving…" : "Save changes"}</Button>}
        </div>
      </form>
    </Modal>
  );
}

export function BulkDeleteDialog({ zone, accountLabel, email, selectedCount, dismiss, onConfirm, onComplete, onUnconfirmed, onReload }: {
  zone: Zone;
  accountLabel: string;
  email: string;
  selectedCount: number;
  dismiss: () => void;
  onConfirm: () => Promise<string[]>;
  onComplete: (deletedIds: string[]) => void;
  onUnconfirmed: () => void;
  onReload: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const { busy, error, unconfirmed, submit } = useBatchAction(onUnconfirmed);
  const cancel = useRef<HTMLButtonElement>(null);

  return (
    <AlertModal title={`Delete ${recordCountLabel(selectedCount)}?`}
      description={`Delete ${recordCountLabel(selectedCount, "DNS record")} in ${zone.name} (${accountLabel}) using ${email}? This cannot be undone.`}
      dismiss={dismiss} busy={busy} initialFocus={cancel}>
      <form className="grid gap-4" onSubmit={(event) => {
        event.preventDefault();
        if (confirmation !== "DELETE" || busy || unconfirmed) return;
        submit(async () => onComplete(await onConfirm()));
      }}>
        <Field label="Type DELETE to confirm" name="confirmation" value={confirmation} autoComplete="off"
          disabled={busy || unconfirmed} onChange={(event) => setConfirmation(event.currentTarget.value)} />
        {error && <ErrorMessage message={`${email} · ${error}`} />}
        <div className="flex flex-wrap justify-end gap-2">
          <AlertDialog.Close render={<Button ref={cancel} type="button" variant="outline" disabled={busy} />}>
            Cancel
          </AlertDialog.Close>
          {unconfirmed
            ? <Button type="button" onClick={onReload}>Reload DNS records</Button>
            : (
              <Button type="submit" variant="destructive" disabled={busy || confirmation !== "DELETE"}>
                {busy ? "Deleting…" : `Delete ${recordCountLabel(selectedCount)}`}
              </Button>
            )}
        </div>
      </form>
    </AlertModal>
  );
}
