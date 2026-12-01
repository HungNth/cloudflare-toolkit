import { AlertDialog } from "@base-ui/react/alert-dialog";
import { type RefObject, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { DnsBatchUnconfirmed, supportsProxy, type DnsBatchPatch, type DnsRecord, type Zone } from "@/lib/cloudflare";

import { AlertModal, ErrorMessage, Field, Modal, useAction } from "../controls";
import { ProxyStatus, ProxySwitch } from "./proxy-status";

export function proxyEligible(record: DnsRecord) {
  return supportsProxy(record.type) && record.proxiable !== false;
}

export function recordCountLabel(count: number, noun = "record") {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

function initialProxyStatus(eligible: DnsRecord[]) {
  const first = eligible[0]?.proxied === true;
  return eligible.every((record) => (record.proxied === true) === first) ? first : undefined;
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
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted px-4 py-3">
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

export function BulkProxyDialog({ open, zone, accountLabel, email, selectedCount, eligible, dismiss, onOpenChangeComplete, onApply, onComplete, onUnconfirmed, onReload }: {
  open: boolean;
  zone: Zone;
  accountLabel: string;
  email: string;
  selectedCount: number;
  eligible: DnsRecord[];
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  onApply: (patches: DnsBatchPatch[]) => Promise<DnsRecord[]>;
  onComplete: (updated: DnsRecord[]) => void;
  onUnconfirmed: () => void;
  onReload: () => void;
}) {
  return (
    <Modal open={open} title="Edit Proxy status" description={`${zone.name} · ${accountLabel} · ${email}`}
      dismiss={dismiss} onOpenChangeComplete={onOpenChangeComplete} disablePointerDismissal>
      <BulkProxyBody email={email} selectedCount={selectedCount} eligible={eligible} dismiss={dismiss}
        onApply={onApply} onComplete={onComplete} onUnconfirmed={onUnconfirmed} onReload={onReload} />
    </Modal>
  );
}

function BulkProxyBody({ email, selectedCount, eligible, dismiss, onApply, onComplete, onUnconfirmed, onReload }: {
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
  const [proxied, setProxied] = useState(initial);
  const { busy, error, unconfirmed, submit } = useBatchAction(onUnconfirmed);
  const ineligibleCount = selectedCount - eligible.length;

  return (
    <form className="grid gap-4" onSubmit={(event) => {
      event.preventDefault();
      if (proxied === undefined || busy || unconfirmed) return;
      const patches = buildProxyPatches(eligible, proxied);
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
      {initial === undefined ? (
        <fieldset disabled={busy || unconfirmed} className="min-w-0 text-sm">
          <legend className="mb-2 font-medium">Proxy status: Mixed</legend>
          <div className="flex flex-wrap gap-2">
            {[true, false].map((option) => (
              <label key={String(option)}
                className="toolkit-hover inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border-strong bg-card px-2.5 hover:bg-accent has-checked:bg-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring has-disabled:cursor-not-allowed has-disabled:opacity-50">
                <input type="radio" name="proxyStatus" checked={proxied === option}
                  onChange={() => setProxied(option)} className="size-4 shrink-0 accent-primary-pressed" />
                <ProxyStatus proxied={option} />
              </label>
            ))}
          </div>
        </fieldset>
      ) : <ProxySwitch checked={proxied === true} onCheckedChange={setProxied} disabled={busy || unconfirmed} />}
      {proxied && (
        <p className="text-sm text-muted-foreground">Records switched to Proxied will use Auto TTL.</p>
      )}
      {error && <ErrorMessage message={`${email} · ${error}`} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
        {unconfirmed
          ? <Button type="button" onClick={onReload}>Reload DNS records</Button>
          : <Button type="submit" disabled={busy || proxied === undefined}>{busy ? "Saving…" : "Save changes"}</Button>}
      </div>
    </form>
  );
}

export function BulkDeleteDialog({ open, zone, accountLabel, email, selectedCount, dismiss, onOpenChangeComplete, onConfirm, onComplete, onUnconfirmed, onReload }: {
  open: boolean;
  zone: Zone;
  accountLabel: string;
  email: string;
  selectedCount: number;
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  onConfirm: () => Promise<string[]>;
  onComplete: (deletedIds: string[]) => void;
  onUnconfirmed: () => void;
  onReload: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <AlertModal open={open} title={`Delete ${recordCountLabel(selectedCount)}?`}
      description={`Delete ${recordCountLabel(selectedCount, "DNS record")} in ${zone.name} (${accountLabel}) using ${email}? This cannot be undone.`}
      dismiss={dismiss} onOpenChangeComplete={onOpenChangeComplete} initialFocus={cancel}>
      <BulkDeleteBody email={email} selectedCount={selectedCount} cancel={cancel} dismiss={dismiss}
        onConfirm={onConfirm} onComplete={onComplete} onUnconfirmed={onUnconfirmed} onReload={onReload} />
    </AlertModal>
  );
}

function BulkDeleteBody({ email, selectedCount, cancel, dismiss, onConfirm, onComplete, onUnconfirmed, onReload }: {
  email: string;
  selectedCount: number;
  cancel: RefObject<HTMLButtonElement | null>;
  dismiss: () => void;
  onConfirm: () => Promise<string[]>;
  onComplete: (deletedIds: string[]) => void;
  onUnconfirmed: () => void;
  onReload: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const { busy, error, unconfirmed, submit } = useBatchAction(onUnconfirmed);

  return (
    <form className="grid gap-4" onSubmit={(event) => {
      event.preventDefault();
      if (confirmation !== "DELETE" || busy || unconfirmed) return;
      submit(async () => onComplete(await onConfirm()));
    }}>
      <Field label='Type "DELETE" to confirm' name="confirmation" value={confirmation} autoComplete="off"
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
  );
}
