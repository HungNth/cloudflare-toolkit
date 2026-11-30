import { Menu } from "@base-ui/react/menu";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { DnsImportUnconfirmed, exportRecords, type CloudflareAccess, type Zone } from "@/lib/cloudflare";

import { ErrorMessage, Field, formData, Modal, useAction } from "./controls";

const menuItemClass = "block min-h-11 w-full cursor-pointer rounded-md px-3 text-left text-sm outline-none data-highlighted:bg-muted data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-ring data-disabled:cursor-not-allowed data-disabled:opacity-50";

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

  async function downloadZoneFile() {
    const file = await exportRecords(zone.id, access);
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${zone.name}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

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
              <Menu.Positioner align="end" sideOffset={4} className="z-10">
                <Menu.Popup className="min-w-40 rounded-lg border border-border bg-background p-1 shadow-md">
                  <Menu.Item nativeButton render={<button type="button" />} disabled={importDisabled}
                    className={menuItemClass} onClick={onImport}>Import DNS records</Menu.Item>
                  <Menu.Item nativeButton render={<button type="button" />} disabled={busy}
                    className={menuItemClass} onClick={() => void run(downloadZoneFile)}>Export</Menu.Item>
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

export function ImportRecordsForm({ zone, accountLabel, email, dismiss, upload, onUnconfirmed, reloadRequired, reload }: {
  zone: Zone;
  accountLabel: string;
  email: string;
  dismiss: () => void;
  upload: (file: File, proxied: boolean) => Promise<void>;
  onUnconfirmed: () => void;
  reloadRequired: boolean;
  reload: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Import DNS records" description={`${zone.name} · ${accountLabel} · ${email}`}
      dismiss={dismiss} busy={busy} disablePointerDismissal>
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
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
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
    </Modal>
  );
}
