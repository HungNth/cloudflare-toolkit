import { browser } from "wxt/browser";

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

async function save(salt: string, key: string, credentials: Credential[]) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await aesKey(key),
    new TextEncoder().encode(JSON.stringify(credentials)),
  );
  await browser.storage.local.set({
    [vaultKey]: { salt, iv: iv.toBase64(), ciphertext: new Uint8Array(ciphertext).toBase64() },
  });
}

async function decrypt(vault: EncryptedVault, key: string): Promise<Credential[]> {
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Uint8Array.fromBase64(vault.iv) },
    await aesKey(key),
    Uint8Array.fromBase64(vault.ciphertext),
  );
  return JSON.parse(new TextDecoder().decode(bytes));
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

async function requireVault(sessionId: string) {
  const [vault, unlock] = await Promise.all([storedVault(), session()]);
  if (!vault || unlock?.id !== sessionId) throw new Error("Unlock the vault to continue.");
  return { vault, unlock, credentials: await decrypt(vault, unlock.key) };
}

export function readVault(): Promise<VaultState> {
  return exclusive(async () => {
    const [vault, unlock] = await Promise.all([storedVault(), session()]);
    if (!vault) return { status: "new" };
    if (!unlock) return { status: "locked" };
    const credentials = await decrypt(vault, unlock.key);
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
    const salt = vault ? Uint8Array.fromBase64(vault.salt) : crypto.getRandomValues(new Uint8Array(16));
    const key = await passwordKey(password, salt);
    if (vault) {
      try {
        await decrypt(vault, key);
      } catch {
        throw new Error("Incorrect vault password.");
      }
      if (await session()) return;
    } else {
      await save(salt.toBase64(), key, []);
    }
    await browser.storage.session.set({ [sessionKey]: { id: crypto.randomUUID(), key } });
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
