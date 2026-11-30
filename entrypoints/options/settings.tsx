import { type RefObject, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { isThemePreference, themeLabels, type Theme } from "@/lib/theme";
import { exportBackup } from "@/lib/vault";

import { downloadFile, ErrorMessage, Field, formData, Modal, SelectField, useAction } from "./controls";

export function Settings({ theme, sessionId }: { theme: Theme; sessionId: string }) {
  const { busy, error, run } = useAction();
  const [exporting, setExporting] = useState(false);
  const exportButton = useRef<HTMLButtonElement>(null);

  return (
    <div className="grid gap-5">
      <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
      <section aria-labelledby="appearance-heading" className="grid gap-4 rounded-lg border border-border bg-background p-4 sm:p-5">
        <h2 id="appearance-heading" className="text-lg font-semibold">Appearance</h2>
        <div className="max-w-xs">
          <SelectField label="Theme" name="theme" value={theme.preference} disabled={busy} onChange={(event) => {
            const preference = event.currentTarget.value;
            if (isThemePreference(preference)) void run(() => theme.setPreference(preference));
          }}>
            {Object.entries(themeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
        </div>
        {error && <ErrorMessage message={error} />}
      </section>
      <section aria-labelledby="backup-heading" className="grid gap-4 rounded-lg border border-border bg-background p-4 sm:p-5">
        <div className="grid gap-1">
          <h2 id="backup-heading" className="text-lg font-semibold">Toolkit backup</h2>
          <p className="text-sm text-muted-foreground">Back up saved connections and preferences in an encrypted file.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button ref={exportButton} type="button" variant="outline" onClick={() => setExporting(true)}>Export backup</Button>
        </div>
      </section>
      {exporting && <ExportBackupForm sessionId={sessionId} dismiss={() => setExporting(false)} finalFocus={exportButton} />}
    </div>
  );
}

function ExportBackupForm({ sessionId, dismiss, finalFocus }: {
  sessionId: string;
  dismiss: () => void;
  finalFocus: RefObject<HTMLButtonElement | null>;
}) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Export Toolkit backup" description="The backup is encrypted with the Vault password you enter."
      dismiss={dismiss} busy={busy} disablePointerDismissal finalFocus={finalFocus}>
      <form className="grid gap-4" onSubmit={(event) => {
        const password = String(formData(event).get("password"));
        if (busy) return;
        void run(async () => {
          const contents = await exportBackup(sessionId, password);
          downloadFile(new Blob([contents], { type: "application/json" }), "cloudflare-toolkit-backup.json");
          dismiss();
        });
      }}>
        <Field label="Current Vault password" name="password" type="password" autoComplete="current-password" disabled={busy} required />
        {error && <ErrorMessage message={error} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? "Encrypting…" : "Download backup"}</Button>
        </div>
      </form>
    </Modal>
  );
}
