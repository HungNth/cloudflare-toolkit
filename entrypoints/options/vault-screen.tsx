import { useEffect, useEffectEvent, useRef, useState } from "react";
import { browser } from "wxt/browser";

import { Button } from "@/components/ui/button";
import { minVaultPasswordLength, openVault, resetVault, restoreNewVault } from "@/lib/vault";

import { Confirm, ErrorMessage, Field, formData, useAction } from "./controls";
import { RestoreBackupForm } from "./restore-backup";

export function VaultScreen({ create }: { create: boolean }) {
  const [reset, setReset] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const restoreButton = useRef<HTMLButtonElement>(null);
  const { busy, error, run } = useAction();

  const focusAfterToolbarClick = useEffectEvent(() => {
    if (!reset && !document.activeElement?.closest('[role="menu"]')) passwordInput.current?.focus();
  });

  useEffect(() => {
    passwordInput.current?.focus();
    if (create) return;

    const tab = browser.tabs.getCurrent();
    function onMessage(message: { type?: string; tabId?: number }) {
      if (message?.type !== "focus-vault-password") return;
      void tab.then((current) => {
        if (current?.id !== undefined && current.id === message.tabId) focusAfterToolbarClick();
      });
    }

    browser.runtime.onMessage.addListener(onMessage);
    return () => browser.runtime.onMessage.removeListener(onMessage);
  }, [create]);

  return (
    <main className="mx-auto max-w-lg px-4 py-12 sm:px-8 sm:py-20">
      <section className="grid gap-5 rounded-xl border border-border bg-card p-6 sm:p-8">
        <div className="grid gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{create ? "Set up your vault" : "Unlock your vault"}</h1>
          <p className="text-sm text-muted-foreground">
            {create
              ? "Choose a password to encrypt the Cloudflare API tokens you save on this device."
              : "Enter your vault password to access your Cloudflare connections."}
          </p>
        </div>
        <form className="grid gap-4" onSubmit={(event) => {
          const data = formData(event);
          const password = String(data.get("password"));
          const confirmation = data.get("confirmation");
          void run(async () => {
            if (create && password !== confirmation) throw new Error("The passwords do not match.");
            await openVault(password, create);
          });
        }}>
          <Field ref={passwordInput} label="Vault password" name="password" type="password" required minLength={create ? minVaultPasswordLength : undefined}
            autoComplete={create ? "new-password" : "current-password"} />
          {create && <Field label="Confirm vault password" name="confirmation" type="password" required autoComplete="new-password" />}
          {create && <p className="text-sm text-muted-foreground">Use at least {minVaultPasswordLength} characters. Keep a copy of your API tokens in case you forget this password.</p>}
          {error && <ErrorMessage message={error} />}
          <Button size="lg" type="submit" disabled={busy}>{create ? "Create vault" : "Unlock vault"}</Button>
        </form>
        {create
          ? <Button ref={restoreButton} className="justify-self-start" type="button" variant="outline"
              disabled={busy} onClick={() => setRestoring(true)}>Restore from backup</Button>
          : <Button className="justify-self-start" type="button" variant="link" onClick={() => setReset(true)}>Forgot password?</Button>}
      </section>
      <RestoreBackupForm open={restoring}
        description="Choose a Toolkit backup and enter the Vault password used to export it. Use that password to unlock this Vault after restore."
        restore={restoreNewVault} dismiss={() => setRestoring(false)} finalFocus={restoreButton} />
      <Confirm open={reset} title="Clear this vault?"
        description="This removes all saved connections from this device. You will need your API tokens to add them again."
        actionLabel="Clear vault" dismiss={() => setReset(false)} confirm={resetVault} />
    </main>
  );
}
