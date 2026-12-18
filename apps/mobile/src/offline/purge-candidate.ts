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
 * The provider must remove and verify the database and SQLite sidecars, then
 * independently establish that every backup/export of this scope is absent.
 * Local path exclusion alone cannot establish that historical or OEM transfer
 * copies are absent. "absent" includes files never created. Expo SQLite alone
 * is not such a provider.
 */
export type NativePurgeReport = {
  handle: string;
  /** Absence inside the configured private database directory. */
  database: "absent" | "unconfirmed";
  wal: "absent" | "unconfirmed";
  shm: "absent" | "unconfirmed";
  journal: "absent" | "unconfirmed";
  /** Independent confirmation that no app export, backup, or historical copy remains. */
  backups: "absent" | "unconfirmed";
  durable: boolean;
};
export type NativePurgeProvider = {
  removeAndConfirm(handle: string): Promise<NativePurgeReport>;
};
export type PurgeResult = "complete" | "pending" | "no-pending-intent";
const handlePattern = /^[a-f0-9]{32}$/;

type AndroidOfflineModule = {
  databaseDirectory(): Promise<unknown>;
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
    typeof module.removeAndConfirm !== "function"
  )
    throw new Error("Android offline storage unavailable");
  return module;
}

/** Uses the same app-private noBackupFilesDir selected for this SQLite candidate. */
export async function getAndroidOfflineDatabaseDirectory(): Promise<string> {
  const directory = await androidOfflineModule().databaseDirectory();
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
        !["absent", "unconfirmed"].includes(report.backups) ||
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
        report.database !== "absent" ||
        report.wal !== "absent" ||
        report.shm !== "absent" ||
        report.journal !== "absent" ||
        report.backups !== "absent"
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
