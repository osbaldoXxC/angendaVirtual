import { AppState, Platform } from "react-native";
import * as SQLite from "expo-sqlite";
import { readOfflineKey } from "./secure-key-store";
import { getAndroidOfflineDatabaseDirectory } from "./purge-candidate";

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
      void close();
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
      async replaceIfUnchanged(
        itemId: string,
        expected: Uint8Array,
        replacement: Uint8Array,
      ): Promise<void> {
        validate("queue", itemId);
        if (
          !(expected instanceof Uint8Array) ||
          !(replacement instanceof Uint8Array) ||
          !expected.byteLength ||
          !replacement.byteLength
        )
          throw new TypeError("Invalid queue transition");
        const result = await assertOpen().runAsync(
          "UPDATE payloads SET payload = ? WHERE area = 'queue' AND item_id = ? AND payload = ?",
          replacement,
          itemId,
          expected,
        );
        if (result.changes !== 1) throw new Error("Queue item changed");
        assertOpen();
      },
      /** Compare-and-swap the old record and insert its successor atomically. */
      async replaceAndInsert(
        oldId: string,
        expected: Uint8Array,
        replacement: Uint8Array,
        newId: string,
        successor: Uint8Array,
      ): Promise<void> {
        validate("queue", oldId);
        validate("queue", newId);
        if (
          oldId === newId ||
          ![expected, replacement, successor].every(
            (x) => x instanceof Uint8Array && x.byteLength > 0,
          )
        )
          throw new TypeError("Invalid queue transition");
        const db = assertOpen();
        await db.withTransactionAsync(async () => {
          assertOpen();
          const changed = await db.runAsync(
            "UPDATE payloads SET payload = ? WHERE area = 'queue' AND item_id = ? AND payload = ?",
            replacement,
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
