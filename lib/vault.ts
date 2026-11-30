import { browser } from "wxt/browser";

import { domainSortKey, isDomainSort } from "./preferences";
import { isThemePreference, themePreferenceKey } from "./theme";

interface Credential {
  id: string;
  email: string;
  token: string;
  accountToken?: boolean;
}

export type Connection = Pick<Credential, "id" | "email" | "accountToken">;

interface EncryptedVault {
  salt: string;
  iv: string;
  ciphertext: string;
}

interface UnlockSession {
  id: string;
  key: string;
}

const vaultKey = "toolkitVault";
const sessionKey = "toolkitUnlock";
const backupFormat = "cloudflare-toolkit-backup";
const backupVersion = 1;

export type VaultState =
  | { status: "new" | "locked" }
  | { status: "unlocked"; sessionId: string; connections: Connection[] };

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600_000 }, material, 256,
  );
  return new Uint8Array(bits).toBase64();
}

function aesKey(key: string) {
  return crypto.subtle.importKey("raw", Uint8Array.fromBase64(key), "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encrypt(salt: string, key: string, value: unknown): Promise<EncryptedVault> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await aesKey(key),
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return { salt, iv: iv.toBase64(), ciphertext: new Uint8Array(ciphertext).toBase64() };
}

async function decrypt(encrypted: EncryptedVault, key: string): Promise<unknown> {
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Uint8Array.fromBase64(encrypted.iv) },
    await aesKey(key),
    Uint8Array.fromBase64(encrypted.ciphertext),
  );
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function save(salt: string, key: string, credentials: Credential[]) {
  await browser.storage.local.set({ [vaultKey]: await encrypt(salt, key, credentials) });
}

async function decryptVault(vault: EncryptedVault, key: string): Promise<Credential[]> {
  return (await decrypt(vault, key)) as Credential[];
}

async function verifyPassword(vault: EncryptedVault, password: string) {
  const key = await passwordKey(password, Uint8Array.fromBase64(vault.salt));
  try {
    return { key, credentials: await decryptVault(vault, key) };
  } catch {
    throw new Error("Incorrect vault password.");
  }
}

async function storedVault(): Promise<EncryptedVault | undefined> {
  return (await browser.storage.local.get(vaultKey))[vaultKey] as EncryptedVault | undefined;
}

async function session(): Promise<UnlockSession | undefined> {
  return (await browser.storage.session.get(sessionKey))[sessionKey] as UnlockSession | undefined;
}

// Serialize vault and session changes across every open Toolkit tab.
function exclusive<T>(action: () => Promise<T>): Promise<T> {
  return navigator.locks.request(vaultKey, action);
}

async function requireUnlockedVault(sessionId: string) {
  const [vault, unlock] = await Promise.all([storedVault(), session()]);
  if (!vault || unlock?.id !== sessionId) throw new Error("Unlock the vault to continue.");
  return { vault, unlock };
}

async function requireVault(sessionId: string) {
  const { vault, unlock } = await requireUnlockedVault(sessionId);
  return { vault, unlock, credentials: await decryptVault(vault, unlock.key) };
}

export function readVault(): Promise<VaultState> {
  return exclusive(async () => {
    const [vault, unlock] = await Promise.all([storedVault(), session()]);
    if (!vault) return { status: "new" };
    if (!unlock) return { status: "locked" };
    const credentials = await decryptVault(vault, unlock.key);
    return {
      status: "unlocked",
      sessionId: unlock.id,
      connections: credentials.map(({ id, email, accountToken }) => ({ id, email, accountToken })),
    };
  });
}

export function watchVault(listener: () => void) {
  const onChanged: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
    if ((area === "session" && changes[sessionKey]) || (area === "local" && changes[vaultKey])) {
      listener();
    }
  };
  browser.storage.onChanged.addListener(onChanged);
  return () => browser.storage.onChanged.removeListener(onChanged);
}

export function openVault(password: string, create: boolean) {
  return exclusive(async () => {
    const vault = await storedVault();
    if (create === Boolean(vault)) throw new Error("The vault changed in another tab. Try again.");
    let key: string;
    if (vault) {
      ({ key } = await verifyPassword(vault, password));
      if (await session()) return;
    } else {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      key = await passwordKey(password, salt);
      await save(salt.toBase64(), key, []);
    }
    await browser.storage.session.set({ [sessionKey]: { id: crypto.randomUUID(), key } });
  });
}

export function exportBackup(sessionId: string, password: string): Promise<string> {
  return exclusive(async () => {
    const { vault } = await requireUnlockedVault(sessionId);
    const { credentials } = await verifyPassword(vault, password);
    const saved = await browser.storage.local.get([themePreferenceKey, domainSortKey]);
    const theme = saved[themePreferenceKey];
    const domainSort = saved[domainSortKey];
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await passwordKey(password, salt);
    const encrypted = await encrypt(salt.toBase64(), key, {
      connections: credentials.map(({ id, email, token, accountToken }) => ({ id, email, token, accountToken: accountToken === true })),
      theme: isThemePreference(theme) ? theme : "system",
      domainSort: isDomainSort(domainSort) ? domainSort : "name",
    });
    return JSON.stringify({ format: backupFormat, version: backupVersion, ...encrypted });
  });
}

export function lockVault(sessionId: string) {
  return exclusive(async () => {
    if ((await session())?.id === sessionId) await browser.storage.session.remove(sessionKey);
  });
}

export function resetVault() {
  return exclusive(async () => {
    if (await session()) throw new Error("Lock the vault before clearing it.");
    await browser.storage.local.remove(vaultKey);
  });
}

export function storeConnection(sessionId: string, credential: Omit<Credential, "id">, replaceId?: string) {
  return exclusive(async () => {
    const { vault, unlock, credentials } = await requireVault(sessionId);
    if (replaceId && !credentials.some(({ id }) => id === replaceId)) {
      throw new Error("This connection changed in another tab.");
    }
    const next = { ...credential, id: crypto.randomUUID() };
    await save(vault.salt, unlock.key, replaceId
      ? credentials.map((credential) => credential.id === replaceId ? next : credential)
      : [...credentials, next]);
  });
}

export function removeConnection(sessionId: string, connectionId: string) {
  return exclusive(async () => {
    const { vault, unlock, credentials } = await requireVault(sessionId);
    await save(vault.salt, unlock.key, credentials.filter(({ id }) => id !== connectionId));
  });
}

export function accessConnection(sessionId: string, connectionId: string) {
  return <T>(operation: (token: string, signal: AbortSignal) => Promise<T>) =>
    withConnection(sessionId, connectionId, operation);
}

async function withConnection<T>(sessionId: string, connectionId: string, request: (token: string, signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const onChanged: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
    if (area === "session" && changes[sessionKey]) controller.abort();
  };
  browser.storage.onChanged.addListener(onChanged);
  try {
    // Start the request while holding the lock, then let manual lock proceed during network I/O.
    const { response } = await exclusive(async () => {
      const { credentials } = await requireVault(sessionId);
      const credential = credentials.find(({ id }) => id === connectionId);
      if (!credential) throw new Error("This connection changed. Select a connection again.");
      const response = request(credential.token, controller.signal);
      void response.catch(() => {});
      return { response };
    });
    return await response;
  } finally {
    browser.storage.onChanged.removeListener(onChanged);
  }
}
