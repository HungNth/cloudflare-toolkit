import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { type CloudflareAccess, type Zone, zoneHasRecords } from "@/lib/cloudflare";

import { ErrorMessage, errorMessage, Field, Modal, useAction } from "../controls";
import { downloadZoneFile } from "../dns-records/zone-files";

type BackupState = "checking" | "offer" | "ready" | { failed: "check" | "export"; message: string };

interface RemovalProps {
  zone: Zone;
  access: CloudflareAccess;
  dismiss: () => void;
  remove: () => Promise<void>;
}

export function RemoveDomainDialog({ open, accountLabel, ...props }: RemovalProps & { open: boolean; accountLabel: string }) {
  return (
    <Modal open={open} title="Remove from Cloudflare?" disablePointerDismissal dismiss={props.dismiss}
      description={`Remove ${props.zone.name} from ${accountLabel}. DNS resolution can fail if your registrar still points to Cloudflare nameservers.`}>
      <RemoveDomainForm {...props} />
    </Modal>
  );
}

function RemoveDomainForm({ zone, access, dismiss, remove }: RemovalProps) {
  const [name, setName] = useState("");
  const [backup, setBackup] = useState<BackupState>("checking");
  const [attempt, setAttempt] = useState(0);
  const { busy, error, run } = useAction();
  useEffect(() => {
    let current = true;
    void zoneHasRecords(zone.id, access).then(
      (exists) => { if (current) setBackup(exists ? "offer" : "ready"); },
      (cause) => { if (current) setBackup({ failed: "check", message: `Could not check DNS records. ${errorMessage(cause)}` }); },
    );
    return () => { current = false; };
  }, [access, zone.id, attempt]);

  function saveFile() {
    void run(async () => {
      try {
        await downloadZoneFile(zone, access);
        setBackup("offer");
      } catch (cause) {
        setBackup({ failed: "export", message: `Could not export DNS records. ${errorMessage(cause)}` });
      }
    });
  }

  const confirmed = (backup === "ready" || backup === "offer") && name === zone.name && !busy;
  return (
    <div className="grid gap-4">
      {backup === "checking" && <p role="status" className="text-sm text-muted-foreground">Checking DNS records…</p>}
      {backup === "offer" && <Button type="button" className="justify-self-start" variant="outline" disabled={busy}
        onClick={saveFile}>Export DNS records</Button>}
      {typeof backup === "object" && (
        <>
          <ErrorMessage message={backup.message} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => {
              if (backup.failed === "export") saveFile();
              else {
                setBackup("checking");
                setAttempt((prior) => prior + 1);
              }
            }}>Retry</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setBackup("ready")}>Continue without export</Button>
          </div>
        </>
      )}
      <Field label={`Type "${zone.name}" to confirm removal`} name="confirmDomain" autoComplete="off"
        spellCheck={false} value={name} disabled={busy} onChange={(event) => setName(event.currentTarget.value)} />
      {error && <ErrorMessage message={error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button type="button" variant="destructive" disabled={!confirmed} onClick={() => void run(remove)}>Remove from Cloudflare</Button>
      </div>
    </div>
  );
}
