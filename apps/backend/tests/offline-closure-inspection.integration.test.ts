import { randomUUID } from "node:crypto";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inspectOfflineClosures } from "../src/offline-closure-inspection.js";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test"
)
  throw new Error("Isolated synthetic database required");
const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: url,
    options: "-c search_path=offline_closure_inspection",
  }),
});
const storeId = randomUUID(),
  dbEpoch = randomUUID(),
  ownerId = randomUUID();
let root = "",
  journal = "",
  interlock = "",
  schemaCreated = false;
const opts = () => ({
  prisma,
  directory: journal,
  interlockDirectory: interlock,
  expectedStoreId: storeId,
  expectedDbEpoch: dbEpoch,
});
const intent = () => ({
  version: 1 as const,
  id: randomUUID(),
  sessionId: randomUUID(),
  action: "LOGOUT" as const,
  occurredAt: "2026-12-08T00:00:00.000Z",
  actorUserId: null,
  actorSessionId: null,
});
async function put(item: ReturnType<typeof intent>) {
  await writeFile(join(journal, `${item.id}.json`), JSON.stringify(item), {
    mode: 0o600,
  });
}
async function snapshot() {
  const names = (await readdir(journal)).sort();
  return {
    names,
    bytes: await Promise.all(
      names.map((name) => readFile(join(journal, name), "hex")),
    ),
    interlock: (await readdir(interlock)).sort(),
    operations:
      await prisma.$queryRaw`SELECT * FROM closure_operation ORDER BY id`,
    audits:
      await prisma.$queryRaw`SELECT * FROM session_security_audit ORDER BY id`,
    sessions: await prisma.$queryRaw`SELECT * FROM auth_sessions ORDER BY id`,
  };
}
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "offline-inspection-"));
  journal = join(root, "journal");
  interlock = join(root, "interlock");
  await mkdir(journal, { mode: 0o700 });
  await mkdir(interlock, { mode: 0o700 });
  await mkdir(join(interlock, "armed"), { mode: 0o700 });
  for (const dir of [journal, interlock])
    await writeFile(
      join(dir, "identity.json"),
      JSON.stringify({ version: 1, storeId, dbEpoch }),
      { mode: 0o600 },
    );
  await prisma.$executeRaw`CREATE SCHEMA offline_closure_inspection`;
  schemaCreated = true;
  await prisma.$executeRaw`CREATE TABLE auth_sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, revoked_at timestamptz(3))`;
  await prisma.$executeRaw`CREATE TABLE session_security_audit (id uuid PRIMARY KEY, owner_id uuid NOT NULL, session_id uuid NOT NULL, actor_user_id uuid, actor_session_id uuid, action text NOT NULL, occurred_at timestamptz(3) NOT NULL)`;
  await prisma.$executeRaw`CREATE TABLE closure_operation (id uuid PRIMARY KEY, content text NOT NULL, audit_id uuid NOT NULL)`;
});
beforeEach(async () => {
  for (const name of await readdir(journal))
    if (name !== "identity.json")
      await rm(join(journal, name), { recursive: true });
  await chmod(join(interlock, "armed"), 0o700);
  await prisma.$executeRaw`DELETE FROM closure_operation`;
  await prisma.$executeRaw`DELETE FROM session_security_audit`;
  await prisma.$executeRaw`DELETE FROM auth_sessions`;
});
afterAll(async () => {
  if (schemaCreated) {
    await prisma.$executeRaw`DROP TABLE closure_operation, session_security_audit, auth_sessions`;
    await prisma.$executeRaw`DROP SCHEMA offline_closure_inspection`;
  }
  await prisma.$disconnect();
  if (root) await rm(root, { recursive: true, force: true });
});

describe.skipIf(process.platform !== "linux")(
  "offline closure inspection",
  () => {
    it("never grants reopening for an empty journal", async () => {
      const before = await snapshot();
      expect(await inspectOfflineClosures(opts())).toEqual({
        status: "inspected",
        entries: [],
        counts: { committed: 0, absent: 0, conflict: 0, incomplete: 0 },
        reopeningAuthorized: false,
      });
      expect(await snapshot()).toEqual(before);
    });
    it("inventories exact, absent, conflicting, linked and orphaned entries without changing bytes, names or database rows", async () => {
      const committed = intent(),
        absent = intent(),
        conflict = intent();
      for (const item of [committed, absent, conflict]) await put(item);
      for (const item of [committed, conflict]) {
        const audit = randomUUID();
        await prisma.$executeRaw`INSERT INTO auth_sessions VALUES (${item.sessionId}::uuid, ${ownerId}::uuid, ${new Date(item.occurredAt)})`;
        await prisma.$executeRaw`INSERT INTO session_security_audit VALUES (${audit}::uuid, ${ownerId}::uuid, ${item.sessionId}::uuid, NULL, NULL, ${item.action}, ${new Date(item.occurredAt)})`;
        await prisma.$executeRaw`INSERT INTO closure_operation VALUES (${item.id}::uuid, ${item === committed ? JSON.stringify(item) : "different"}, ${audit}::uuid)`;
      }
      const linked = `.tmp-${randomUUID()}`,
        orphan = `.tmp-${randomUUID()}`;
      await link(join(journal, `${committed.id}.json`), join(journal, linked));
      await writeFile(join(journal, orphan), "partial", { mode: 0o600 });
      await writeFile(join(journal, "unexpected"), "evidence", { mode: 0o600 });
      const before = await snapshot();
      const result = await inspectOfflineClosures(opts());
      expect(result.status).toBe("inspected");
      if (result.status !== "inspected") throw new Error("inspection failed");
      expect(result.counts).toEqual({
        committed: 1,
        absent: 1,
        conflict: 1,
        incomplete: 3,
      });
      expect(result.entries).toContainEqual({
        name: linked,
        classification: "incomplete",
        kind: "temporary-linked",
      });
      expect(result.entries).toContainEqual({
        name: orphan,
        classification: "incomplete",
        kind: "temporary-orphan",
      });
      expect(result.reopeningAuthorized).toBe(false);
      expect(await snapshot()).toEqual(before);
    });
    it("rejects mismatched identity, unsafe marker and query failures", async () => {
      expect(
        await inspectOfflineClosures({
          ...opts(),
          expectedDbEpoch: randomUUID(),
        }),
      ).toEqual({ status: "unavailable" });
      await chmod(join(interlock, "armed"), 0o755);
      expect(await inspectOfflineClosures(opts())).toEqual({
        status: "unavailable",
      });
      await chmod(join(interlock, "armed"), 0o700);
      const item = intent();
      await put(item);
      await prisma.$executeRaw`ALTER TABLE closure_operation RENAME TO closure_operation_unavailable`;
      try {
        expect(await inspectOfflineClosures(opts())).toEqual({
          status: "unavailable",
        });
      } finally {
        await prisma.$executeRaw`ALTER TABLE closure_operation_unavailable RENAME TO closure_operation`;
      }
      expect(await readFile(join(journal, `${item.id}.json`), "utf8")).toBe(
        JSON.stringify(item),
      );
    });
    it("refuses a symlink marker", async () => {
      await rm(join(interlock, "armed"), { recursive: true });
      await symlink(journal, join(interlock, "armed"));
      try {
        expect(await inspectOfflineClosures(opts())).toEqual({
          status: "unavailable",
        });
      } finally {
        await rm(join(interlock, "armed"));
        await mkdir(join(interlock, "armed"), { mode: 0o700 });
      }
    });
  },
);
