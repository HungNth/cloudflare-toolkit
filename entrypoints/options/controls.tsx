import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import { type ComponentProps, createContext, type FormEvent, Fragment, type ReactNode, type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

export const controlClass = "h-9 w-full rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground placeholder:text-muted-foreground transition-[border-color] duration-150 ease-out motion-reduce:transition-none file:mr-2 file:border-0 file:bg-transparent file:text-sm file:font-medium focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const backdrop = "toolkit-overlay fixed inset-0 z-40 bg-black/35";
const panel = "toolkit-overlay fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-auto rounded-xl border border-border bg-card p-5 shadow-lg sm:p-6";

const ModalBusyContext = createContext<RefObject<boolean> | null>(null);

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
  return <p role="alert" className="toolkit-notice-enter rounded-lg border border-destructive/30 bg-destructive-muted p-3 text-sm text-destructive">{message}</p>;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const modalBusy = useContext(ModalBusyContext);

  useEffect(() => {
    if (!modalBusy) return;
    modalBusy.current = busy;
    return () => {
      modalBusy.current = false;
    };
  }, [modalBusy, busy]);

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

export function useDialogState<T>(value: T | undefined) {
  const retained = useRef(value);
  const openRef = useRef(value !== undefined);
  const [, release] = useState(0);

  useLayoutEffect(() => {
    openRef.current = value !== undefined;
    if (value !== undefined) retained.current = value;
  }, [value]);

  return {
    open: value !== undefined,
    value: value ?? retained.current,
    onOpenChangeComplete(open: boolean) {
      if (!open && !openRef.current) {
        retained.current = undefined;
        release((count) => count + 1);
      }
    },
  };
}

function useModalSession(open: boolean) {
  const [state, setState] = useState({ prevOpen: false, session: 0 });
  const busyRef = useRef(false);
  const actionsRef = useRef<Dialog.Root.Actions>(null);

  if (open !== state.prevOpen) {
    setState((current) => ({
      prevOpen: open,
      session: open ? current.session + 1 : current.session,
    }));
  }

  useEffect(() => {
    if (open) return;
    function unmountIfHidden() {
      if (document.hidden) actionsRef.current?.unmount();
    }
    unmountIfHidden();
    document.addEventListener("visibilitychange", unmountIfHidden);
    return () => document.removeEventListener("visibilitychange", unmountIfHidden);
  }, [open]);

  return { session: state.session, busyRef, actionsRef };
}

function ModalContent({ session, busyRef, children }: {
  session: number;
  busyRef: RefObject<boolean>;
  children: ReactNode;
}) {
  return (
    <ModalBusyContext.Provider value={busyRef}>
      <Fragment key={session}>{children}</Fragment>
    </ModalBusyContext.Provider>
  );
}

export function Modal({ open, title, description, dismiss, onOpenChangeComplete, children, disablePointerDismissal, finalFocus }: {
  open: boolean;
  title: string;
  description: string;
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  children: ReactNode;
  disablePointerDismissal?: boolean;
  finalFocus?: ComponentProps<typeof Dialog.Popup>["finalFocus"];
}) {
  const { session, busyRef, actionsRef } = useModalSession(open);
  return (
    <Dialog.Root open={open} actionsRef={actionsRef} disablePointerDismissal={disablePointerDismissal}
      onOpenChange={(nextOpen) => { if (!nextOpen && !busyRef.current) dismiss(); }}
      onOpenChangeComplete={onOpenChangeComplete}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdrop} />
        <Dialog.Popup className={panel} finalFocus={finalFocus} inert={!open}>
          <Dialog.Title className="text-xl font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">{description}</Dialog.Description>
          <ModalContent session={session} busyRef={busyRef}>{children}</ModalContent>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function AlertModal({ open, title, description, dismiss, onOpenChangeComplete, children, initialFocus, finalFocus }: {
  open: boolean;
  title: string;
  description: string;
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  children: ReactNode;
  initialFocus?: RefObject<HTMLButtonElement | null>;
  finalFocus?: ComponentProps<typeof AlertDialog.Popup>["finalFocus"];
}) {
  const { session, busyRef, actionsRef } = useModalSession(open);
  return (
    <AlertDialog.Root open={open} actionsRef={actionsRef}
      onOpenChange={(nextOpen) => { if (!nextOpen && !busyRef.current) dismiss(); }}
      onOpenChangeComplete={onOpenChangeComplete}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={backdrop} />
        <AlertDialog.Popup className={panel} initialFocus={initialFocus} finalFocus={finalFocus} inert={!open}>
          <AlertDialog.Title className="text-xl font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description className="wrap-anywhere text-sm text-muted-foreground">{description}</AlertDialog.Description>
          <ModalContent session={session} busyRef={busyRef}>{children}</ModalContent>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function Confirm({ open, title, description, actionLabel, dismiss, onOpenChangeComplete, confirm }: {
  open: boolean;
  title: string;
  description: string;
  actionLabel: string;
  dismiss: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  confirm: () => Promise<void>;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <AlertModal open={open} title={title} description={description} dismiss={dismiss} onOpenChangeComplete={onOpenChangeComplete} initialFocus={cancel}>
      <ConfirmBody cancel={cancel} actionLabel={actionLabel} confirm={confirm} />
    </AlertModal>
  );
}

function ConfirmBody({ cancel, actionLabel, confirm }: {
  cancel: RefObject<HTMLButtonElement | null>;
  actionLabel: string;
  confirm: () => Promise<void>;
}) {
  const { busy, error, run } = useAction();
  return (
    <>
      {error && <ErrorMessage message={error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <AlertDialog.Close render={<Button ref={cancel} type="button" variant="outline" disabled={busy} />}>
          Cancel
        </AlertDialog.Close>
        <Button type="button" variant="destructive" disabled={busy} onClick={() => void run(confirm)}>
          {busy ? "Working…" : actionLabel}
        </Button>
      </div>
    </>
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
