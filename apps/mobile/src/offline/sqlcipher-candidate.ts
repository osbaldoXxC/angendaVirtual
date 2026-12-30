import { AppState, Platform } from "react-native";
import * as SQLite from "expo-sqlite";
import { randomUUID } from "expo-crypto";
import { provisionOfflineKey, readOfflineKey } from "./secure-key-store";
import {
  createAndroidNativePurgeProvider,
  createPurgeCandidate,
  getAndroidOfflineDatabaseDirectory,
} from "./purge-candidate";
import {
  canInitializeAndroidOfflineLedger,
  createAndroidOfflineEnrollmentStore,
  createSecurePurgeLedgerCandidate,
  type AndroidOfflineEnrollment,
} from "./secure-purge-ledger-candidate";
import { createAndroidPersistentClockCandidate } from "./android-persistent-clock-candidate";
import { createOfflineGate } from "./offline-gate";
import type { OfflineSnapshotItem } from "./policy";
import {
  createOfflineSyncCoordinator,
  type TimedPayload,
} from "./sync-coordinator";
import type { createMobileSession } from "../session/mobile-session";

const handlePattern = /^[a-f0-9]{32}$/;
const keyPattern = /^[a-f0-9]{64}$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const itemPattern = /^[a-f0-9]{32}$/;
type Area = "snapshot" | "queue";

/**
 * Isolated storage candidate only. It is not connected to offline flows and
 * does not establish trusted time, authorization, or durable purge. Each
 * installation/account/owner scope must receive its own opaque handle and key.
 */
