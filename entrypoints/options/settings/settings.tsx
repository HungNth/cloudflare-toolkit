import { type RefObject, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { isThemePreference, themeLabels } from "@/lib/preferences";
import { type Theme } from "@/lib/theme";
import { changeVaultPassword, exportBackup, minVaultPasswordLength, previewBackupReplacement, type BackupReplacement } from "@/lib/vault";

import { AlertModal, downloadFile, ErrorMessage, Field, formData, Modal, SelectField, useAction, useDialogState } from "../controls";
import { RestoreBackupForm } from "../restore-backup";

export function Settings({ theme, sessionId }: { theme: Theme; sessionId: string }) {
  const { busy, error, run } = useAction();
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [restore, setRestore] = useState<"choose" | BackupReplacement>();
  const replaceDialog = useDialogState(restore && restore !== "choose" ? restore : undefined);
  const exportButton = useRef<HTMLButtonElement>(null);
  const restoreButton = useRef<HTMLButtonElement>(null);
  const passwordButton = useRef<HTMLButtonElement>(null);

  return (
    <div className="grid gap-5">
      <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
      <section aria-labelledby="appearance-heading" className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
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
      <section aria-labelledby="password-heading" className="grid justify-items-start gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <h2 id="password-heading" className="text-lg font-semibold">Vault password</h2>
        <Button ref={passwordButton} type="button" variant="outline" onClick={() => {
          setPasswordChanged(false);
          setChangingPassword(true);
        }}>Change vault password</Button>
        {passwordChanged && <p role="status" className="toolkit-notice-enter text-sm text-success">Vault password changed.</p>}
      </section>
      <section aria-labelledby="backup-heading" className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="grid gap-1">
          <h2 id="backup-heading" className="text-lg font-semibold">Toolkit backup</h2>
          <p className="text-sm text-muted-foreground">Back up saved connections and preferences in an encrypted file.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button ref={exportButton} type="button" variant="outline" onClick={() => setExporting(true)}>Export backup</Button>
          <Button ref={restoreButton} type="button" variant="outline" onClick={() => setRestore("choose")}>Restore from backup</Button>
        </div>
      </section>
      <ChangePasswordForm open={changingPassword} sessionId={sessionId} dismiss={() => setChangingPassword(false)}
        finalFocus={passwordButton} onChanged={() => {
          setChangingPassword(false);
          setPasswordChanged(true);
        }} />
      <ExportBackupForm open={exporting} sessionId={sessionId} dismiss={() => setExporting(false)} finalFocus={exportButton} />
      <RestoreBackupForm open={restore === "choose"}
        description="Choose an encrypted Toolkit backup and enter its Vault password to preview the replacement."
        dismiss={() => {
          setRestore((current) => (current === "choose" ? undefined : current));
        }}
        finalFocus={restore && restore !== "choose" ? false : restoreButton}
        actionLabel="Preview restore" busyLabel="Opening backup…"
        restore={async (file, password) => setRestore(await previewBackupReplacement(sessionId, file, password))} />
      <ReplaceBackupForm open={replaceDialog.open} backup={replaceDialog.value}
        dismiss={() => setRestore(undefined)} onOpenChangeComplete={replaceDialog.onOpenChangeComplete}
        finalFocus={restoreButton} />
    </div>
  );
}

function ChangePasswordForm({ open, sessionId, dismiss, finalFocus, onChanged }: {
  open: boolean;
  sessionId: string;
  dismiss: () => void;
  finalFocus: RefObject<HTMLButtonElement | null>;
  onChanged: () => void;
}) {
  return (
    <Modal open={open} title="Change vault password"
      description="Existing backups still need the password used to export them. Future exports will use your new password."
      dismiss={dismiss} disablePointerDismissal finalFocus={finalFocus}>
      <ChangePasswordBody sessionId={sessionId} dismiss={dismiss} onChanged={onChanged} />
    </Modal>
  );
}

function ChangePasswordBody({ sessionId, dismiss, onChanged }: {
  sessionId: string;
  dismiss: () => void;
  onChanged: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <form className="grid gap-4" onSubmit={(event) => {
      if (busy) return;
      const data = formData(event);
      const current = String(data.get("currentPassword"));
      const next = String(data.get("newPassword"));
      void run(async () => {
        if (next !== data.get("confirmation")) throw new Error("The new passwords do not match.");
        await changeVaultPassword(sessionId, current, next);
        onChanged();
      });
    }}>
      <Field label="Current Vault password" name="currentPassword" type="password" autoComplete="current-password" disabled={busy} required />
      <div className="grid gap-1.5">
        <Field label="New Vault password" name="newPassword" type="password" autoComplete="new-password"
          aria-describedby="new-password-help" disabled={busy} required />
        <p id="new-password-help" className="text-sm text-muted-foreground">Use at least {minVaultPasswordLength} characters.</p>
      </div>
      <Field label="Confirm new Vault password" name="confirmation" type="password" autoComplete="new-password" disabled={busy} required />
      {error && <ErrorMessage message={error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button type="submit" variant="secondary" disabled={busy}>{busy ? "Changing…" : "Change vault password"}</Button>
      </div>
    </form>
  );
}

function ReplaceBackupForm({ open, backup, dismiss, onOpenChangeComplete, finalFocus }: {
  open: boolean;
  backup?: BackupReplacement;
  dismiss: () => void;
  onOpenChangeComplete: (open: boolean) => void;
  finalFocus: RefObject<HTMLButtonElement | null>;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const existing = `${backup?.existing ?? 0} saved connection${backup?.existing === 1 ? "" : "s"}`;
  const incoming = `${backup?.incoming ?? 0} connection${backup?.incoming === 1 ? "" : "s"}`;
  return (
    <AlertModal open={open} title="Replace this Vault?" dismiss={dismiss} onOpenChangeComplete={onOpenChangeComplete}
      initialFocus={cancel} finalFocus={finalFocus}
      description={backup
        ? `Replace ${existing} and restore ${incoming}. The backup’s theme and domain sort preferences will also be restored. All dashboard tabs will return to Domains and lose unsaved edits and selections.`
        : ""}>
      {backup && <ReplaceBackupBody backup={backup} cancel={cancel} dismiss={dismiss} />}
    </AlertModal>
  );
}

function ReplaceBackupBody({ backup, cancel, dismiss }: {
  backup: BackupReplacement;
  cancel: RefObject<HTMLButtonElement | null>;
  dismiss: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <form className="grid gap-4" onSubmit={(event) => {
      const password = String(formData(event).get("destinationPassword"));
      if (busy) return;
      void run(() => backup.confirm(password));
    }}>
      <Field label="Current Vault password" name="destinationPassword" type="password" autoComplete="current-password" disabled={busy} required />
      {error && <ErrorMessage message={error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button ref={cancel} type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button type="submit" variant="destructive" disabled={busy}>{busy ? "Restoring…" : "Replace vault"}</Button>
      </div>
    </form>
  );
}

function ExportBackupForm({ open, sessionId, dismiss, finalFocus }: {
  open: boolean;
  sessionId: string;
  dismiss: () => void;
  finalFocus: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <Modal open={open} title="Export Toolkit backup" description="The backup is encrypted with the Vault password you enter."
      dismiss={dismiss} disablePointerDismissal finalFocus={finalFocus}>
      <ExportBackupBody sessionId={sessionId} dismiss={dismiss} />
    </Modal>
  );
}

function ExportBackupBody({ sessionId, dismiss }: {
  sessionId: string;
  dismiss: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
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
  );
}
