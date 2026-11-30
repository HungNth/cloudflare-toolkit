import { browser } from "wxt/browser";

import { domainSortKey, isDomainSort, isThemePreference, themePreferenceKey, type DomainSort, type ThemePreference } from "./preferences";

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
  restoreRevision?: string;
}

interface UnlockSession {
  id: string;
  key: string;
  salt: string;
  pendingKey?: Pick<UnlockSession, "key" | "salt">;
}

interface BackupPayload {
  connections: Credential[];
  theme: ThemePreference;
  domainSort: DomainSort;
}

const vaultKey = "toolkitVault";
const sessionKey = "toolkitUnlock";
const backupFormat = "cloudflare-toolkit-backup";
const backupVersion = 1;
const maxBackupSize = 16 * 1024 * 1024;
export const minVaultPasswordLength = 12;

type StorageChange = { oldValue?: unknown; newValue?: unknown };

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

async function decryptBytes(iv: Uint8Array<ArrayBuffer>, ciphertext: Uint8Array<ArrayBuffer>, key: string): Promise<unknown> {
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv }, await aesKey(key), ciphertext,
  );
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

async function save(vault: Pick<EncryptedVault, "salt" | "restoreRevision">, key: string, credentials: Credential[]) {
  const encrypted = await encrypt(vault.salt, key, credentials);
  if (vault.restoreRevision) encrypted.restoreRevision = vault.restoreRevision;
  await browser.storage.local.set({ [vaultKey]: encrypted });
}

async function decryptVault(vault: EncryptedVault, key: string): Promise<Credential[]> {
  return (await decryptBytes(Uint8Array.fromBase64(vault.iv), Uint8Array.fromBase64(vault.ciphertext), key)) as Credential[];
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

async function session(vault: EncryptedVault | undefined): Promise<UnlockSession | undefined> {
  if (!vault) return;
  const unlock = (await browser.storage.session.get(sessionKey))[sessionKey] as UnlockSession | undefined;
  if (unlock?.salt === vault.salt) return { id: unlock.id, key: unlock.key, salt: unlock.salt };
  if (unlock?.pendingKey?.salt === vault.salt) return { id: unlock.id, ...unlock.pendingKey };
}

async function startSession(salt: string, key: string) {
  await browser.storage.session.set({ [sessionKey]: { id: crypto.randomUUID(), key, salt } });
}

// Serialize vault and session changes across every open Toolkit tab.
function exclusive<T>(action: () => Promise<T>): Promise<T> {
  return navigator.locks.request(vaultKey, action);
}

function effectiveSessionId(vault: EncryptedVault, unlock: UnlockSession) {
  return vault.restoreRevision ? `${unlock.id}:${vault.restoreRevision}` : unlock.id;
}

async function requireUnlockedVault(sessionId: string) {
  const vault = await storedVault();
  const unlock = await session(vault);
  if (!vault || !unlock || effectiveSessionId(vault, unlock) !== sessionId) {
    throw new Error("Unlock the vault to continue.");
  }
  return { vault, unlock };
}

async function requireVault(sessionId: string) {
  const { vault, unlock } = await requireUnlockedVault(sessionId);
  return { vault, unlock, credentials: await decryptVault(vault, unlock.key) };
}

export function readVault(): Promise<VaultState> {
  return exclusive(async () => {
    const vault = await storedVault();
    if (!vault) return { status: "new" };
    const unlock = await session(vault);
    if (!unlock) return { status: "locked" };
    const credentials = await decryptVault(vault, unlock.key);
    return {
      status: "unlocked",
      sessionId: effectiveSessionId(vault, unlock),
      connections: credentials.map(({ id, email, accountToken }) => ({ id, email, accountToken })),
    };
  });
}

export function watchVault(listener: () => void) {
  const onChanged: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
    if (area === "session" && sessionChanged(changes[sessionKey])) listener();
    const change = changes[vaultKey];
    if (area === "local" && change) {
      const previous = change.oldValue as EncryptedVault | undefined;
      const current = change.newValue as EncryptedVault | undefined;
      // Password changes rotate the salt without changing the Connections.
      if (!previous || !current || previous.salt === current.salt || previous.restoreRevision !== current.restoreRevision) {
        listener();
      }
    }
  };
  browser.storage.onChanged.addListener(onChanged);
  return () => browser.storage.onChanged.removeListener(onChanged);
}

