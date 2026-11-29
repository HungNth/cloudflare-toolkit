const api = "https://api.cloudflare.com/client/v4";

export interface Zone {
  id: string;
  name: string;
  account: { id: string; name: string };
  status?: string;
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

export interface RecordFields {
  type: EditableType;
  name: string;
  content: string;
  ttl: number;
  proxied?: boolean;
  priority?: number;
}

export type CloudflareAccess = <T>(operation: (token: string, signal: AbortSignal) => Promise<T>) => Promise<T>;

interface CloudflareResponse<T> {
  success: boolean;
  result: T;
  errors?: { code: number }[];
  result_info?: { total_pages?: number; total_count?: number; per_page?: number };
}

class CloudflareError extends Error {
  constructor(message: string, readonly status?: number, readonly codes: number[] = []) {
    super(message);
  }
}

export class ZoneCreationUnconfirmed extends Error {
  constructor() {
    super("Cloudflare did not confirm creation. Refresh domains before retrying.");
  }
}

async function request<T>(path: string, token: string, signal: AbortSignal, method = "GET", body?: object) {
  let response: Response;
  try {
    response = await fetch(api + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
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
  const envelope = await readEnvelope<T>(response);
  if (!envelope?.success) throw rejected(response.status, envelope);
  return envelope;
}

async function readEnvelope<T>(response: Response): Promise<CloudflareResponse<T> | null> {
  return (await response.json().catch(() => null)) as CloudflareResponse<T> | null;
}

function deniedAccess(status: number | undefined, codes: number[]) {
  return status === 401 || status === 403 || codes.some((code) => [6003, 6111, 10000, 9109].includes(code));
}

function rejected(status: number, envelope: CloudflareResponse<unknown> | null) {
  const codes = Array.isArray(envelope?.errors) ? envelope.errors.map((error) => error?.code).filter(Number.isInteger) : [];
  if (deniedAccess(status, codes)) {
    return new CloudflareError("Cloudflare denied access. Check the token and its permissions.", status, codes);
  }
  if (status === 429) return new CloudflareError("Cloudflare rate limit reached. Try again shortly.", status, codes);
  const code = codes[0];
  return new CloudflareError(`Cloudflare rejected the request (${status}${Number.isInteger(code) ? `, code ${code}` : ""}).`, status, codes);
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
      if (status === undefined || status === 408 || status >= 500 ||
          (status >= 200 && status < 300 && !codes.length)) {
        throw new ZoneCreationUnconfirmed();
      }
    }
    throw error;
  }
}

function recordsPath(zoneId: string) {
  return `/zones/${encodeURIComponent(zoneId)}/dns_records`;
}

export function listRecords(zoneId: string, access: CloudflareAccess) {
  return list<DnsRecord>(recordsPath(zoneId), access);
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
    throw new Error("Cloudflare did not return the saved record. Reopen this domain before retrying.");
  }
  return result;
}

export async function deleteRecord(zoneId: string, access: CloudflareAccess, recordId: string) {
  await access((token, signal) =>
    request(`${recordsPath(zoneId)}/${encodeURIComponent(recordId)}`, token, signal, "DELETE"),
  );
}
