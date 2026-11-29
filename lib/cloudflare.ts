const api = "https://api.cloudflare.com/client/v4";

export interface Zone {
  id: string;
  name: string;
  account: { id: string; name: string };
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
    throw new Error("Could not reach Cloudflare. Check your connection and try again.");
  }

  if (!response.ok) throw rejected(response.status, await readEnvelope(response));
  const envelope = await readEnvelope<T>(response);
  if (!envelope?.success) throw rejected(response.status, envelope);
  return envelope;
}

async function readEnvelope<T>(response: Response): Promise<CloudflareResponse<T> | null> {
  return (await response.json().catch(() => null)) as CloudflareResponse<T> | null;
}

function rejected(status: number, envelope: CloudflareResponse<unknown> | null) {
  const codes = Array.isArray(envelope?.errors) ? envelope.errors.map((error) => error?.code) : [];
  if (status === 401 || status === 403 || codes.some((code) => [6003, 6111, 10000, 9109].includes(code))) {
    return new Error("Cloudflare denied access. Check the token and its permissions.");
  }
  if (status === 429) return new Error("Cloudflare rate limit reached. Try again shortly.");
  const code = codes[0];
  return new Error(`Cloudflare rejected the request (${status}${Number.isInteger(code) ? `, code ${code}` : ""}).`);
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
