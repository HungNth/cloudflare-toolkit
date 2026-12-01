const api = "https://api.cloudflare.com/client/v4";

export interface Zone {
  id: string;
  name: string;
  account: { id: string; name: string };
  status?: string;
  paused?: boolean;
  type?: string;
  name_servers?: string[];
}

export interface DnsRecord {
  id: string;
  type: string;
  name: string;
  content?: string;
  data?: object;
  ttl: number;
  proxied?: boolean;
  proxiable?: boolean;
  priority?: number;
}

export const editableTypes = ["A", "AAAA", "CNAME", "MX", "TXT"] as const;
export type EditableType = (typeof editableTypes)[number];

export function supportsProxy(type: string) {
  return type === "A" || type === "AAAA" || type === "CNAME";
}

export interface RecordFields {
  type: EditableType;
  name: string;
  content: string;
  ttl: number;
  proxied?: boolean;
  priority?: number;
}

export interface DnsBatchPatch {
  id: string;
  proxied: boolean;
  ttl?: number;
}

export type CloudflareAccess = <T>(operation: (token: string, signal: AbortSignal) => Promise<T>) => Promise<T>;

type CloudflareDiagnostic = { code: number; message?: string };

interface CloudflareResponse<T> {
  success: boolean;
  result: T;
  errors?: CloudflareDiagnostic[];
  messages?: CloudflareDiagnostic[];
  result_info?: { total_pages?: number; total_count?: number; per_page?: number };
}

class CloudflareError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly codes: number[] = [],
    readonly messages: string[] = [],
  ) {
    super(message);
  }
}

export class ZoneCreationUnconfirmed extends Error {
  constructor() {
    super("Cloudflare did not confirm creation. Refresh domains before retrying.");
  }
}

export class ZoneMutationUnconfirmed extends Error {}

export class DnsBatchUnconfirmed extends Error {
  constructor() {
    super("Cloudflare did not confirm the bulk DNS change. Reload DNS records before retrying.");
  }
}

export class DnsImportUnconfirmed extends Error {
  constructor() {
    super("Cloudflare did not confirm the import. Reload DNS records before retrying.");
  }
}

export class DnsRecordUnconfirmed extends Error {
  constructor() {
    super("Cloudflare did not return the saved record. Reopen this domain before retrying.");
  }
}