export async function openSqlCipherCandidate(input: {
  handle: string;
  accountId: string;
  ownerId: string;
  initialize: boolean;
}) {
  if (
    Platform.OS !== "android" ||
    AppState.currentState !== "active" ||
    !handlePattern.test(input.handle) ||
    !uuidPattern.test(input.accountId) ||
    !uuidPattern.test(input.ownerId) ||
    typeof input.initialize !== "boolean"
  )
    throw new Error("Encrypted storage unavailable");
  const account = input.accountId.toLowerCase(),
    owner = input.ownerId.toLowerCase();
  let invalid = false;
  let database: SQLite.SQLiteDatabase | null = null;
  let closing: Promise<void> | null = null;
  const subscription = AppState.addEventListener("change", (state) => {
    if (state !== "active") {
      invalid = true;
      void close().catch(() => {});
    }
  });
  async function close(): Promise<void> {
    invalid = true;
    subscription.remove();
    if (!closing) {
      const current = database;
      database = null;
      closing = current ? current.closeAsync() : Promise.resolve();
    }
    await closing;
  }
  const assertOpen = () => {
    if (invalid || AppState.currentState !== "active" || !database)
      throw new Error("Encrypted storage locked");
    return database;
  };
  try {
    const key = await readOfflineKey(input.handle);
    if (
      invalid ||
      AppState.currentState !== "active" ||
      !key ||
      !keyPattern.test(key)
    )
      throw new Error("Encrypted storage unavailable");
    const directory = await getAndroidOfflineDatabaseDirectory(input.handle);
    if (invalid || AppState.currentState !== "active")
      throw new Error("Encrypted storage locked");
    const opened = await SQLite.openDatabaseAsync(
      `agenda-offline-${input.handle}.db`,
      { useNewConnection: true },
      directory,
    );
    if (invalid || AppState.currentState !== "active") {
      await opened.closeAsync();
      throw new Error("Encrypted storage locked");
    }
    database = opened;
    const cipher = await opened.getFirstAsync<{ cipher_version: string }>(
      "PRAGMA cipher_version",
    );
    if (
      invalid ||
      typeof cipher?.cipher_version !== "string" ||
      !cipher.cipher_version.trim()
    )
      throw new Error("SQLCipher unavailable");
    // The fixed hex alphabet prevents SQL injection. SQLCipher accepts a raw 256-bit key.
    await opened.execAsync(`PRAGMA key = "x'${key}'"`);
    await opened.getFirstAsync<{ count: number }>(
      "SELECT count(*) AS count FROM sqlite_master",
    );
    assertOpen();
    const metadataTable = await opened.getFirstAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'scope_metadata'",
    );
    if (!metadataTable) {
      if (!input.initialize) throw new Error("Encrypted storage scope missing");
      // No data is written before SQLCipher support and the key are checked.
      await opened.withTransactionAsync(async () => {
        assertOpen();
        await opened.execAsync(
          "CREATE TABLE scope_metadata (id INTEGER PRIMARY KEY CHECK (id = 1), account_id TEXT NOT NULL, owner_id TEXT NOT NULL); CREATE TABLE payloads (area TEXT NOT NULL CHECK (area IN ('snapshot','queue')), item_id TEXT NOT NULL, payload BLOB NOT NULL, PRIMARY KEY (area, item_id));",
        );
        await opened.runAsync(
          "INSERT INTO scope_metadata (id, account_id, owner_id) VALUES (1, ?, ?)",
          account,
          owner,
        );
      });
    }
    const scope = await opened.getFirstAsync<{
      account_id: string;
      owner_id: string;
    }>("SELECT account_id, owner_id FROM scope_metadata WHERE id = 1");
    if (!scope || scope.account_id !== account || scope.owner_id !== owner)
      throw new Error("Encrypted storage scope mismatch");
    assertOpen();
    const validate = (area: Area, itemId: string) => {
      if (
        (area !== "snapshot" && area !== "queue") ||
        !itemPattern.test(itemId)
      )
        throw new TypeError("Invalid storage key");
    };
    return {
      close,
      scope: Object.freeze({ accountId: account, ownerId: owner }),
      async read(area: Area, itemId: string): Promise<Uint8Array | null> {
        validate(area, itemId);
        const row = await assertOpen().getFirstAsync<{ payload: Uint8Array }>(
          "SELECT payload FROM payloads WHERE area = ? AND item_id = ?",
          area,
          itemId,
        );
        if (invalid || AppState.currentState !== "active") {
          row?.payload?.fill(0);
          throw new Error("Encrypted storage locked");
        }
        if (!row) return null;
        if (!(row.payload instanceof Uint8Array))
          throw new Error("Encrypted storage invalid");
        return row.payload;
      },
      async write(
        area: Area,
        itemId: string,
        payload: Uint8Array,
      ): Promise<void> {
        validate(area, itemId);
        if (!(payload instanceof Uint8Array) || payload.byteLength === 0)
          throw new TypeError("Invalid payload");
        await assertOpen().runAsync(
          "INSERT INTO payloads (area, item_id, payload) VALUES (?, ?, ?) ON CONFLICT(area, item_id) DO UPDATE SET payload = excluded.payload",
          area,
          itemId,
          payload,
        );
        assertOpen();
      },
      async list(area: Area): Promise<string[]> {
        if (area !== "snapshot" && area !== "queue")
          throw new TypeError("Invalid storage area");
        const rows = await assertOpen().getAllAsync<{ item_id: string }>(
          "SELECT item_id FROM payloads WHERE area = ? ORDER BY item_id",
          area,
        );
        assertOpen();
        if (!rows.every((row) => itemPattern.test(row.item_id)))
          throw new Error("Encrypted storage invalid");
        return rows.map((row) => row.item_id);
      },
      async remove(area: Area, itemId: string): Promise<void> {
        validate(area, itemId);
        await assertOpen().runAsync(
          "DELETE FROM payloads WHERE area = ? AND item_id = ?",
          area,
          itemId,
        );
        assertOpen();
      },
      async removeIfUnchanged(
        itemId: string,
        expected: Uint8Array,
      ): Promise<void> {
        validate("queue", itemId);
        if (!(expected instanceof Uint8Array) || !expected.byteLength)
          throw new TypeError("Invalid queue transition");
        const result = await assertOpen().runAsync(
          "DELETE FROM payloads WHERE area = 'queue' AND item_id = ? AND payload = ?",
          itemId,
          expected,
        );
        if (result.changes !== 1) throw new Error("Queue item changed");
        assertOpen();
      },
      /** Remove the obsolete draft with a compare-and-swap and insert its successor atomically. */
      async removeAndInsert(
        oldId: string,
        expected: Uint8Array,
        newId: string,
        successor: Uint8Array,
      ): Promise<void> {
        validate("queue", oldId);
        validate("queue", newId);
        if (
          oldId === newId ||
          ![expected, successor].every(
            (x) => x instanceof Uint8Array && x.byteLength > 0,
          )
        )
          throw new TypeError("Invalid queue transition");
        const db = assertOpen();
        await db.withTransactionAsync(async () => {
          assertOpen();
          const changed = await db.runAsync(
            "DELETE FROM payloads WHERE area = 'queue' AND item_id = ? AND payload = ?",
            oldId,
            expected,
          );
          if (changed.changes !== 1) throw new Error("Queue item changed");
          await db.runAsync(
            "INSERT INTO payloads (area, item_id, payload) VALUES ('queue', ?, ?)",
            newId,
            successor,
          );
        });
        assertOpen();
      },
    };
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }
}
type OfflineScope = Pick<
  AndroidOfflineEnrollment,
  "origin" | "actorId" | "ownerId" | "sessionId"
