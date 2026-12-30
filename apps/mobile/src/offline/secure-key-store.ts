import { getRandomBytesAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";

/**
 * Key custody only. This is not an encrypted database, trusted clock, scope
 * authorization, or a way to persist agenda data. A vault handle must be an
 * opaque, installation-local identifier, never an account or owner identifier.
 */
const prefix = "agenda.offline.key.";
const handlePattern = /^[a-f0-9]{32}$/;
const keyPattern = /^[a-f0-9]{64}$/;
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  requireAuthentication: true,
};
const operations = new Map<string, Promise<void>>();

function name(handle: string): string {
  if (!handlePattern.test(handle))
    throw new TypeError("Invalid opaque vault handle");
  return prefix + handle;
}

/** Serializes key operations for a handle within this JS runtime. */
async function serialized<T>(
  handle: string,
  action: () => Promise<T>,
): Promise<T> {
  const prior = operations.get(handle) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prior.catch(() => {}).then(() => current);
  operations.set(handle, tail);
  await prior.catch(() => {});
  try {
    return await action();
  } finally {
    release();
    if (operations.get(handle) === tail) operations.delete(handle);
  }
}

async function randomKey(): Promise<string> {
  const bytes = await getRandomBytesAsync(32);
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length !== 32)
      throw new Error("Secure random source unavailable");
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
  } finally {
    bytes.fill(0);
  }
}

/**
 * Never silently replace a missing key for an existing vault: the caller must
 * establish that the vault is new before requesting provisioning. Serializing
 * here does not replace native cross-process exclusion or durable vault setup.
 */
export async function provisionOfflineKey(handle: string): Promise<void> {
  const keyName = name(handle);
  await serialized(handle, async () => {
    const existing = await SecureStore.getItemAsync(keyName, options);
    if (existing !== null) throw new Error("Vault key already exists");
    await SecureStore.setItemAsync(keyName, await randomKey(), options);
  });
}

/** The native secure store requires device authentication for this operation. */
export async function readOfflineKey(handle: string): Promise<string | null> {
  const keyName = name(handle);
  return serialized(handle, async () => {
    const value = await SecureStore.getItemAsync(keyName, options);
    if (value === null) return null;
    if (!keyPattern.test(value)) throw new Error("Vault key unavailable");
    return value;
  });
}

/** Must be paired with durable, retryable cleanup of every encrypted file. */
export async function deleteOfflineKey(handle: string): Promise<void> {
  const keyName = name(handle);
  await serialized(handle, () => SecureStore.deleteItemAsync(keyName, options));
}