function sessionChanged(change?: StorageChange) {
  const previous = change?.oldValue as UnlockSession | undefined;
  const current = change?.newValue as UnlockSession | undefined;
  return previous?.id !== current?.id;
}

export function openVault(password: string, create: boolean) {
  return exclusive(async () => {
    const vault = await storedVault();
    if (create === Boolean(vault)) throw new Error("The vault changed in another tab. Try again.");
    const salt = vault?.salt ?? crypto.getRandomValues(new Uint8Array(16)).toBase64();
    const key = vault ? (await verifyPassword(vault, password)).key : await passwordKey(password, Uint8Array.fromBase64(salt));
    if (await session(vault)) return;
    if (!vault) await save({ salt }, key, []);
    await startSession(salt, key);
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

export async function changeVaultPassword(sessionId: string, currentPassword: string, newPassword: string) {
  if (newPassword.length < minVaultPasswordLength) {
    throw new Error(`Use at least ${minVaultPasswordLength} characters for the new password.`);
  }
  if (newPassword === currentPassword) throw new Error("Choose a different Vault password.");

  return exclusive(async () => {
    const { vault, unlock } = await requireUnlockedVault(sessionId);
    const { credentials } = await verifyPassword(vault, currentPassword);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await passwordKey(newPassword, salt);
    const next = { id: unlock.id, salt: salt.toBase64(), key };
    try {
      // The committed Vault salt selects the active key even if the tab closes between writes.
      await browser.storage.session.set({ [sessionKey]: { ...unlock, pendingKey: { salt: next.salt, key } } });
      try {
        await save({ salt: next.salt, restoreRevision: vault.restoreRevision }, key, credentials);
      } catch (error) {
        await browser.storage.session.set({ [sessionKey]: unlock }).catch(() => {});
        throw error;
      }
    } catch {
      throw new Error("Could not change the Vault password. Try again.");
    }
    await browser.storage.session.set({ [sessionKey]: next }).catch(() => {});
  });
}

function hasFields(value: unknown, ...keys: string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isBackupCredential(value: unknown): value is Credential {
  return hasFields(value, "id", "email", "token", "accountToken") &&
    typeof value.id === "string" && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(value.id) &&
    typeof value.email === "string" && value.email.trim().length > 0 &&
    typeof value.token === "string" && value.token.trim().length > 0 && typeof value.accountToken === "boolean";
}

function backupBytes(value: unknown) {
  if (typeof value !== "string") throw new Error();
  const bytes = Uint8Array.fromBase64(value, { lastChunkHandling: "strict" });
  if (bytes.toBase64() !== value) throw new Error();
  return bytes;
}

async function readBackup(file: File, password: string): Promise<BackupPayload> {
  const invalidFile = "Choose a valid Toolkit backup file.";
  if (!file.size || file.size > maxBackupSize) throw new Error(invalidFile);
  let envelope: unknown;
  try {
    envelope = JSON.parse(await file.text());
  } catch {
    throw new Error(invalidFile);
  }
  if (!hasFields(envelope, "format", "version", "salt", "iv", "ciphertext") || envelope.format !== backupFormat) {
    throw new Error(invalidFile);
  }
  if (envelope.version !== backupVersion) throw new Error("This Toolkit backup version is unsupported.");
  let salt, iv, ciphertext;
  try {
    salt = backupBytes(envelope.salt);
    iv = backupBytes(envelope.iv);
    ciphertext = backupBytes(envelope.ciphertext);
    if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 16) throw new Error();
  } catch {
    throw new Error(invalidFile);
  }
  let payload: unknown;
  try {
    payload = await decryptBytes(iv, ciphertext, await passwordKey(password, salt));
  } catch {
    throw new Error("Could not unlock this backup. Check the backup Vault password or choose another file.");
  }
  if (!hasFields(payload, "connections", "theme", "domainSort") || !Array.isArray(payload.connections) ||
      !payload.connections.every(isBackupCredential) || !isThemePreference(payload.theme) || !isDomainSort(payload.domainSort) ||
      new Set(payload.connections.map(({ id }) => id)).size !== payload.connections.length) {
    throw new Error(invalidFile);
  }
  return { connections: payload.connections, theme: payload.theme, domainSort: payload.domainSort };
}

function saveRestoredVault(vault: EncryptedVault, { theme, domainSort }: BackupPayload) {
  return browser.storage.local.set({ [vaultKey]: vault, [themePreferenceKey]: theme, [domainSortKey]: domainSort });
}

export async function restoreNewVault(file: File, password: string) {
  const backup = await readBackup(file, password);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await passwordKey(password, salt);
  const vault = await encrypt(salt.toBase64(), key, backup.connections);
  return exclusive(async () => {
    if (await storedVault()) throw new Error("The vault changed in another tab. Try again.");
    // The staged session only unlocks the vault once its salt is committed.
    await startSession(vault.salt, key);
    try {
      await saveRestoredVault(vault, backup);
    } catch {
      await browser.storage.session.remove(sessionKey).catch(() => {});
      throw new Error("Could not save the restored Vault. Try again.");
    }
  });
}

export async function previewBackupReplacement(sessionId: string, file: File, password: string) {
  const [backup, { credentials }] = await Promise.all([
    readBackup(file, password),
    exclusive(() => requireVault(sessionId)),
  ]);
  const originalDigest = await connectionsDigest(credentials);

  return {
    existing: credentials.length,
    incoming: backup.connections.length,
    confirm: (password: string) => exclusive(async () => {
      const { vault } = await requireUnlockedVault(sessionId);
      const { key, credentials: savedConnections } = await verifyPassword(vault, password);
      if (await connectionsDigest(savedConnections) !== originalDigest) {
        throw new Error("Connections changed in another tab. Cancel and preview the backup again.");
      }
      const replacement = await encrypt(vault.salt, key, backup.connections);
      // Tie session invalidation to the same commit as the restored data.
      replacement.restoreRevision = crypto.randomUUID();
      try {
        await saveRestoredVault(replacement, backup);
      } catch {
        throw new Error("Could not restore the backup. Try again.");
      }
    }),
  };
}

async function connectionsDigest(credentials: Credential[]) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(credentials)));
  return new Uint8Array(hash).toBase64();
}

