import { Menu } from "@base-ui/react/menu";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { isCloudflareAccessDenied, isCloudflareTokenRejected, isCloudflareWriteUnconfirmed, type Zone } from "@/lib/cloudflare";

import { Confirm, errorMessage } from "../controls";

const menuItemClass = "toolkit-hover block min-h-9 w-full cursor-pointer rounded-lg px-3 text-left text-sm outline-none data-highlighted:bg-accent data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-ring";

export type DomainMutation = "pause" | "resume" | "removal";
export type DomainMutationState =
  | { status: "pending" }
  | { status: "error" | "denied"; connectionId: string; message: string }
  | { status: "unconfirmed"; kind: DomainMutation; message: string };

export function useDomainMutations() {
  const [states, setStates] = useState<Record<string, DomainMutationState | undefined>>({});

  function update(zoneId: string, state?: DomainMutationState) {
    setStates((current) => ({ ...current, [zoneId]: state }));
  }

  async function run(zoneId: string, connection: { id: string; email: string }, kind: DomainMutation, write: () => Promise<void>) {
    if (states[zoneId]?.status === "pending" || states[zoneId]?.status === "unconfirmed") return;
    update(zoneId, { status: "pending" });
    try {
      await write();
      update(zoneId);
    } catch (error) {
      if (isCloudflareWriteUnconfirmed(error)) {
        update(zoneId, { status: "unconfirmed", kind,
          message: `Cloudflare did not confirm the ${kind}. Refresh domain before retrying.` });
      } else if (isCloudflareAccessDenied(error) && !isCloudflareTokenRejected(error)) {
        update(zoneId, { status: "denied", connectionId: connection.id, message: `${connection.email} · Cloudflare denied access. This action requires Zone Write permission.` });
      } else {
        update(zoneId, { status: "error", connectionId: connection.id, message: `${connection.email} · ${errorMessage(error)}` });
      }
    }
  }

  return {
    stateFor(zoneId: string, connectionId: string) {
      const state = states[zoneId];
      if (!state) return undefined;
      return state.status === "pending" || state.status === "unconfirmed" || state.connectionId === connectionId
        ? state
        : undefined;
    },
    run,
    clear: (zoneId: string) => update(zoneId),
  };
}

export function DomainActions({ zone, disabled, setPaused, onRemove }: {
  zone: Zone;
  disabled: boolean;
  setPaused: (paused: boolean) => Promise<void>;
  onRemove: () => void;
}) {
  const [confirmPause, setConfirmPause] = useState(false);
  return (
    <>
      <Menu.Root>
        <Menu.Trigger aria-label="Domain actions" disabled={disabled} render={<Button type="button" variant="ghost" size="icon" />}>
          <span aria-hidden="true" className="text-xl">⋯</span>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={4} className="z-40 data-closed:pointer-events-none">
            <Menu.Popup className="toolkit-overlay min-w-40 rounded-xl border border-border bg-card p-1 shadow-lg">
              <Menu.Item nativeButton render={<button type="button" />} className={menuItemClass}
                onClick={() => zone.paused ? void setPaused(false) : setConfirmPause(true)}>
                {zone.paused ? "Resume Cloudflare" : "Pause Cloudflare"}
              </Menu.Item>
              <Menu.Item nativeButton render={<button type="button" />} className={`${menuItemClass} text-destructive`}
                onClick={onRemove}>Remove from Cloudflare</Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <Confirm open={confirmPause} title="Pause Cloudflare?" actionLabel="Pause Cloudflare"
        description={`Web traffic for ${zone.name} will reach the origin directly and bypass Cloudflare's proxy and WAF. Cloudflare DNS will stay active.`}
        dismiss={() => setConfirmPause(false)} confirm={async () => {
          await setPaused(true);
          setConfirmPause(false);
        }} />
    </>
  );
}
