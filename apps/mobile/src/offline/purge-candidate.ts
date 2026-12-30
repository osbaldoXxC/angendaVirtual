import { deleteOfflineKey, readOfflineKey } from "./secure-key-store";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

/**
 * Trusted native integration contract. The marker operations must be durable
 * across termination and power loss, scoped to the opaque handle, and must
 * not place account IDs, keys or private content in the marker.
 */
export type PurgeLedger = {
  mark(handle: string): Promise<void>;
  isMarked(handle: string): Promise<boolean>;
  clear(handle: string): Promise<void>;
};

/**
 * The provider must remove and verify local database/sidecar files and report
 * current standard-backup exclusion separately. External, OEM and historical
 * copies are never enumerated or claimed deleted here. "absent" includes
 * files never created. Expo SQLite alone is not such a provider.
 */
export type NativePurgeReport = {
  handle: string;
  scopeVersion: "android-no-backup-v1" | "unconfirmed";
  /** Runtime confirmation for this versioned noBackupFilesDir scope. */
  standardBackupExclusion: "confirmed" | "unconfirmed";
  /** Absence inside the configured private database directory. */
  database: "absent" | "unconfirmed";
  wal: "absent" | "unconfirmed";
  shm: "absent" | "unconfirmed";
  journal: "absent" | "unconfirmed";
  /** External/OEM/historical copies are never enumerated or claimed deleted here. */
  backups: "unconfirmed";
  durable: boolean;
};
export type NativePurgeProvider = {
  removeAndConfirm(handle: string): Promise<NativePurgeReport>;
};
export type PurgeResult = "complete" | "pending" | "no-pending-intent";
const handlePattern = /^[a-f0-9]{32}$/;

type AndroidOfflineModule = {
  databaseDirectory(handle: string): Promise<unknown>;
  registerOfflineScope(handle: string): Promise<unknown>;
  removeAndConfirm(handle: string): Promise<unknown>;
};

function androidOfflineModule(): AndroidOfflineModule {
  if (Platform.OS !== "android")
    throw new Error("Android offline storage unavailable");
  const module = requireOptionalNativeModule<AndroidOfflineModule>(
    "AgendaMonotonicCandidate",
  );
  if (
    !module ||
    typeof module.databaseDirectory !== "function" ||
    typeof module.registerOfflineScope !== "function" ||
    typeof module.removeAndConfirm !== "function"
  )
    throw new Error("Android offline storage unavailable");
  return module;
}

/** Registers only a new path-versioned scope; it never migrates a prior database. */
export async function registerAndroidOfflineScope(
  handle: string,
): Promise<string> {
  if (!handlePattern.test(handle))
    throw new TypeError("Invalid offline scope handle");
  const module = androidOfflineModule();
  if ((await module.registerOfflineScope(handle)) !== "android-no-backup-v1")
    throw new Error("Android offline scope unavailable");
  const directory = await module.databaseDirectory(handle);
  if (typeof directory !== "string" || !directory.startsWith("/"))
    throw new Error("Android offline storage unavailable");
  return directory;
}

/** Resolves the exact registered v1 namespace used by SQLite and purge. */
export async function getAndroidOfflineDatabaseDirectory(
  handle: string,
): Promise<string> {
  if (!handlePattern.test(handle))
    throw new TypeError("Invalid offline scope handle");
  const directory = await androidOfflineModule().databaseDirectory(handle);
  if (typeof directory !== "string" || !directory.startsWith("/"))
    throw new Error("Android offline storage unavailable");
  return directory;
}

/** Native deletion is accepted only when every local file and the directory sync are confirmed. */
export function createAndroidNativePurgeProvider(): NativePurgeProvider {
  const module = androidOfflineModule();
  return {
    async removeAndConfirm(handle) {
      if (!handlePattern.test(handle))
        throw new TypeError("Invalid offline scope handle");
      const value = await module.removeAndConfirm(handle);
      if (!value || typeof value !== "object")
        throw new Error("Android purge unconfirmed");
      const report = value as NativePurgeReport;
      if (
        report.handle !== handle ||
        !["absent", "unconfirmed"].includes(report.database) ||
        !["absent", "unconfirmed"].includes(report.wal) ||
        !["absent", "unconfirmed"].includes(report.shm) ||
        !["absent", "unconfirmed"].includes(report.journal) ||
        (report.scopeVersion !== "android-no-backup-v1" &&
          report.scopeVersion !== "unconfirmed") ||
        (report.standardBackupExclusion !== "confirmed" &&
          report.standardBackupExclusion !== "unconfirmed") ||
        report.backups !== "unconfirmed" ||
        typeof report.durable !== "boolean"
      )
        throw new Error("Android purge unconfirmed");
      return report;
    },
  };
}

/**
 * Isolated candidate, not wired to the app or an offline authorization gate.
 * A single owner must serialize all open/close/purge operations for a handle;
 * pending markers must be checked and resumed before opening that scope.
 */
export function createPurgeCandidate(input: {
  handle: string;
  ledger: PurgeLedger;
  native: NativePurgeProvider;
  closeStore(): Promise<void>;
  deleteClockAnchor(): Promise<boolean>;
}) {
  const { handle, ledger, native, closeStore, deleteClockAnchor } = input;
  if (!handlePattern.test(handle))
    throw new TypeError("Invalid offline scope handle");
  let serial = Promise.resolve();
  function run<T>(work: () => Promise<T>): Promise<T> {
    const next = serial.then(work, work);
    serial = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  async function continueMarked(): Promise<PurgeResult> {
    try {
      if (!(await ledger.isMarked(handle))) return "no-pending-intent";
      // Close first so no live connection can recreate files after deletion.
      await closeStore();
      if (!(await deleteClockAnchor())) return "pending";
      await deleteOfflineKey(handle);
      if ((await readOfflineKey(handle)) !== null) return "pending";
      const report = await native.removeAndConfirm(handle);
      if (
        report.handle !== handle ||
        report.durable !== true ||
        report.scopeVersion !== "android-no-backup-v1" ||
        report.standardBackupExclusion !== "confirmed" ||
        report.database !== "absent" ||
        report.wal !== "absent" ||
        report.shm !== "absent" ||
        report.journal !== "absent" ||
        report.backups !== "unconfirmed"
      )
        return "pending";
      // Never clear the marker unless every native deletion was confirmed.
      await ledger.clear(handle);
      return (await ledger.isMarked(handle)) ? "pending" : "complete";
    } catch {
      return "pending";
    }
  }
  return {
    /** Starts a durable purge; no key or file is touched until marking succeeds. */
    start(): Promise<PurgeResult> {
      return run(async () => {
        try {
          await ledger.mark(handle);
          if (!(await ledger.isMarked(handle))) return "pending";
          return await continueMarked();
        } catch {
          return "pending";
        }
      });
    },
    /** Called on restart before opening the corresponding encrypted store. */
    resume(): Promise<PurgeResult> {
      return run(continueMarked);
    },
    /** This check is not a lease, device unlock or permission to use offline data. */
    isPending(): Promise<boolean> {
      return run(async () => {
        try {
          return await ledger.isMarked(handle);
        } catch {
          return true;
        }
      });
    },
  };
}
