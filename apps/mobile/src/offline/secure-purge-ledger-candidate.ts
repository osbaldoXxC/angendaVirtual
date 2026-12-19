import * as SecureStore from "expo-secure-store";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import {
  registerAndroidOfflineScope,
  type PurgeLedger,
} from "./purge-candidate";

type Entry = { handle: string; pending: boolean };
type Registry = { format: 1; entries: Entry[] };
type NativeMarkerState = "absent" | "pending" | "unconfirmed";
type AndroidPurgeMarkerModule = {
  registerOfflineScope(handle: string): Promise<unknown>;
  databaseDirectory(handle: string): Promise<unknown>;
  readPurgeMarker(handle: string): Promise<unknown>;
  markPurgeMarker(handle: string): Promise<unknown>;
  clearPurgeMarker(handle: string): Promise<unknown>;
};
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
function androidMarkerModule(): AndroidPurgeMarkerModule {
  if (Platform.OS !== "android")
    throw new Error("Android purge marker unavailable");
  const module = requireOptionalNativeModule<AndroidPurgeMarkerModule>(
    "AgendaMonotonicCandidate",
  );
  if (
    !module ||
    typeof module.registerOfflineScope !== "function" ||
    typeof module.databaseDirectory !== "function" ||
    typeof module.readPurgeMarker !== "function" ||
    typeof module.markPurgeMarker !== "function" ||
    typeof module.clearPurgeMarker !== "function"
  )
    throw new Error("Android purge marker unavailable");
  return module;
}
/** Verify the native backup-excluded vault namespace has never been created. */
export async function canInitializeAndroidOfflineLedger(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  try {
    const native = requireOptionalNativeModule<{
      canInitializeOfflineLedger(): Promise<unknown>;
    }>("AgendaMonotonicCandidate");
    return (await native?.canInitializeOfflineLedger()) === true;
  } catch {
    return false;
  }
}

async function readAndroidMarker(handle: string): Promise<NativeMarkerState> {
  const state = await androidMarkerModule().readPurgeMarker(handle);
  if (state !== "absent" && state !== "pending" && state !== "unconfirmed")
    throw new Error("Android purge marker unavailable");
  return state;
}
async function markAndroidPending(handle: string): Promise<void> {
  const module = androidMarkerModule();
  if ((await module.markPurgeMarker(handle)) !== "pending")
    throw new Error("Android purge marker not durable");
  if ((await readAndroidMarker(handle)) !== "pending")
    throw new Error("Android purge marker readback failed");
}
async function clearAndroidPending(handle: string): Promise<void> {
  const module = androidMarkerModule();
  if ((await module.clearPurgeMarker(handle)) !== "absent")
    throw new Error("Android purge marker removal not durable");
  if ((await readAndroidMarker(handle)) !== "absent")
    throw new Error("Android purge marker removal readback failed");
}
function find(registry: Registry, handle: string): Entry {
  if (!handlePattern.test(handle)) throw new TypeError("Invalid opaque handle");
  const entry = registry.entries.find((item) => item.handle === handle);
  if (!entry) throw new Error("Scope not registered");
  return entry;
}

/**
 * Android combines the SecureStore registration with a native, per-handle
 * fsynced purge marker in noBackupFilesDir. This marker does not prove rollback
 * resistance, OEM/history backup absence, or cross-process lifecycle exclusion.
 * A trusted native lifecycle coordinator must serialize scope open/register/purge.
 * The ledger is not connected and does not authorize offline use.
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
        if (Platform.OS === "android") {
          await registerAndroidOfflineScope(handle);
          if ((await readAndroidMarker(handle)) !== "absent")
            throw new Error("Android purge marker already exists");
        }
        registry.entries.push({ handle, pending: false });
        await write(registry);
      });
    },
    mark(handle) {
      return run(async () => {
        const registry = await read();
        const entry = find(registry, handle);
        if (Platform.OS === "android") await markAndroidPending(handle);
        if (!entry.pending) {
          entry.pending = true;
          await write(registry);
        }
      });
    },
    isMarked(handle) {
      return run(async () => {
        const entry = find(await read(), handle);
        if (Platform.OS !== "android") return entry.pending;
        const marker = await readAndroidMarker(handle);
        if (marker === "unconfirmed")
          throw new Error("Android purge marker unavailable");
        return marker === "pending" || entry.pending;
      });
    },
    /** Only the purge coordinator may call this after full native confirmation. */
    clear(handle) {
      return run(async () => {
        const registry = await read();
        const entry = find(registry, handle);
        const marker =
          Platform.OS === "android"
            ? await readAndroidMarker(handle)
            : "absent";
        if (marker === "unconfirmed")
          throw new Error("Android purge marker unavailable");
        // Recover a crash after the native marker fsync but before SecureStore update.
        if (!entry.pending && marker !== "pending")
          throw new Error("Purge not marked");
        entry.pending = false;
        await write(registry);
        if (Platform.OS === "android") await clearAndroidPending(handle);
      });
    },
    listPending() {
      return run(async () => {
        const registry = await read();
        const pending: string[] = [];
        for (const entry of registry.entries) {
          if (Platform.OS !== "android") {
            if (entry.pending) pending.push(entry.handle);
            continue;
          }
          const marker = await readAndroidMarker(entry.handle);
          if (marker === "unconfirmed")
            throw new Error("Android purge marker unavailable");
          if (marker === "pending" || entry.pending) pending.push(entry.handle);
        }
        return pending;
      });
    },
  };
}
const enrollmentKey = "agenda.offline.enrollment.v1";
const scopeIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type AndroidOfflineEnrollment = {
  handle: string;
  origin: string;
  actorId: string;
  ownerId: string;
  sessionId: string;
  state: "initializing" | "ready";
};

