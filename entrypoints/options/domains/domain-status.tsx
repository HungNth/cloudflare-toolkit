import { cn } from "cn";

const domainStatusColors = new Map([
  ["active", "text-success"],
  ["pending", "text-warning"],
]);

function formatDomainStatus(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function DomainStatusBadges({ status, paused, emptyLabel }: {
  status?: string;
  paused?: boolean;
  emptyLabel?: string;
}) {
  if (!status && !paused) {
    return emptyLabel ? <span className="text-proxy-muted">{emptyLabel}</span> : null;
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {status && (
        <strong className={cn("font-semibold whitespace-nowrap", domainStatusColors.get(status))}>
          {formatDomainStatus(status)}
        </strong>
      )}
      {status && paused ? " " : null}
      {paused && (
        <strong className="inline-flex items-center rounded border border-border bg-muted px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-warning">
          Paused
        </strong>
      )}
    </span>
  );
}
