import * as SecureStore from "expo-secure-store";
import type { PurgeLedger } from "./purge-candidate";

type Entry = { handle: string; pending: boolean };
type Registry = { format: 1; entries: Entry[] };
const key = "agenda.offline.purge-ledger.v1";
const handlePattern = /^[a-f0-9]{32}$/;
const options: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
let serial = Promise.resolve();
function run<T>(work: () => Promise<T>): Promise<T> {
  const result = serial.then(work, work);
  serial = result.then(
    () => {},
    () => {},
  );
  return result;
}
function parse(raw: string | null): Registry {
  if (raw === null) throw new Error("Purge ledger missing");
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Purge ledger invalid");
  const registry = value as Registry;
  if (
    Object.keys(registry).sort().join(",") !== "entries,format" ||
    registry.format !== 1 ||
    !Array.isArray(registry.entries) ||
    registry.entries.length > 32 ||
    !registry.entries.every(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        Object.keys(entry).sort().join(",") === "handle,pending" &&
        typeof entry.handle === "string" &&
        handlePattern.test(entry.handle) &&
        typeof entry.pending === "boolean",
    ) ||
    new Set(registry.entries.map((entry) => entry.handle)).size !==
      registry.entries.length
  )
    throw new Error("Purge ledger invalid");
  return registry;
}
async function read(): Promise<Registry> {
  return parse(await SecureStore.getItemAsync(key, options));
}
async function write(registry: Registry): Promise<void> {
  const value = JSON.stringify(registry);
  parse(value);
  await SecureStore.setItemAsync(key, value, options);
  if ((await SecureStore.getItemAsync(key, options)) !== value)
    throw new Error("Purge ledger write not confirmed");
}
function find(registry: Registry, handle: string): Entry {
  if (!handlePattern.test(handle)) throw new TypeError("Invalid opaque handle");
  const entry = registry.entries.find((item) => item.handle === handle);
  if (!entry) throw new Error("Scope not registered");
  return entry;
}

/**
 * Candidate only: SecureStore readback does not prove fsync, rollback resistance,
 * backup exclusion, or cross-process exclusion. A trusted native lifecycle
 * coordinator must serialize every scope open, registration and purge across
 * processes. The ledger is not connected and does not authorize offline use.
 * Register each opaque handle durably before creating its key or database;
 * missing, inaccessible or malformed ledger state must block all offline use.
 * Android allowBackup=false does not establish device-transfer behavior on
 * every manufacturer or remove backups made before installation/update.
 * iOS database/sidecar backup exclusion and existing backups require separate
 * native implementation and verification before offline access can be enabled.
 */
export function createSecurePurgeLedgerCandidate(): PurgeLedger & {
  initializeEmpty(proveNewInstallation: () => Promise<boolean>): Promise<void>;
  register(handle: string): Promise<void>;
  listPending(): Promise<string[]>;
} {
  return {
    /** Only an independently verified new installation with no prior scope/backup may initialize. */
    initializeEmpty(proveNewInstallation) {
      return run(async () => {
        if (
          typeof proveNewInstallation !== "function" ||
          (await SecureStore.getItemAsync(key, options)) !== null ||
          (await proveNewInstallation()) !== true ||
          (await SecureStore.getItemAsync(key, options)) !== null
        )
          throw new Error("Cannot initialize purge ledger");
        await write({ format: 1, entries: [] });
      });
    },
    /** Registration must precede any creation of offline key or database. */
    register(handle) {
      return run(async () => {
        if (!handlePattern.test(handle))
          throw new TypeError("Invalid opaque handle");
        const registry = await read();
        if (registry.entries.some((x) => x.handle === handle))
          throw new Error("Scope already registered");
        if (registry.entries.length >= 32) throw new Error("Purge ledger full");
        registry.entries.push({ handle, pending: false });
        await write(registry);
      });
    },
    mark(handle) {
      return run(async () => {
        const registry = await read();
        const entry = find(registry, handle);
        if (!entry.pending) {
          entry.pending = true;
          await write(registry);
        }
      });
    },
    isMarked(handle) {
      return run(async () => find(await read(), handle).pending);
    },
    /** Only the purge coordinator may call this after full native confirmation. */
    clear(handle) {
      return run(async () => {
        const registry = await read();
        const entry = find(registry, handle);
        if (!entry.pending) throw new Error("Purge not marked");
        entry.pending = false;
        await write(registry);
      });
    },
    listPending() {
      return run(async () =>
        (await read()).entries
          .filter((entry) => entry.pending)
          .map((entry) => entry.handle),
      );
    },
  };
}