function validEnrollment(value: unknown): value is AndroidOfflineEnrollment {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const data = value as AndroidOfflineEnrollment;
  if (
    Object.keys(data).sort().join(",") !==
      "actorId,handle,origin,ownerId,sessionId,state" ||
    typeof data.handle !== "string" ||
    !handlePattern.test(data.handle) ||
    (data.state !== "initializing" && data.state !== "ready") ||
    typeof data.origin !== "string" ||
    ![data.ownerId, data.actorId, data.sessionId].every(
      (id) => typeof id === "string" && scopeIdPattern.test(id),
    ) ||
    data.ownerId !== data.actorId
  )
    return false;
  try {
    const url = new URL(data.origin);
    return url.protocol === "https:" && url.origin === data.origin;
  } catch {
    return false;
  }
}

/** Device-bound metadata for locating the one own-agenda snapshot. */
export function createAndroidOfflineEnrollmentStore() {
  async function load(): Promise<AndroidOfflineEnrollment | null> {
    const raw = await SecureStore.getItemAsync(enrollmentKey, options);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (!validEnrollment(value)) throw new Error("Invalid offline enrollment");
    return value;
  }

  async function writeEnrollment(enrollment: AndroidOfflineEnrollment) {
    const raw = JSON.stringify(enrollment);
    await SecureStore.setItemAsync(enrollmentKey, raw, options);
    if ((await SecureStore.getItemAsync(enrollmentKey, options)) !== raw)
      throw new Error("Offline enrollment write not confirmed");
  }

  return {
    read: () => run(load),
    begin(enrollment: AndroidOfflineEnrollment) {
      return run(async () => {
        if (
          !validEnrollment(enrollment) ||
          enrollment.state !== "initializing" ||
          (await load()) !== null
        )
          throw new Error("Offline enrollment already exists or is invalid");
        find(await read(), enrollment.handle);
        if ((await readAndroidMarker(enrollment.handle)) !== "absent")
          throw new Error("Offline enrollment purge is pending");
        await writeEnrollment(enrollment);
      });
    },
    finish(handle: string) {
      return run(async () => {
        const enrollment = await load();
        if (
          !enrollment ||
          enrollment.handle !== handle ||
          enrollment.state !== "initializing"
        )
          throw new Error("Offline enrollment changed");
        if ((await readAndroidMarker(handle)) !== "absent")
          throw new Error("Offline enrollment purge is pending");
        await writeEnrollment({ ...enrollment, state: "ready" });
      });
    },
    removeAfterPurge(handle: string) {
      return run(async () => {
        const enrollment = await load();
        if (!enrollment || enrollment.handle !== handle)
          throw new Error("Offline enrollment changed");
        const registry = await read();
        const entry = find(registry, handle);
        if (entry.pending || (await readAndroidMarker(handle)) !== "absent")
          throw new Error("Offline purge remains pending");
        await SecureStore.deleteItemAsync(enrollmentKey, options);
        if (await load())
          throw new Error("Offline enrollment removal not confirmed");
        registry.entries = registry.entries.filter(
          (item) => item.handle !== handle,
        );
        await write(registry);
      });
    },
  };
}
