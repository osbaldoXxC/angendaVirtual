import { constants } from "node:fs";
import { open, link, lstat, readdir, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";

const uuid = z.string().uuid();
const intentIdSchema = uuid.regex(/^[0-9a-f-]{36}$/);
const tempNamePattern = /^\.tmp-[0-9a-f-]{36}$/;
const metadataSchema = z.strictObject({
  version: z.literal(1),
  storeId: uuid,
  dbEpoch: uuid,
});
const intentSchema = z.strictObject({
  version: z.literal(1),
  id: intentIdSchema,
  sessionId: uuid,
  action: z.enum(["LOGOUT", "REMOTE_REVOKE", "REFRESH_REPLAY"]),
  occurredAt: z.string().datetime(),
  actorUserId: uuid.nullable(),
  actorSessionId: uuid.nullable(),
});
export type ClosureIntent = z.infer<typeof intentSchema>;
export type AuthorizedClosureIntent = Omit<ClosureIntent, "version">;
export function parseClosureIntent(
  input: AuthorizedClosureIntent,
): ClosureIntent {
  return intentSchema.parse({ ...input, version: 1 });
}
type Result<T> = { status: "ok"; value: T } | { status: "unavailable" };
export type RecordIntentResult =
  Result<ClosureIntent> | { status: "conflict" } | { status: "indeterminate" };
export type AckIntentResult = Result<null> | { status: "indeterminate" };
export type PendingResult =
  | { status: "pending"; intents: ClosureIntent[] }
  | { status: "clear" }
  | { status: "unavailable" };

/** All participants must hold the same PostgreSQL exclusive advisory lock
 * across the callback and any associated commit, including across deployments. */
export interface ClosureJournalCoordinator {
  withExclusiveLock<T>(
    fn: (guard: {
      /** Query the authoritative DB after commit, binding the exact intent ID. */
      isIntentCommitted(intent: ClosureIntent): Promise<boolean>;
    }) => Promise<T>,
  ): Promise<T>;
}

const unavailable = { status: "unavailable" } as const;
const noFollow = constants.O_NOFOLLOW;

/** Linux only. A trusted operator preprovisions the directory and identity.json.
 * No filesystem action here grants authorization; callers must authorize first. */
export class ClosureIntentJournal {
  private constructor(
    private readonly directory: string,
    private readonly storeId: string,
    private readonly dbEpoch: string,
    private readonly coordinator: ClosureJournalCoordinator,
  ) {}

  static async openExisting(options: {
    directory: string;
    expectedStoreId: string;
    expectedDbEpoch: string;
    coordinator: ClosureJournalCoordinator;
  }): Promise<Result<ClosureIntentJournal>> {
    try {
      if (process.platform !== "linux" || !noFollow) return unavailable;
      uuid.parse(options.expectedStoreId);
      uuid.parse(options.expectedDbEpoch);
      const journal = new ClosureIntentJournal(
        options.directory,
        options.expectedStoreId,
        options.expectedDbEpoch,
        options.coordinator,
      );
      await journal.checkStore();
      return { status: "ok", value: journal };
    } catch {
      return unavailable;
    }
  }

  private async directoryHandle() {
    const handle = await open(
      this.directory,
      constants.O_RDONLY | constants.O_DIRECTORY | noFollow,
    );
    try {
      const info = await handle.stat();
      if (
        !info.isDirectory() ||
        (info.mode & 0o7777) !== 0o700 ||
        info.uid !== process.getuid?.()
      )
        throw new Error("unsafe directory");
      return handle;
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  private async readFile(name: string, recoverPublishedLink = false) {
    const handle = await open(
      join(this.directory, name),
      constants.O_RDONLY | noFollow,
    ).catch((error: unknown) => {
      if (
        recoverPublishedLink &&
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      )
        return null;
      throw error;
    });
    if (!handle) return null;
    try {
      const info = await handle.stat({ bigint: true });
      if (
        !info.isFile() ||
        (info.mode & 0o7777n) !== 0o600n ||
        Number(info.uid) !== process.getuid?.() ||
        info.size > 4096n
      )
        throw new Error("unsafe file");
      let linkedTemp: string | undefined;
      // A publisher can die after linking the record and before removing its temporary name.
      if (recoverPublishedLink && info.nlink === 2n) {
        for (const candidate of await readdir(this.directory)) {
          if (!tempNamePattern.test(candidate)) continue;
          const path = join(this.directory, candidate);
          const temp = await lstat(path, { bigint: true });
          if (temp.dev === info.dev && temp.ino === info.ino) {
            linkedTemp = path;
            break;
          }
        }
      }
      if (info.nlink !== 1n && !linkedTemp)
        throw new Error("unsafe link count");
      return {
        text: await handle.readFile({ encoding: "utf8" }),
        linkedTemp,
      };
    } finally {
      await handle.close();
    }
  }

  private async checkStore(): Promise<void> {
    const dir = await this.directoryHandle();
    try {
      const file = await this.readFile("identity.json");
      if (!file) throw new Error("missing store identity");
      const identity = metadataSchema.parse(JSON.parse(file.text));
      if (
        identity.storeId !== this.storeId ||
        identity.dbEpoch !== this.dbEpoch
      )
        throw new Error("store identity mismatch");
    } finally {
      await dir.close();
    }
  }

  private async readAll(
    recoverPublishedLink = false,
  ): Promise<ClosureIntent[]> {
    await this.checkStore();
    const names = await readdir(this.directory);
    const intents: ClosureIntent[] = [];
    for (const name of names) {
      if (name === "identity.json" || tempNamePattern.test(name)) continue;
      if (!/^[0-9a-f-]{36}\.json$/.test(name))
        throw new Error("unexpected entry");
      const file = await this.readFile(name, recoverPublishedLink);
      if (!file) throw new Error("missing intent");
      const intent = intentSchema.parse(JSON.parse(file.text));
      if (`${intent.id}.json` !== name)
        throw new Error("intent identity mismatch");
      if (file.linkedTemp) {
        const dir = await this.directoryHandle();
        try {
          await unlink(file.linkedTemp);
          await dir.sync();
        } finally {
          await dir.close();
        }
      }
      intents.push(intent);
    }
    return intents;
  }

  /** Experimental scope: the coordinator holds its lock for the entire callback.
   * The scoped publisher must never escape the callback or run concurrently. */
  async withExclusivePublisher<T>(
    fn: (access: {
      scan: () => Promise<PendingResult>;
      scanRecover: () => Promise<PendingResult>;
      syncStore: () => Promise<Result<null>>;
      publish: (intent: AuthorizedClosureIntent) => Promise<RecordIntentResult>;
      ackExact: (intent: ClosureIntent) => Promise<AckIntentResult>;
    }) => Promise<T>,
  ): Promise<T> {
    return this.coordinator.withExclusiveLock(async (guard) => {
      let active = true;
      let busy = false;
      const scoped = new ClosureIntentJournal(
        this.directory,
        this.storeId,
        this.dbEpoch,
        {
          async withExclusiveLock(callback) {
            if (!active || busy)
              throw new Error("Publisher scope expired or busy");
            busy = true;
            try {
              return await callback(guard);
            } finally {
              busy = false;
            }
          },
        },
      );
      try {
        return await fn({
          scan: () => scoped.scanPending(),
          scanRecover: () => scoped.scanPendingRecovered(),
          syncStore: () => scoped.syncStore(),
          publish: (intent) => scoped.recordAuthorizedIntent(intent),
          ackExact: (intent) => scoped.ackExact(intent),
        });
      } finally {
        active = false;
      }
    });
  }

  /** Retry with the same ID and original fields while the intent is pending. */
  async recordAuthorizedIntent(
    input: AuthorizedClosureIntent,
  ): Promise<RecordIntentResult> {
    let publicationPossible = false;
    try {
      const intent = intentSchema.parse({ ...input, version: 1 });
      const encoded = JSON.stringify(intent);
      const name = `${intent.id}.json`;
      // A retry may already have published this ID. Only a missing entry rules it out.
      publicationPossible = true;
      return await this.coordinator.withExclusiveLock(async () => {
        await this.checkStore();
        const dir = await this.directoryHandle();
        let tempPath: string | undefined;
        try {
          const existing = await this.readFile(name, true);
          if (existing) {
            const stored = intentSchema.parse(JSON.parse(existing.text));
            if (stored.id !== intent.id)
              throw new Error("intent identity mismatch");
            if (JSON.stringify(stored) !== encoded)
              return { status: "conflict" } as const;
            if (existing.linkedTemp) await unlink(existing.linkedTemp);
            await dir.sync();
            return { status: "ok", value: stored } as const;
          }

          publicationPossible = false;
          const candidate = join(this.directory, `.tmp-${randomUUID()}`);
          const file = await open(
            candidate,
            constants.O_WRONLY |
              constants.O_CREAT |
              constants.O_EXCL |
              noFollow,
            0o600,
          );
          tempPath = candidate;
          try {
            await file.writeFile(encoded, "utf8");
            await file.sync();
          } finally {
            await file.close();
          }
          publicationPossible = true;
          await link(tempPath, join(this.directory, name));
          await unlink(tempPath);
          tempPath = undefined;
          await dir.sync();
          return { status: "ok", value: intent } as const;
        } finally {
          if (tempPath) {
            try {
              await unlink(tempPath);
            } catch {
              /* retain failure */
            }
          }
          await dir.close();
        }
      });
    } catch {
      return publicationPossible ? { status: "indeterminate" } : unavailable;
    }
  }

  async scanPending(): Promise<PendingResult> {
    try {
      return await this.coordinator.withExclusiveLock(async () => {
        const intents = await this.readAll();
        return intents.length
          ? { status: "pending", intents }
          : { status: "clear" };
      });
    } catch {
      return unavailable;
    }
  }

  private async scanPendingRecovered(): Promise<PendingResult> {
    try {
      return await this.coordinator.withExclusiveLock(async () => {
        const intents = await this.readAll(true);
        return intents.length
          ? { status: "pending", intents }
          : { status: "clear" };
      });
    } catch {
      return unavailable;
    }
  }

  private async syncStore(): Promise<Result<null>> {
    try {
      return await this.coordinator.withExclusiveLock(async () => {
        await this.checkStore();
        const dir = await this.directoryHandle();
        try {
          await dir.sync();
        } finally {
          await dir.close();
        }
        return { status: "ok", value: null } as const;
      });
    } catch {
      return unavailable;
    }
  }

  async getPending(sessionId: string): Promise<PendingResult> {
    try {
      uuid.parse(sessionId);
      return await this.coordinator.withExclusiveLock(async () => {
        const intents = (await this.readAll()).filter(
          (intent) => intent.sessionId === sessionId,
        );
        return intents.length
          ? { status: "pending", intents }
          : { status: "clear" };
      });
    } catch {
      return unavailable;
    }
  }

  async ackExact(input: ClosureIntent): Promise<AckIntentResult> {
    let removalPossible = false;
    try {
      const expected = intentSchema.parse(input);
      return await this.coordinator.withExclusiveLock(async (guard) => {
        const found = (await this.readAll()).find(
          (item) => item.id === expected.id,
        );
        if (
          (found && JSON.stringify(found) !== JSON.stringify(expected)) ||
          !(await guard.isIntentCommitted(expected))
        )
          return unavailable;
        const dir = await this.directoryHandle();
        try {
          if (found) {
            removalPossible = true;
            await unlink(join(this.directory, `${expected.id}.json`));
          }
          removalPossible = true;
          await dir.sync();
        } finally {
          await dir.close();
        }
        return { status: "ok", value: null } as const;
      });
    } catch {
      return removalPossible ? { status: "indeterminate" } : unavailable;
    }
  }

  async ack(intentId: string): Promise<AckIntentResult> {
    let removalPossible = false;
    try {
      uuid.parse(intentId);
      return await this.coordinator.withExclusiveLock(async (guard) => {
        const intent = (await this.readAll()).find(
          (item) => item.id === intentId,
        );
        if (!intent || !(await guard.isIntentCommitted(intent)))
          return unavailable;
        const dir = await this.directoryHandle();
        try {
          // A failed unlink, directory sync, close, or lock release can leave
          // the durable outcome unknown; callers must reconcile, not assume.
          removalPossible = true;
          await unlink(join(this.directory, `${intent.id}.json`));
          await dir.sync();
        } finally {
          await dir.close();
        }
        return { status: "ok", value: null } as const;
      });
    } catch {
      return removalPossible ? { status: "indeterminate" } : unavailable;
    }
  }
}
