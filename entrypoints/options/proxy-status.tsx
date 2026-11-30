import { Switch } from "@base-ui/react/switch";
import { cn } from "cn";

export function ProxyStatus({ proxied }: { proxied: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-medium whitespace-nowrap", proxied ? "text-link" : "text-muted-foreground")}>
      <svg aria-hidden="true" viewBox="0 0 24 16" fill="currentColor" className="size-5 shrink-0">
        <path d="M4.5 13H15l2.1-5.4C16.7 5 14.7 3 12 3 9.7 3 7.8 4.4 7 6.5A3.5 3.5 0 1 0 4.5 13Z" />
        <path d="M17.1 13H20a3 3 0 1 0-.7-5.9Z" />
      </svg>
      <span>{proxied ? "Proxied" : "DNS only"}</span>
    </span>
  );
}

export function ProxySwitch({ checked, onCheckedChange, disabled }: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Switch.Root nativeButton render={<button type="button" />} aria-label="Proxy status"
      checked={checked} onCheckedChange={onCheckedChange} disabled={disabled}
      className="group inline-flex min-h-11 w-fit cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50">
      <span aria-hidden="true" className="flex h-5 w-9 shrink-0 items-center rounded-full border border-control bg-background p-0.5 group-data-checked:justify-end group-data-checked:border-primary-pressed group-data-checked:bg-primary-pressed">
        <Switch.Thumb className="size-3.5 rounded-full bg-control group-data-checked:bg-background forced-colors:border" />
      </span>
      <ProxyStatus proxied={checked} />
    </Switch.Root>
  );
}
