import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  parseClosureIntent,
  type AuthorizedClosureIntent,
  type ClosureIntent,
} from "./closure-intent-journal.js";
import { lookupClosureIntent } from "./durable-experimental-closure.js";

const uuid = z.string().uuid();
const identity = z.strictObject({
  version: z.literal(1),
  storeId: uuid,
  dbEpoch: uuid,
});
const finalName = /^[0-9a-f-]{36}\.json$/;
const temporaryName = /^\.tmp-[0-9a-f-]{36}$/;
type Classification = "committed" | "absent" | "conflict" | "incomplete";
export type OfflineClosureInspection =
  | {
      status: "inspected";
      entries: Array<{
        name: string;
        classification: Classification;
        kind: "record" | "temporary-linked" | "temporary-orphan" | "unknown";
      }>;
      counts: Record<Classification, number>;
      reopeningAuthorized: false;
    }
  | { status: "unavailable" };

type Options = {
  prisma: PrismaClient;
  directory: string;
  interlockDirectory: string;
  expectedStoreId: string;
  expectedDbEpoch: string;
  expectedSealedGeneration?: string;
};

async function directory(path: string) {
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    const info = await handle.stat();
    if (
      !info.isDirectory() ||
      (info.mode & 0o7777) !== 0o700 ||
      info.uid !== process.getuid?.()
    )
      throw new Error("Unsafe directory");
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function readRegular(path: string, links: number[]) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (
      !info.isFile() ||
      (info.mode & 0o7777) !== 0o600 ||
      info.uid !== process.getuid?.() ||
      !links.includes(info.nlink) ||
      info.size > 4096
    )
      throw new Error("Unsafe file");
    return { text: await handle.readFile("utf8"), info };
  } finally {
    await handle.close();
  }
}

async function checkIdentity(path: string, storeId: string, dbEpoch: string) {
  const { text } = await readRegular(join(path, "identity.json"), [1]);
  const value = identity.parse(JSON.parse(text));
  if (value.storeId !== storeId || value.dbEpoch !== dbEpoch)
    throw new Error("Identity mismatch");
}

/** Offline diagnostic only. The advisory lock covers cooperating writers, not external changes or rollback of storage. */
export async function inspectOfflineClosures(
  options: Options,
): Promise<OfflineClosureInspection> {
  try {
    if (process.platform !== "linux" || !constants.O_NOFOLLOW)
      return { status: "unavailable" };
    const storeId = uuid.parse(options.expectedStoreId);
    const dbEpoch = uuid.parse(options.expectedDbEpoch);
    return await options.prisma.$transaction(
      async (tx): Promise<OfflineClosureInspection> => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(1094927428, 1129074515)`;
        if (options.expectedSealedGeneration !== undefined) {
          const generation = uuid.parse(options.expectedSealedGeneration);
          const rows = await tx.$queryRaw<Array<{ present: boolean }>>`
            SELECT true AS present FROM experimental_generation_fence
            WHERE singleton = true AND store_id = ${storeId}::uuid
              AND db_epoch = ${dbEpoch}::uuid AND generation = ${generation}::uuid
              AND state = 'SEALED'`;
          if (rows.length !== 1) throw new Error("Sealed generation mismatch");
        }
        const journal = await directory(options.directory);
        try {
          const interlock = await directory(options.interlockDirectory);
          try {
            await checkIdentity(options.directory, storeId, dbEpoch);
            await checkIdentity(options.interlockDirectory, storeId, dbEpoch);
            const marker = await directory(
              join(options.interlockDirectory, "armed"),
            );
            await marker.close();
            const interlockNames = await readdir(options.interlockDirectory);
            if (
              interlockNames.some(
                (name) => name !== "identity.json" && name !== "armed",
              )
            )
              throw new Error("Unexpected interlock entry");
            const names = (await readdir(options.directory)).sort();
            const stats = new Map<string, Awaited<ReturnType<typeof lstat>>>();
            for (const name of names)
              if (name !== "identity.json")
                stats.set(name, await lstat(join(options.directory, name)));
            const entries: Extract<
              OfflineClosureInspection,
              { status: "inspected" }
            >["entries"] = [];
            for (const name of names) {
              if (name === "identity.json") continue;
              const info = stats.get(name)!;
              if (temporaryName.test(name)) {
                const linked = [...stats].some(
                  ([other, stat]) =>
                    finalName.test(other) &&
                    stat.dev === info.dev &&
                    stat.ino === info.ino,
                );
                entries.push({
                  name,
                  classification: "incomplete",
                  kind: linked ? "temporary-linked" : "temporary-orphan",
                });
              } else if (finalName.test(name)) {
                let classification: Classification = "incomplete";
                let intent: ClosureIntent | undefined;
                try {
                  const linked = [...stats].some(
                    ([other, stat]) =>
                      temporaryName.test(other) &&
                      stat.dev === info.dev &&
                      stat.ino === info.ino,
                  );
                  const file = await readRegular(
                    join(options.directory, name),
                    linked ? [1, 2] : [1],
                  );
                  if (file.info.dev !== info.dev || file.info.ino !== info.ino)
                    throw new Error("Entry changed");
                  const value: unknown = JSON.parse(file.text);
                  if (
                    !value ||
                    typeof value !== "object" ||
                    !("version" in value) ||
                    value.version !== 1
                  )
                    throw new Error("Invalid version");
                  intent = parseClosureIntent(
                    value as unknown as AuthorizedClosureIntent,
                  );
                  if (`${intent.id}.json` !== name)
                    throw new Error("Wrong name");
                } catch {
                  // Preserve unsafe or malformed records as incomplete evidence.
                  intent = undefined;
                }
                if (intent)
                  classification = await lookupClosureIntent(tx, intent);
                entries.push({ name, classification, kind: "record" });
              } else
                entries.push({
                  name,
                  classification: "incomplete",
                  kind: "unknown",
                });
            }
            const counts = {
              committed: 0,
              absent: 0,
              conflict: 0,
              incomplete: 0,
            };
            for (const entry of entries) counts[entry.classification]++;
            return {
              status: "inspected",
              entries,
              counts,
              reopeningAuthorized: false,
            };
          } finally {
            await interlock.close();
          }
        } finally {
          await journal.close();
        }
      },
      { timeout: 30000 },
    );
  } catch {
    return { status: "unavailable" };
  }
}
