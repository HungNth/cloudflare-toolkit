import type { DnsRecord } from "@/lib/cloudflare";

export const dnsRecordCacheTtlMs = 60_000;

const invalidationChannelName = "cloudflare-toolkit-dns-records";

interface CacheEntry {
  zoneId: string;
  connectionId: string;
  records: DnsRecord[];
  loadedAt: number;
}

export interface ReadToken {
  zoneId: string;
  connectionId: string;
  zoneGeneration: number;
  entryGeneration: number;
  connectionGeneration: number;
}

export interface DnsRecordCache {
  get(zoneId: string, connectionId: string): DnsRecord[] | undefined;
  beginRead(zoneId: string, connectionId: string): ReadToken;
  commitRead(token: ReadToken, records: DnsRecord[]): boolean;
  applyConfirmedWrite(zoneId: string, connectionId: string, update: (records: DnsRecord[]) => DnsRecord[]): void;
  invalidateZone(zoneId: string, broadcast?: boolean): void;
  removeZone(zoneId: string): void;
  onZoneRemoved(listener: (zoneId: string) => void): () => void;
  discardEntry(zoneId: string, connectionId: string): void;
  discardConnection(connectionId: string): void;
  retainConnections(connectionIds: string[]): void;
  retainZonesForConnection(connectionId: string, zoneIds: string[]): void;
  dispose(): void;
}

function entryKey(zoneId: string, connectionId: string) {
  return `${zoneId}:${connectionId}`;
}

function bump(generations: Map<string, number>, key: string) {
  generations.set(key, (generations.get(key) ?? 0) + 1);
}

function isFresh(loadedAt: number, now = Date.now()) {
  const age = now - loadedAt;
  return age >= 0 && age < dnsRecordCacheTtlMs;
}

export function createDnsRecordCache(): DnsRecordCache {
  const entries = new Map<string, CacheEntry>();
  const zoneGenerations = new Map<string, number>();
  const entryGenerations = new Map<string, number>();
  const connectionGenerations = new Map<string, number>();
  let activeConnections: Set<string> | undefined;
  let disposed = false;
  const removalListeners = new Set<(zoneId: string) => void>();

  function removeZone(zoneId: string) {
    invalidateZone(zoneId);
    for (const listener of removalListeners) listener(zoneId);
  }

  function invalidateZone(zoneId: string, broadcast = false) {
    bump(zoneGenerations, zoneId);
    for (const [key, entry] of entries) {
      if (entry.zoneId === zoneId) entries.delete(key);
    }
    if (broadcast) notifyZoneChanged(zoneId);
  }

  let channel: BroadcastChannel | undefined;
  try {
    if (typeof BroadcastChannel === "function") {
      channel = new BroadcastChannel(invalidationChannelName);
      channel.addEventListener("message", (event: MessageEvent<unknown>) => {
        if (disposed) return;
        const data = event.data as { type?: unknown; zoneId?: unknown } | null;
        if (typeof data?.zoneId !== "string" || !data.zoneId) return;
        if (data.type === "zone-changed") invalidateZone(data.zoneId);
        if (data.type === "zone-removed") removeZone(data.zoneId);
      });
    }
  } catch {
    channel = undefined;
  }

  function notifyZoneChanged(zoneId: string, type = "zone-changed") {
    if (disposed || !channel) return;
    try {
      channel.postMessage({ type, zoneId });
    } catch {
      // Ignore closed channel errors during teardown.
    }
  }

  function discardEntry(zoneId: string, connectionId: string) {
    const key = entryKey(zoneId, connectionId);
    entries.delete(key);
    bump(entryGenerations, key);
  }

  function discardConnection(connectionId: string) {
    bump(connectionGenerations, connectionId);
    for (const [key, entry] of entries) {
      if (entry.connectionId === connectionId) entries.delete(key);
    }
  }

  return {
    get(zoneId, connectionId) {
      if (disposed) return undefined;
      const key = entryKey(zoneId, connectionId);
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (!isFresh(entry.loadedAt)) {
        entries.delete(key);
        return undefined;
      }
      return [...entry.records];
    },

    beginRead(zoneId, connectionId) {
      return {
        zoneId,
        connectionId,
        zoneGeneration: zoneGenerations.get(zoneId) ?? 0,
        entryGeneration: entryGenerations.get(entryKey(zoneId, connectionId)) ?? 0,
        connectionGeneration: connectionGenerations.get(connectionId) ?? 0,
      };
    },

    commitRead(token, records) {
      if (disposed) return false;
      if (activeConnections && !activeConnections.has(token.connectionId)) return false;
      const key = entryKey(token.zoneId, token.connectionId);
      if (
        (zoneGenerations.get(token.zoneId) ?? 0) !== token.zoneGeneration ||
        (entryGenerations.get(key) ?? 0) !== token.entryGeneration ||
        (connectionGenerations.get(token.connectionId) ?? 0) !== token.connectionGeneration
      ) {
        return false;
      }
      entries.set(key, {
        zoneId: token.zoneId,
        connectionId: token.connectionId,
        records: [...records],
        loadedAt: Date.now(),
      });
      return true;
    },

    applyConfirmedWrite(zoneId, connectionId, update) {
      bump(zoneGenerations, zoneId);
      const key = entryKey(zoneId, connectionId);
      const now = Date.now();
      for (const [candidateKey, entry] of entries) {
        if (entry.zoneId !== zoneId) continue;
        if (candidateKey === key) {
          if (isFresh(entry.loadedAt, now)) entry.records = [...update([...entry.records])];
          else entries.delete(key);
        } else {
          entries.delete(candidateKey);
        }
      }
      notifyZoneChanged(zoneId);
    },

    invalidateZone,
    removeZone(zoneId) {
      removeZone(zoneId);
      notifyZoneChanged(zoneId, "zone-removed");
    },
    onZoneRemoved(listener) {
      removalListeners.add(listener);
      return () => { removalListeners.delete(listener); };
    },
    discardEntry,
    discardConnection,

    retainConnections(connectionIds) {
      const next = new Set(connectionIds);
      if (activeConnections) {
        for (const id of activeConnections) {
          if (!next.has(id)) discardConnection(id);
        }
      }
      for (const entry of [...entries.values()]) {
        if (!next.has(entry.connectionId)) discardConnection(entry.connectionId);
      }
      activeConnections = next;
    },

    retainZonesForConnection(connectionId, zoneIds) {
      const allowed = new Set(zoneIds);
      for (const [key, entry] of entries) {
        if (entry.connectionId === connectionId && !allowed.has(entry.zoneId)) {
          entries.delete(key);
          bump(entryGenerations, key);
        }
      }
    },

    dispose() {
      disposed = true;
      entries.clear();
      try {
        channel?.close();
      } catch {
        // Ignore channel close failures.
      }
      channel = undefined;
    },
  };
}
