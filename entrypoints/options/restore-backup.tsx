import { Button } from "@/components/ui/button";

import { ErrorMessage, Field, formData, Modal, useAction } from "./controls";

type RestoreBackupProps = {
  open: boolean;
  description: string;
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  finalFocus: Parameters<typeof Modal>[0]["finalFocus"];
  restore: (file: File, password: string) => Promise<void>;
  actionLabel?: string;
  busyLabel?: string;
};

export function RestoreBackupForm({ open, description, dismiss, onOpenChangeComplete, finalFocus, restore, actionLabel = "Restore backup", busyLabel = "Restoring…" }: RestoreBackupProps) {
  return (
    <Modal open={open} title="Restore from backup" description={description} dismiss={dismiss}
      onOpenChangeComplete={onOpenChangeComplete} disablePointerDismissal finalFocus={finalFocus}>
      <RestoreBackupBody dismiss={dismiss} restore={restore} actionLabel={actionLabel} busyLabel={busyLabel} />
    </Modal>
  );
}

function RestoreBackupBody({ dismiss, restore, actionLabel, busyLabel }: {
  dismiss: () => void;
  restore: (file: File, password: string) => Promise<void>;
  actionLabel: string;
  busyLabel: string;
}) {
  const { busy, error, run } = useAction();
  return (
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
  );
}
