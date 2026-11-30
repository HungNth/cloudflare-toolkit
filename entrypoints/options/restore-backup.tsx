import { type RefObject } from "react";

import { Button } from "@/components/ui/button";

import { ErrorMessage, Field, formData, Modal, useAction } from "./controls";

export function RestoreBackupForm({ description, dismiss, finalFocus, restore, actionLabel = "Restore backup", busyLabel = "Restoring…" }: {
  description: string;
  dismiss: () => void;
  finalFocus: RefObject<HTMLButtonElement | null>;
  restore: (file: File, password: string) => Promise<void>;
  actionLabel?: string;
  busyLabel?: string;
}) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Restore from backup" description={description} dismiss={dismiss}
      busy={busy} disablePointerDismissal finalFocus={finalFocus}>
      <form className="grid gap-4" onSubmit={(event) => {
        const data = formData(event);
        if (busy) return;
        const file = data.get("backup");
        const password = String(data.get("backupPassword"));
        void run(async () => {
          if (!(file instanceof File) || !file.name) throw new Error("Choose a Toolkit backup file.");
          await restore(file, password);
        });
      }}>
        <Field label="Toolkit backup file" name="backup" type="file" accept=".json,application/json" disabled={busy} required />
        <Field label="Backup Vault password" name="backupPassword" type="password" autoComplete="current-password" disabled={busy} required />
        {error && <ErrorMessage message={error} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? busyLabel : actionLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
