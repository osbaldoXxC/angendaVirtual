import { deleteOfflineKey, readOfflineKey } from "./secure-key-store";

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
 * The provider must remove and verify the database, SQLite sidecars and every
 * native backup/export of this scope. "absent" includes files never created.
 * A provider unable to establish any part of this contract must throw or
 * report an unconfirmed field; Expo SQLite alone is not such a provider.
 */
export type NativePurgeProvider = {
  removeAndConfirm(handle: string): Promise<{
    handle: string;
    database: "absent" | "unconfirmed";
    wal: "absent" | "unconfirmed";
    shm: "absent" | "unconfirmed";
    journal: "absent" | "unconfirmed";
    backups: "absent" | "unconfirmed";
    durable: boolean;
  }>;
};
export type PurgeResult = "complete" | "pending" | "no-pending-intent";
const handlePattern = /^[a-f0-9]{32}$/;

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