export type BackupReplacement = Awaited<ReturnType<typeof previewBackupReplacement>>;

export function lockVault(sessionId: string) {
  return exclusive(async () => {
    const vault = await storedVault();
    const unlock = await session(vault);
    if (vault && unlock && effectiveSessionId(vault, unlock) === sessionId) {
      await browser.storage.session.remove(sessionKey);
    }
  });
}

export function resetVault() {
  return exclusive(async () => {
    if (await session(await storedVault())) throw new Error("Lock the vault before clearing it.");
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
    await save(vault, unlock.key, replaceId
      ? credentials.map((credential) => credential.id === replaceId ? next : credential)
      : [...credentials, next]);
  });
}

export function removeConnection(sessionId: string, connectionId: string) {
  return exclusive(async () => {
    const { vault, unlock, credentials } = await requireVault(sessionId);
    await save(vault, unlock.key, credentials.filter(({ id }) => id !== connectionId));
  });
}

export function accessConnection(sessionId: string, connectionId: string) {
  return <T>(operation: (token: string, signal: AbortSignal) => Promise<T>) =>
    withConnection(sessionId, connectionId, operation);
}

async function withConnection<T>(sessionId: string, connectionId: string, request: (token: string, signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  let activeVault: EncryptedVault | undefined;
  const onChanged: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
    if (area === "session" && sessionChanged(changes[sessionKey])) controller.abort();
    if (area === "local" && changes[vaultKey] && activeVault) {
      const change = changes[vaultKey];
      const previous = change.oldValue as EncryptedVault | undefined;
      const current = change.newValue as EncryptedVault | undefined;
      if (previous?.restoreRevision === activeVault.restoreRevision && current?.restoreRevision !== activeVault.restoreRevision) {
        controller.abort();
      }
    }
  };
  browser.storage.onChanged.addListener(onChanged);
  try {
    // Start the request while holding the lock, then let manual lock proceed during network I/O.
    const { response } = await exclusive(async () => {
      const { vault, credentials } = await requireVault(sessionId);
      activeVault = vault;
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