>;
type SnapshotStore = Awaited<ReturnType<typeof openSqlCipherCandidate>>;
export type OfflineOwnedComment = { id: string; text: string; version: number };
export type OfflineOwnAssignment = {
  id: string;
  acknowledgment: "pending" | "acknowledged";
};
export type OfflineAgendaItem = OfflineSnapshotItem & {
  draftBase?: TimedPayload;
  ownComments?: OfflineOwnedComment[];
  ownAssignments?: OfflineOwnAssignment[];
  pendingOwnerRequests?: string[];
};
const snapshotKey = "00000000000000000000000000000001";

/** Only Android has the complete clock and backup-excluded vault adapters. */
export function createAndroidOfflineSnapshot(
  origin: string,
  authenticate: () => Promise<boolean>,
) {
  const enrollmentStore = createAndroidOfflineEnrollmentStore();
  const ledger = createSecurePurgeLedgerCandidate();
  const native = createAndroidNativePurgeProvider();
  let version = 0;
  let tail = Promise.resolve();
  let current: ReturnType<typeof createContext> | null = null;

  function run<T>(action: () => Promise<T>): Promise<T> {
    const result = tail.then(action, action);
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  function active(expected: number) {
    return (
      Platform.OS === "android" &&
      AppState.currentState === "active" &&
      version === expected
    );
  }

  function createContext(enrollment: AndroidOfflineEnrollment) {
    const { handle, actorId, ownerId, sessionId } = enrollment;
    let database: SnapshotStore | null = null;
    let calendarId: string | undefined;
    let assignees: readonly string[] = [];
    let coordinator: ReturnType<typeof createOfflineSyncCoordinator> | null =
      null;
    const clock = createAndroidPersistentClockCandidate({
      handle,
      scope: {
        origin: enrollment.origin,
        actorId,
        ownerId,
        sessionId: enrollment.sessionId,
      },
      mayAccessScope: async () => !(await ledger.isMarked(handle)),
    });
    async function closeStore() {
      if (!database) return;
      await database.close();
      database = null;
    }
    const purge = createPurgeCandidate({
      handle,
      ledger,
      native,
      closeStore,
      deleteClockAnchor: () => clock.deleteForPurge(),
    });
    const gate = createOfflineGate({
      trustedElapsedMs: () => clock.trustedElapsedMs(),
      unlockDevice: authenticate,
      markPurgeRequired: () => ledger.mark(handle),
      async purgeScope() {
        if ((await purge.resume()) !== "complete")
          throw new Error("Offline cleanup incomplete");
        await enrollmentStore.removeAfterPurge(handle);
      },
    });
    return {
      clock,
      gate,
      queue(session: ReturnType<typeof createMobileSession>) {
        if (!database || gate.getState() !== "open") return null;
        coordinator ??= createOfflineSyncCoordinator({
          gate,
          store: database,
          session,
          actorId,
          ownerId,
          sessionId,
          codec: {
            encode: (value) => new TextEncoder().encode(value),
            decode: (value) => new TextDecoder().decode(value),
          },
        });
        return {
          coordinator,
          scope: { origin, actorId, ownerId, sessionId },
          calendarId,
          assignees,
        };
      },
      lock() {
        coordinator?.stop();
        gate.lock();
        clock.invalidate();
      },
      async close() {
        clock.dispose();
        await closeStore();
      },
      async openStore(initialize: boolean) {
        database = await openSqlCipherCandidate({
          handle,
          accountId: actorId,
          ownerId,
          initialize,
        });
        return database;
      },
      setSnapshotMetadata(id: unknown, values: unknown) {
        calendarId =
          typeof id === "string" && uuidPattern.test(id) ? id : undefined;
        assignees = Array.isArray(values)
          ? [
              ...new Set(
                values.filter(
                  (value): value is string =>
                    typeof value === "string" && uuidPattern.test(value),
                ),
              ),
            ]
          : [];
      },
      async replaceSnapshot(items: readonly OfflineAgendaItem[]) {
        if (!database) return false;
        const store = database;
        const payload = new TextEncoder().encode(
          JSON.stringify({ items, calendarId, assignees }),
        );
        try {
          return await gate.write(() =>
            store.write("snapshot", snapshotKey, payload),
          );
        } finally {
          payload.fill(0);
        }
      },
    };
  }

  async function clearCurrent() {
    const context = current;
    if (context) {
      context.lock();
      await context.close();
      current = null;
    }
  }

  function lock() {
    version++;
    current?.lock();
    void run(clearCurrent).catch(() => {});
  }

  async function purgeEnrollment(enrollment: AndroidOfflineEnrollment) {
    await clearCurrent();
    const context = createContext(enrollment);
    try {
      return await context.gate.purgeScope();
    } finally {
      await context.close();
    }
  }

  return {
    lock,
    async purge(): Promise<boolean> {
      lock();
      try {
        return await run(async () => {
          if (Platform.OS !== "android") return true;
          const enrollment = await enrollmentStore.read();
          return enrollment === null || (await purgeEnrollment(enrollment));
        });
      } catch {
        return false;
      }
    },
    capture(
      scope: OfflineScope,
      revalidateAndLoad: () => Promise<{
        scope: OfflineScope;
        items: OfflineAgendaItem[];
        calendarId?: string;
        assignees?: string[];
      } | null>,
    ) {
      const expected = version;
      return run(async (): Promise<"saved" | "existing" | "unavailable"> => {
        if (!active(expected) || scope.origin !== origin) return "unavailable";
        let enrollment: AndroidOfflineEnrollment | null = null;
        let newEnrollment = false;
        try {
          await clearCurrent();
          const prior = await enrollmentStore.read();
          if (prior) {
            const same =
              prior.origin === scope.origin &&
              prior.actorId === scope.actorId &&
              prior.ownerId === scope.ownerId &&
              prior.sessionId === scope.sessionId;
            const marked = await ledger.isMarked(prior.handle);
            if (same && prior.state === "ready" && !marked) {
              const context = createContext(prior);
              current = context;
              if (await context.clock.restore()) {
                const lease = await context.gate.checkLease();
                if (lease.state === "valid") return "existing";
              }
              // Expiry can already have removed the enrollment through the gate.
              await clearCurrent();
            }
            const remaining = await enrollmentStore.read();
            if (remaining && !(await purgeEnrollment(remaining)))
              return "unavailable";
          }
          if (!active(expected)) return "unavailable";
          if (await canInitializeAndroidOfflineLedger()) {
            try {
              await ledger.initializeEmpty(canInitializeAndroidOfflineLedger);
            } catch {
              // An existing ledger must still pass the readback before use.
              await ledger.listPending();
            }
          }
          const pending = await ledger.listPending();
          if (pending.length || !active(expected)) return "unavailable";

          enrollment = {
            ...scope,
            handle: randomUUID().replaceAll("-", ""),
            state: "initializing",
          };
          await ledger.register(enrollment.handle);
          newEnrollment = true;
          await enrollmentStore.begin(enrollment);
          if (!active(expected)) return "unavailable";

          const context = createContext(enrollment);
          current = context;
          const items: OfflineAgendaItem[] = [];
          let calendarId: string | undefined;
          let assignees: string[] | undefined;
          const validated = await context.clock.validateOnline(async () => {
            const loaded = await revalidateAndLoad();
            if (!loaded || !active(expected)) return null;
            items.push(...loaded.items);
            calendarId = loaded.calendarId;
            assignees = loaded.assignees;
            return loaded.scope;
          });
          if (!validated || !active(expected)) return "unavailable";
          await provisionOfflineKey(enrollment.handle);
          if (!active(expected) || !(await context.gate.unlock()))
            return "unavailable";

          const written = await context.gate.write(async () => {
            const store = await context.openStore(true);
            const payload = new TextEncoder().encode(
              JSON.stringify({ items, calendarId, assignees }),
            );
            try {
              await store.write("snapshot", snapshotKey, payload);
            } finally {
              payload.fill(0);
            }
          });
          if (!written || !active(expected)) return "unavailable";
          await enrollmentStore.finish(enrollment.handle);
          newEnrollment = false;
          return active(expected) ? "saved" : "unavailable";
        } catch {
          return "unavailable";
        } finally {
          if (newEnrollment && enrollment) {
            await purgeEnrollment(enrollment).catch(() => false);
          } else {
            await clearCurrent().catch(() => {});
          }
        }
      });
    },
    open(online?: {
      sessionId: string;
      verifyScope: (scope: OfflineScope) => Promise<boolean>;
    }) {
      const expected = version;
      return run(async (): Promise<OfflineAgendaItem[] | null> => {
        if (!active(expected)) return null;
        let opened = false;
        try {
          await clearCurrent();
          const enrollment = await enrollmentStore.read();
          if (!enrollment || enrollment.origin !== origin) return null;
          if (online && enrollment.sessionId !== online.sessionId) {
            await purgeEnrollment(enrollment);
            return null;
          }
          if (
            online &&
            (!(await online.verifyScope(enrollment)) || !active(expected))
          )
            return null;
          if (
            enrollment.state !== "ready" ||
            (await ledger.isMarked(enrollment.handle))
          ) {
            await purgeEnrollment(enrollment);
            return null;
          }
          const context = createContext(enrollment);
          current = context;
          if (!(await context.clock.restore()) || !active(expected))
            return null;
          if (!(await context.gate.unlock()) || !active(expected)) return null;
          const payload = await context.gate.read(async () => {
            const store = await context.openStore(false);
            return (
              (await store.read("snapshot", snapshotKey)) ?? new Uint8Array()
            );
          });
          if (!payload) return null;
          try {
            if (!active(expected)) return null;
            const saved: unknown = JSON.parse(
              new TextDecoder().decode(payload),
            );
            // S01 stored an array. Preserve access to those encrypted copies.
            const items = Array.isArray(saved)
              ? saved
              : saved && typeof saved === "object" && "items" in saved
                ? saved.items
                : null;
            if (!Array.isArray(items)) return null;
            if (saved && typeof saved === "object" && "calendarId" in saved)
              context.setSnapshotMetadata(
                saved.calendarId,
                "assignees" in saved ? saved.assignees : undefined,
              );
            opened = true;
            return items as OfflineAgendaItem[];
          } finally {
            payload.fill(0);
          }
        } catch {
          return null;
        } finally {
          if (!opened) await clearCurrent().catch(() => {});
        }
      });
    },
    checkLease() {
      return run(async () => current?.gate.checkLease());
    },
    queue(session: ReturnType<typeof createMobileSession>) {
      const expected = version;
      return run(async () =>
        active(expected) ? (current?.queue(session) ?? null) : null,
      );
    },
    replaceSnapshot(items: readonly OfflineAgendaItem[]) {
      const expected = version;
      return run(async () =>
        active(expected)
          ? ((await current?.replaceSnapshot(items)) ?? false)
          : false,
      );
    },
  };
}
