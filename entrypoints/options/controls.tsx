import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import { type ComponentProps, type FormEvent, type ReactNode, type RefObject, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

export const controlClass = "h-9 w-full rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground placeholder:text-muted-foreground transition-[border-color] file:mr-2 file:border-0 file:bg-transparent file:text-sm file:font-medium focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const backdrop = "fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px]";
const panel = "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-auto rounded-xl border border-border bg-card p-5 shadow-lg sm:p-6";

export function Field({ label, ...props }: ComponentProps<typeof Input> & { label: string }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      <Input {...props} className={controlClass} />
    </label>
  );
}

export function SelectField({ label, ...props }: ComponentProps<"select"> & { label: string }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      <select {...props} className={controlClass} />
    </label>
  );
}

export function ErrorMessage({ message }: { message: string }) {
  return <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive-muted p-3 text-sm text-destructive">{message}</p>;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run };
}

export function Modal({ title, description, dismiss, children, busy, disablePointerDismissal, finalFocus }: {
  title: string;
  description: string;
  dismiss: () => void;
  children: ReactNode;
  busy?: boolean;
  disablePointerDismissal?: boolean;
  finalFocus?: ComponentProps<typeof Dialog.Popup>["finalFocus"];
}) {
  return (
    <Dialog.Root open disablePointerDismissal={disablePointerDismissal} onOpenChange={(open) => { if (!open && !busy) dismiss(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdrop} />
        <Dialog.Popup className={panel} finalFocus={finalFocus}>
          <Dialog.Title className="text-xl font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">{description}</Dialog.Description>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function AlertModal({ title, description, dismiss, children, busy, initialFocus, finalFocus }: {
  title: string;
  description: string;
  dismiss: () => void;
  children: ReactNode;
  busy?: boolean;
  initialFocus?: RefObject<HTMLButtonElement | null>;
  finalFocus?: ComponentProps<typeof AlertDialog.Popup>["finalFocus"];
}) {
  return (
    <AlertDialog.Root open onOpenChange={(open) => { if (!open && !busy) dismiss(); }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={backdrop} />
        <AlertDialog.Popup className={panel} initialFocus={initialFocus} finalFocus={finalFocus}>
          <AlertDialog.Title className="text-xl font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description className="wrap-anywhere text-sm text-muted-foreground">{description}</AlertDialog.Description>
          {children}
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function Confirm({ title, description, actionLabel, dismiss, confirm }: {
  title: string;
  description: string;
  actionLabel: string;
  dismiss: () => void;
  confirm: () => Promise<void>;
}) {
  const { busy, error, run } = useAction();
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <AlertModal title={title} description={description} dismiss={dismiss} busy={busy} initialFocus={cancel}>
      {error && <ErrorMessage message={error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <AlertDialog.Close render={<Button ref={cancel} type="button" variant="outline" disabled={busy} />}>
          Cancel
        </AlertDialog.Close>
        <Button type="button" variant="destructive" disabled={busy} onClick={() => void run(confirm)}>
          {busy ? "Working…" : actionLabel}
        </Button>
      </div>
    </AlertModal>
  );
}

export function formData(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return new FormData(event.currentTarget);
}

export function downloadFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