async function fetchCloudflare(path: string, token: string, signal: AbortSignal, init: RequestInit) {
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    response = await fetch(api + path, {
      ...init,
      headers,
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    if (signal.aborted) throw new Error("Unlock the vault to continue.");
    throw new CloudflareError("Could not reach Cloudflare. Check your connection and try again.");
  }

  if (!response.ok) throw rejected(response.status, await readEnvelope(response));
  return response;
}

async function request<T>(path: string, token: string, signal: AbortSignal, method = "GET", body?: object) {
  const multipart = body instanceof FormData;
  const response = await fetchCloudflare(path, token, signal, {
    method,
    headers: body && !multipart ? { "Content-Type": "application/json" } : undefined,
    body: multipart ? body : body && JSON.stringify(body),
  });
  const envelope = await readEnvelope<T>(response);
  if (!envelope?.success) throw rejected(response.status, envelope);
  return envelope;
}

async function readEnvelope<T>(response: Response): Promise<CloudflareResponse<T> | null> {
  return (await response.json().catch(() => null)) as CloudflareResponse<T> | null;
}

function transientHttpFailure(status: number | undefined) {
  return status === 408 || status === 429 || (status !== undefined && status >= 500);
}

function tokenRejected(status: number | undefined, codes: number[]) {
  return !transientHttpFailure(status) && (status === 401 || codes.some((code) => [6003, 6111, 9109].includes(code)));
}

function deniedAccess(status: number | undefined, codes: number[]) {
  return !transientHttpFailure(status) && (tokenRejected(status, codes) || status === 403 || codes.includes(10000));
}

export function isCloudflareAccessDenied(error: unknown) {
  return error instanceof CloudflareError && deniedAccess(error.status, error.codes);
}

export function isCloudflareZoneUnavailable(error: unknown) {
  return (
    isCloudflareAccessDenied(error) ||
    (error instanceof CloudflareError && (error.status === 404 || error.codes.includes(7003) || error.codes.includes(1001)))
  );
}

export function isCloudflareTokenRejected(error: unknown) {
  return error instanceof CloudflareError && tokenRejected(error.status, error.codes);
}

export function isCloudflareWriteUnconfirmed(error: unknown) {
  return (
    error instanceof ZoneMutationUnconfirmed ||
    error instanceof DnsBatchUnconfirmed ||
    error instanceof DnsImportUnconfirmed ||
    error instanceof DnsRecordUnconfirmed ||
    (error instanceof CloudflareError && isUnconfirmed(error.status, error.codes))
  );
}

function diagnosticMessages(diagnostics?: CloudflareDiagnostic[]) {
  return Array.isArray(diagnostics)
    ? diagnostics.map((item) => (typeof item?.message === "string" ? item.message : "")).filter(Boolean)
    : [];
}

function rejected(status: number, envelope: CloudflareResponse<unknown> | null) {
  const errors = Array.isArray(envelope?.errors) ? envelope.errors : [];
  const codes = errors.map((error) => error?.code).filter(Number.isInteger);
  const messages = diagnosticMessages(errors);
  if (deniedAccess(status, codes)) {
    return new CloudflareError("Cloudflare denied access. Check the token and its permissions.", status, codes, messages);
  }
  if (status === 429) return new CloudflareError("Cloudflare rate limit reached. Try again shortly.", status, codes, messages);
  const code = codes[0];
  return new CloudflareError(
    `Cloudflare rejected the request (${status}${Number.isInteger(code) ? `, code ${code}` : ""}).`,
    status,
    codes,
    messages,
  );
}

async function list<T extends { id: string }>(path: string, access: CloudflareAccess): Promise<T[]> {
  const rows = new Map<string, T>();
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    // Check the active connection for each page and avoid bursting the API rate limit.
    const { result, result_info: info } = await access((token, signal) =>
      request<T[]>(`${path}?page=${page}`, token, signal),
    );
    if (!Array.isArray(result)) throw new Error("Cloudflare returned an invalid list.");
    for (const row of result) rows.set(row.id, row);
    pages = info?.total_pages ?? (info?.per_page && info.total_count != null
      ? Math.ceil(info.total_count / info.per_page)
      : page);
    if (!Number.isSafeInteger(pages) || pages < 0) throw new Error("Cloudflare returned invalid pagination.");
  }
  return [...rows.values()];
}

export function listZones(access: CloudflareAccess) {
  return list<Zone>("/zones", access);
}

export async function getZone(zoneId: string, access: CloudflareAccess): Promise<Zone> {
  const { result } = await access((token, signal) =>
    request<Zone>(`/zones/${encodeURIComponent(zoneId)}`, token, signal),
  );
  if (!result || result.id !== zoneId || typeof result.name !== "string" || typeof result.account?.id !== "string") {
    throw new Error("Cloudflare returned an invalid domain.");
  }
  return result;
}

export async function setZonePaused(zoneId: string, paused: boolean, access: CloudflareAccess) {
  const { result } = await access((token, signal) =>
    request<Zone>(`/zones/${encodeURIComponent(zoneId)}`, token, signal, "PATCH", { paused }),
  );
  if (result?.id !== zoneId || result.paused !== paused) throw new ZoneMutationUnconfirmed();
}

async function verifyAccountToken(accountId: string, access: CloudflareAccess) {
  if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error("Enter the 32-character Account ID from Cloudflare.");
  const invalid = new Error("Cloudflare could not verify this Account API Token. Check the Account ID and token.");
  try {
    const { result } = await access((token, signal) =>
      request<{ status: string }>(`/accounts/${accountId}/tokens/verify`, token, signal),
    );
    if (result?.status !== "active") throw invalid;
  } catch (error) {
    if (error instanceof CloudflareError &&
        (deniedAccess(error.status, error.codes) || error.status === 400 || error.status === 404)) throw invalid;
    throw error;
  }
}

