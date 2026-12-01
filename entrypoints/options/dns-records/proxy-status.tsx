import { Switch } from "@base-ui/react/switch";
import { cn } from "cn";

export function ProxyStatus({ proxied, animateCloud = false }: { proxied: boolean; animateCloud?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-medium whitespace-nowrap", proxied ? "text-link" : "text-proxy-muted")}>
      <svg aria-hidden="true" viewBox="0 0 24 16" fill="currentColor"
        className={cn("size-5 shrink-0", animateCloud && "transition-[color] duration-150 ease-out motion-reduce:transition-none", proxied ? "text-link" : "text-proxy-muted")}>
        <path d="M4.5 13H15l2.1-5.4C16.7 5 14.7 3 12 3 9.7 3 7.8 4.4 7 6.5A3.5 3.5 0 1 0 4.5 13Z" />
        <path d="M17.1 13H20a3 3 0 1 0-.7-5.9Z" />
      </svg>
      <span>{proxied ? "Proxied" : "DNS only"}</span>
    </span>
  );
}

export function ProxySwitch({ checked, onCheckedChange, disabled, ariaLabel = "Proxy status", ariaLabelledBy, ariaDescribedBy }: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
}) {
  return (
    <Switch.Root nativeButton render={<button type="button" />}
      aria-label={ariaLabelledBy ? undefined : ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      checked={checked} onCheckedChange={onCheckedChange} disabled={disabled}
      className="group inline-flex min-h-9 w-fit cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm transition-[background-color,border-color] duration-150 ease-out hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none">
      <span aria-hidden="true" className="flex h-5 w-9 shrink-0 items-center rounded-full border border-control bg-card p-0.5 transition-[background-color,border-color] duration-150 ease-out group-data-checked:border-primary group-data-checked:bg-primary motion-reduce:transition-none">
        <Switch.Thumb className="size-3.5 rounded-full bg-control transition-[translate,background-color] duration-150 ease-out data-checked:translate-x-4 data-checked:bg-primary-foreground motion-reduce:transition-none forced-colors:border" />
      </span>
      <ProxyStatus proxied={checked} animateCloud />
    </Switch.Root>
  );
}
