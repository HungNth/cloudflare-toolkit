import { Menu } from "@base-ui/react/menu";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { DnsImportUnconfirmed, exportRecords, type CloudflareAccess, type Zone } from "@/lib/cloudflare";

import { downloadFile, ErrorMessage, Field, formData, Modal, useAction } from "../controls";

const menuItemClass = "toolkit-hover block min-h-9 w-full cursor-pointer rounded-lg px-3 text-left text-sm outline-none data-highlighted:bg-accent data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-ring data-disabled:cursor-not-allowed data-disabled:opacity-50";

export async function downloadZoneFile(zone: Zone, access: CloudflareAccess) {
  const file = await exportRecords(zone.id, access);
  downloadFile(file, `${zone.name}.txt`);
}

export function ZoneFileActions({ zone, access, email, importDisabled, onImport, heading, children }: {
  zone: Zone;
  access: CloudflareAccess;
  email: string;
  importDisabled: boolean;
  onImport: () => void;
  heading: ReactNode;
  children: ReactNode;
}) {
  const { busy, error, run } = useAction();

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        {heading}
        <div className="flex flex-wrap items-center gap-2">
          <Menu.Root>
            <Menu.Trigger render={<Button type="button" variant="outline" />}>
              Import and Export
              <span aria-hidden="true" className="mb-1 size-2 rotate-45 border-r-2 border-b-2" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner align="end" sideOffset={4} className="z-40 data-closed:pointer-events-none">
                <Menu.Popup className="toolkit-overlay min-w-40 rounded-xl border border-border bg-card p-1 shadow-lg">
                  <Menu.Item nativeButton render={<button type="button" />} disabled={importDisabled}
                    className={menuItemClass} onClick={onImport}>Import DNS records</Menu.Item>
                  <Menu.Item nativeButton render={<button type="button" />} disabled={busy}
                    className={menuItemClass} onClick={() => void run(() => downloadZoneFile(zone, access))}>Export</Menu.Item>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
          {children}
        </div>
      </div>
      {busy && <p role="status" className="text-sm text-muted-foreground">Exporting DNS records…</p>}
      {error && <ErrorMessage message={`Could not export DNS records. ${email} · ${error}`} />}
    </>
  );
}

export function ImportRecordsForm({ open, zone, accountLabel, email, dismiss, upload, onUnconfirmed, reloadRequired, reload }: {
  open: boolean;
  zone: Zone;
  accountLabel: string;
  email: string;
  dismiss: () => void;
  upload: (file: File, proxied: boolean) => Promise<void>;
  onUnconfirmed: () => void;
  reloadRequired: boolean;
  reload: () => void;
}) {
  return (
    <Modal open={open} title="Import DNS records" description={`${zone.name} · ${accountLabel} · ${email}`}
      dismiss={dismiss} disablePointerDismissal>
      <ImportRecordsBody email={email} dismiss={dismiss} upload={upload} onUnconfirmed={onUnconfirmed}
        reloadRequired={reloadRequired} reload={reload} />
    </Modal>
  );
}

function ImportRecordsBody({ email, dismiss, upload, onUnconfirmed, reloadRequired, reload }: {
  email: string;
  dismiss: () => void;
  upload: (file: File, proxied: boolean) => Promise<void>;
  onUnconfirmed: () => void;
  reloadRequired: boolean;
  reload: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <form className="grid gap-4" onSubmit={(event) => {
      const data = formData(event);
      if (busy || reloadRequired) return;
      void run(async () => {
        const file = data.get("file");
        if (!(file instanceof File)) throw new Error("Choose a BIND zone file.");
        try {
          await upload(file, data.has("proxied"));
        } catch (error) {
          if (error instanceof DnsImportUnconfirmed) onUnconfirmed();
          throw error;
        }
      });
    }}>
      <div className="grid gap-1">
        <Field label="BIND zone file" name="file" type="file" required disabled={busy || reloadRequired}
          aria-describedby="import-file-help" />
        <p id="import-file-help" className="text-sm text-muted-foreground">Maximum file size is 256 KiB.</p>
      </div>
      <div className="grid gap-1">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="proxied" defaultChecked disabled={busy || reloadRequired}
            className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            aria-describedby="import-proxy-help" />
          Proxy imported DNS records
        </label>
        <p id="import-proxy-help" className="text-sm text-muted-foreground">Cloudflare uses <code>cf-proxied</code> tags in the file when present.</p>
      </div>
      {error && <ErrorMessage message={`${email} · ${error}`} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
        {reloadRequired
          ? <Button type="button" onClick={reload}>Reload DNS records</Button>
          : <Button type="submit" disabled={busy}>{busy ? "Importing…" : "Import records"}</Button>}
      </div>
    </form>
  );
}