async function zoneName(domain: string) {
  const invalid = new Error("Enter an apex domain such as example.com.");
  if (!domain || /[/\\:@?#%\s]/.test(domain)) throw invalid;
  let name: string;
  try {
    name = new URL(`https://${domain}`).hostname.replace(/\.$/, "");
  } catch {
    throw invalid;
  }
  const { getDomain } = await import("tldts");
  if (name.length > 253 || getDomain(name, { allowPrivateDomains: true }) !== name ||
      name.split(".").some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw invalid;
  return name;
}

function isUnconfirmed(status: number | undefined, codes: number[]) {
  return status === undefined || status === 408 || status >= 500 || (status >= 200 && status < 300 && !codes.length);
}

export async function createZone(domain: string, accountId: string, access: CloudflareAccess) {
  const name = await zoneName(domain);
  await verifyAccountToken(accountId, access);
  try {
    const { result } = await access((token, signal) => request<Zone>(
      "/zones", token, signal, "POST", { account: { id: accountId }, name, type: "full" },
    ));
    if (typeof result?.id !== "string" || !result.id || result.name !== name || result.account?.id !== accountId ||
        typeof result.status !== "string" || (result.type && result.type !== "full") ||
        !Array.isArray(result.name_servers) || !result.name_servers.length ||
        result.name_servers.some((nameserver) => typeof nameserver !== "string" || !nameserver)) {
      throw new ZoneCreationUnconfirmed();
    }
    return { ...result, type: "full" };
  } catch (error) {
    if (error instanceof CloudflareError) {
      const { status, codes } = error;
      if (status === 409 || codes.includes(1061)) {
        throw new Error("This domain already exists in Cloudflare. Refresh domains to find it.");
      }
      if (isUnconfirmed(status, codes)) {
        throw new ZoneCreationUnconfirmed();
      }
    }
    throw error;
  }
}

function recordsPath(zoneId: string) {
  return `/zones/${encodeURIComponent(zoneId)}/dns_records`;
}

export async function deleteZone(zoneId: string, access: CloudflareAccess) {
  const { result } = await access((token, signal) =>
    request<{ id: string }>(`/zones/${encodeURIComponent(zoneId)}`, token, signal, "DELETE"),
  );
  if (result?.id !== zoneId) throw new ZoneMutationUnconfirmed();
}

export async function zoneHasRecords(zoneId: string, access: CloudflareAccess) {
  const { result } = await access((token, signal) =>
    request<DnsRecord[]>(`${recordsPath(zoneId)}?per_page=1`, token, signal),
  );
  if (!Array.isArray(result)) throw new Error("Cloudflare returned an invalid DNS record list.");
  return result.length > 0;
}

export function listRecords(zoneId: string, access: CloudflareAccess) {
  return list<DnsRecord>(recordsPath(zoneId), access);
}

function zoneFileError(error: unknown) {
  if (error instanceof CloudflareError) {
    const { status, codes, messages } = error;
    if (messages.length && status !== 429 && !deniedAccess(status, codes) && !isUnconfirmed(status, codes)) {
      return new Error(`${error.message} ${messages.join(" ")}`);
    }
  }
  return error;
}

export async function importRecords(zoneId: string, access: CloudflareAccess, file: File, proxied: boolean) {
  if (!file.size) throw new Error("Choose a BIND zone file with DNS records.");
  if (file.size > 256 * 1024) throw new Error("Choose a BIND zone file no larger than 256 KiB.");

  const body = new FormData();
  body.set("file", file);
  body.set("proxied", String(proxied));
  try {
    const { result, errors, messages } = await access((token, signal) => request<{ recs_added?: number; total_records_parsed?: number }>(
      `${recordsPath(zoneId)}/import`, token, signal, "POST", body,
    ));
    return { result, errors: diagnosticMessages(errors), messages: diagnosticMessages(messages) };
  } catch (error) {
    if (error instanceof CloudflareError && isUnconfirmed(error.status, error.codes)) {
      throw new DnsImportUnconfirmed();
    }
    throw zoneFileError(error);
  }
}

export async function exportRecords(zoneId: string, access: CloudflareAccess) {
  try {
    return await access(async (token, signal) => {
      const response = await fetchCloudflare(`${recordsPath(zoneId)}/export`, token, signal, {
        headers: { Accept: "text/plain" },
      });
      if (response.headers.get("content-type")?.startsWith("application/json")) {
        throw rejected(response.status, await readEnvelope(response));
      }
      return response.blob();
    });
  } catch (error) {
    throw zoneFileError(error);
  }
}

export async function saveRecord(zoneId: string, access: CloudflareAccess, fields: Partial<RecordFields>, recordId?: string) {
  const path = recordsPath(zoneId);
  const { result } = await access((token, signal) => request<DnsRecord>(
    recordId ? `${path}/${encodeURIComponent(recordId)}` : path,
    token,
    signal,
    recordId ? "PATCH" : "POST",
    fields,
  ));
  if (!result || typeof result.id !== "string" || (recordId && recordId !== result.id)) {
    throw new DnsRecordUnconfirmed();
  }
  return result;
}

export async function deleteRecord(zoneId: string, access: CloudflareAccess, recordId: string) {
  await access((token, signal) =>
    request(`${recordsPath(zoneId)}/${encodeURIComponent(recordId)}`, token, signal, "DELETE"),
  );
}

function isPlanLimit(status: number | undefined, codes: number[], messages: string[]) {
  if (status === 413 || codes.includes(81045)) return true;
  if (status == null || status < 400 || status >= 500 || status === 401 || status === 403 || status === 429) {
    return false;
  }
  return messages.some((message) =>
    /\b(plan|batch|quota)\b.*\b(limit|exceed\w*|max\w*|too many)\b|\b(limit|exceed\w*|max\w*|too many)\b.*\b(plan|batch|quota|records?)\b/i.test(message),
  );
}

function sameRecordIds(expectedIds: string[], actualIds: unknown[]) {
  if (actualIds.length !== expectedIds.length) return false;
  const expected = new Set(expectedIds);
  return actualIds.every((id) => typeof id === "string" && expected.has(id)) && new Set(actualIds).size === expected.size;
}

async function batchRecords<T>(
  zoneId: string,
  access: CloudflareAccess,
  body: { patches: DnsBatchPatch[] } | { deletes: { id: string }[] },
) {
  try {
    const { result } = await access((token, signal) =>
      request<T>(`${recordsPath(zoneId)}/batch`, token, signal, "POST", body),
    );
    return result;
  } catch (error) {
    if (error instanceof CloudflareError) {
      const { status, codes, messages } = error;
      if (isPlanLimit(status, codes, messages)) {
        throw new Error("This selection exceeds your Cloudflare plan's batch limit. Select fewer records and try again.");
      }
      if (isUnconfirmed(status, codes)) {
        throw new DnsBatchUnconfirmed();
      }
    }
    throw error;
  }
}

export async function patchRecordsBatch(zoneId: string, access: CloudflareAccess, patches: DnsBatchPatch[]) {
  const result = await batchRecords<{ patches?: DnsRecord[] }>(zoneId, access, { patches });
  const updated = result?.patches;
  if (!Array.isArray(updated) ||
      updated.some((record) =>
        !record || typeof record.id !== "string" || typeof record.type !== "string" ||
        typeof record.name !== "string" || typeof record.ttl !== "number") ||
      !sameRecordIds(patches.map(({ id }) => id), updated.map(({ id }) => id))) {
    throw new DnsBatchUnconfirmed();
  }
  return updated;
}

export async function deleteRecordsBatch(zoneId: string, access: CloudflareAccess, recordIds: string[]) {
  const result = await batchRecords<{ deletes?: { id?: string }[] }>(zoneId, access, {
    deletes: recordIds.map((id) => ({ id })),
  });
  const deleted = result?.deletes;
  if (!Array.isArray(deleted) || !sameRecordIds(recordIds, deleted.map((item) => item?.id))) {
    throw new DnsBatchUnconfirmed();
  }
  return deleted.map((item) => item.id as string);
}
