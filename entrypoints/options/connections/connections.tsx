import { useState } from "react";

import { Button } from "@/components/ui/button";
import { storeConnection, type Connection } from "@/lib/vault";

import { ErrorMessage, Field, formData, Modal, SelectField, useAction } from "../controls";
import { type ZoneResult } from "../domains/domain-catalog";

export function ConnectionList({ connections, results, replace, remove }: {
  connections: Connection[];
  results: Record<string, ZoneResult>;
  replace: (connection: Connection) => void;
  remove: (connection: Connection) => void;
}) {
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {connections.map((connection) => {
        const result = results[connection.id];
        return (
          <li key={connection.id} className="grid gap-3 px-4 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="min-w-0">
              <p className="wrap-anywhere font-medium">{connection.email}</p>
              <p className="text-sm text-muted-foreground">{connection.accountToken ? "Account API Token" : "User API Token"}</p>
              {result && "error" in result
                ? <p role="alert" className="toolkit-notice-enter mt-1 rounded-lg border border-destructive/30 bg-destructive-muted px-3 py-2 text-sm text-destructive">{result.error}</p>
                : <p className="text-sm text-muted-foreground">{result ? `${result.zones.length} domains` : "Checking access…"}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => replace(connection)}>Replace token</Button>
              <Button type="button" variant="ghost" onClick={() => remove(connection)}>Remove</Button>
            </div>
          </li>
        );
      })}
      {!connections.length && <li className="p-4 text-sm text-muted-foreground">No Cloudflare connections yet.</li>}
    </ul>
  );
}

type TokenType = "account" | "user";

function detectTokenType(token: string): TokenType | undefined {
  const trimmed = token.trim();
  if (trimmed.startsWith("cfat_")) return "account";
  if (trimmed.startsWith("cfut_")) return "user";
  return undefined;
}

export function ConnectionForm({ open, sessionId, connection, dismiss, onOpenChangeComplete }: {
  open: boolean;
  sessionId: string;
  connection?: Connection;
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
}) {
  return (
    <Modal open={open} title={connection ? "Replace API token" : "Add Cloudflare connection"}
      description="Use a scoped token with Zone Read to list domains. DNS Read or DNS Edit controls access to DNS records."
      dismiss={dismiss} onOpenChangeComplete={onOpenChangeComplete}>
      <ConnectionFormBody sessionId={sessionId} connection={connection} dismiss={dismiss} />
    </Modal>
  );
}

function ConnectionFormBody({ sessionId, connection, dismiss }: {
  sessionId: string;
  connection?: Connection;
  dismiss: () => void;
}) {
  const [tokenType, setTokenType] = useState<TokenType>(
    connection ? (connection.accountToken ? "account" : "user") : "account",
  );
  const { busy, error, run } = useAction();
  return (
    <form className="grid gap-4" onSubmit={(event) => {
      const data = formData(event);
      void run(async () => {
        const token = String(data.get("token")).trim();
        if (!token) throw new Error("Enter an API token.");
        const email = connection?.email ?? String(data.get("email")).trim();
        const resolvedType = detectTokenType(token) ?? tokenType;
        await storeConnection(sessionId, {
          email, token, accountToken: resolvedType === "account",
        }, connection?.id);
        dismiss();
      });
    }}>
      {connection
        ? <p className="wrap-anywhere text-sm font-medium">{connection.email}</p>
        : <Field label="Management email" name="email" type="email" autoComplete="off" required />}
      <SelectField label="Token type" name="tokenType" value={tokenType}
        onChange={(event) => setTokenType(event.target.value === "account" ? "account" : "user")}>
        <option value="account">Account API Token</option>
        <option value="user">User API Token</option>
      </SelectField>
      <Field label="Cloudflare API token" name="token" type="password" autoComplete="off" required
        onChange={(event) => {
          const detected = detectTokenType(event.currentTarget.value);
          if (detected) setTokenType(detected);
        }} />
      {error && <ErrorMessage message={error} />}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button type="submit" disabled={busy}>{connection ? "Replace token" : "Save connection"}</Button>
      </div>
    </form>
  );
}
