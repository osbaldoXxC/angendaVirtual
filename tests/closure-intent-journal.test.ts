import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  chmod,
  link,
  mkdtemp,
  open,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ClosureIntentJournal,
  type ClosureJournalCoordinator,
} from "../apps/backend/src/closure-intent-journal.js";

vi.mock(import("node:fs/promises"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, open: vi.fn(actual.open) };
});

let directory = "";
let committed = false;
const coordinator: ClosureJournalCoordinator = {
  async withExclusiveLock(fn) {
    return fn({
      async isIntentCommitted() {
        return committed;
      },
    });
  },
};
const storeId = randomUUID();
const dbEpoch = randomUUID();
const sessionId = randomUUID();
const newIntent = (id = randomUUID()) => ({
  id,
  sessionId,
  action: "LOGOUT" as const,
  occurredAt: "2026-12-08T00:00:00.000Z",
  actorUserId: null,
  actorSessionId: null,
});

async function setup() {
  directory = await mkdtemp(join(tmpdir(), "closure-journal-"));
  await chmod(directory, 0o700);
  await writeFile(
    join(directory, "identity.json"),
    JSON.stringify({ version: 1, storeId, dbEpoch }),
    { mode: 0o600 },
  );
  return ClosureIntentJournal.openExisting({
    directory,
    expectedStoreId: storeId,
    expectedDbEpoch: dbEpoch,
    coordinator,
  });
}
afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  committed = false;
  vi.mocked(open).mockReset();
});

describe("closure intent journal", () => {
  it.skipIf(process.platform !== "linux")(
    "retries the same record after publishers are killed before returning",
    async () => {
      const opened = await setup();
      if (opened.status !== "ok") throw new Error("store unavailable");
      const operationIds = Array.from({ length: 4 }, () => randomUUID());
      const children = operationIds.map((id) =>
        spawn(
          process.execPath,
          [
            "--experimental-transform-types",
            "tests/fixtures/closure-journal-child.mjs",
          ],
          {
            env: {
              ...process.env,
              JOURNAL_TEST_OPTIONS: JSON.stringify({
                id,
                directory,
                expectedStoreId: storeId,
                expectedDbEpoch: dbEpoch,
                sessionId,
              }),
            },
            stdio: ["ignore", "pipe", "pipe"],
          },
        ),
      );
      try {
        const ids = await Promise.all(
          children.map(
            (child) =>
              new Promise<string>((resolve, reject) => {
                let output = "";
                let errors = "";
                child.stderr.setEncoding("utf8");
                child.stderr.on("data", (chunk: string) => {
                  errors += chunk;
                });
                child.stdout.setEncoding("utf8");
                child.stdout.on("data", (chunk: string) => {
                  output += chunk;
                  if (output.includes("\n")) resolve(output.trim());
                });
                child.on("error", reject);
                child.on("exit", (code) =>
                  reject(new Error(`child exited ${code}: ${errors}`)),
                );
              }),
          ),
        );
        await Promise.all(
          children.map(
            (child) =>
              new Promise<void>((resolve) => {
                child.once("exit", () => resolve());
                child.kill("SIGKILL");
              }),
          ),
        );
        const pending = await opened.value.scanPending();
        expect(pending.status).toBe("pending");
        if (pending.status !== "pending") throw new Error("missing records");
        expect(pending.intents.map((intent) => intent.id).sort()).toEqual(
          [...operationIds].sort(),
        );
        expect(ids.sort()).toEqual([...operationIds].sort());
        const retry = newIntent(operationIds[0]);
        expect(await opened.value.recordAuthorizedIntent(retry)).toEqual({
          status: "ok",
          value: { ...retry, version: 1 },
        });
        expect(await opened.value.scanPending()).toEqual(pending);
      } finally {
        for (const child of children)
          if (child.exitCode === null && child.signalCode === null)
            child.kill("SIGKILL");
      }
    },
    30000,
  );
  it.skipIf(process.platform !== "linux")(
    "reports unavailable when file sync fails before publication",
    async () => {
      const opened = await setup();
      if (opened.status !== "ok") throw new Error("store unavailable");
      const journal = opened.value;
      const intent = newIntent();
      const actual =
        await vi.importActual<typeof import("node:fs/promises")>(
          "node:fs/promises",
        );
      vi.mocked(open).mockImplementation(async (...args) => {
        const handle = await actual.open(...args);
        if (String(args[0]).startsWith(join(directory, ".tmp-"))) {
          vi.spyOn(handle, "sync").mockRejectedValue(new Error("sync failed"));
        }
        return handle;
      });
      expect(await journal.recordAuthorizedIntent(intent)).toEqual({
        status: "unavailable",
      });
      expect(await journal.scanPending()).toEqual({ status: "clear" });
      vi.mocked(open).mockReset();
      expect(await journal.recordAuthorizedIntent(intent)).toEqual({
        status: "ok",
        value: { ...intent, version: 1 },
      });
    },
  );
  it.skipIf(process.platform === "linux")(
    "fails closed on unsupported platforms",
    async () => {
      expect((await setup()).status).toBe("unavailable");
    },
  );
  it.skipIf(process.platform !== "linux")(
    "persists and only acknowledges an exact committed intent",
    async () => {
      const opened = await setup();
      expect(opened.status).toBe("ok");
      if (opened.status !== "ok") throw new Error("store unavailable");
      const journal = opened.value;
      expect(await journal.getPending(sessionId)).toEqual({ status: "clear" });
      const recorded = await journal.recordAuthorizedIntent(newIntent());
      expect(recorded.status).toBe("ok");
      if (recorded.status !== "ok") throw new Error("write failed");
      expect(await journal.ack(recorded.value.id)).toEqual({
        status: "unavailable",
      });
      const reopened = await ClosureIntentJournal.openExisting({
        directory,
        expectedStoreId: storeId,
        expectedDbEpoch: dbEpoch,
        coordinator,
      });
      if (reopened.status !== "ok") throw new Error("reopen failed");
      expect(await reopened.value.scanPending()).toEqual({
        status: "pending",
        intents: [recorded.value],
      });
      expect(await reopened.value.getPending(randomUUID())).toEqual({
        status: "clear",
      });
      committed = true;
      expect(await reopened.value.ack(recorded.value.id)).toEqual({
        status: "ok",
        value: null,
      });
      expect(await journal.scanPending()).toEqual({ status: "clear" });
    },
  );
  it.skipIf(process.platform !== "linux")(
    "reports uncertain acknowledgement when directory sync fails after unlink",
    async () => {
      const opened = await setup();
      if (opened.status !== "ok") throw new Error("store unavailable");
      const intent = newIntent();
      expect((await opened.value.recordAuthorizedIntent(intent)).status).toBe(
        "ok",
      );
      committed = true;
      const actual =
        await vi.importActual<typeof import("node:fs/promises")>(
          "node:fs/promises",
        );
      vi.mocked(open).mockImplementation(async (...args) => {
        const handle = await actual.open(...args);
        if (args[0] === directory)
          vi.spyOn(handle, "sync").mockRejectedValue(new Error("sync failed"));
        return handle;
      });
      expect(await opened.value.ack(intent.id)).toEqual({
        status: "indeterminate",
      });
      vi.mocked(open).mockReset();
      expect(await opened.value.scanPending()).toEqual({ status: "clear" });
      expect(await opened.value.ack(intent.id)).toEqual({
        status: "unavailable",
      });
    },
  );
  it.skipIf(process.platform !== "linux")(
    "retries after directory sync fails and refuses conflicting content",
    async () => {
      const opened = await setup();
      if (opened.status !== "ok") throw new Error("store unavailable");
      const journal = opened.value;
      const intent = newIntent();
      const actual =
        await vi.importActual<typeof import("node:fs/promises")>(
          "node:fs/promises",
        );
      const syncFailure = vi.fn().mockRejectedValue(new Error("sync failed"));
      vi.mocked(open).mockImplementation(async (...args) => {
        const handle = await actual.open(...args);
        if (args[0] === directory)
          vi.spyOn(handle, "sync").mockImplementation(syncFailure);
        return handle;
      });
      expect(await journal.recordAuthorizedIntent(intent)).toEqual({
        status: "indeterminate",
      });
      expect(syncFailure).toHaveBeenCalledTimes(1);
      const path = join(directory, `${intent.id}.json`);
      const before = await readFile(path, "utf8");
      const beforeStat = await stat(path);
      expect(await journal.recordAuthorizedIntent(intent)).toEqual({
        status: "indeterminate",
      });
      expect(syncFailure).toHaveBeenCalledTimes(2);
      vi.mocked(open).mockReset();
      expect(
        await journal.recordAuthorizedIntent({
          ...intent,
          action: "REFRESH_REPLAY",
        }),
      ).toEqual({ status: "conflict" });
      expect(await journal.recordAuthorizedIntent(intent)).toEqual({
        status: "ok",
        value: { ...intent, version: 1 },
      });
      expect(await readFile(path, "utf8")).toBe(before);
      expect((await stat(path)).ino).toBe(beforeStat.ino);
      expect((await readdir(directory)).sort()).toEqual(
        [`${intent.id}.json`, "identity.json"].sort(),
      );
    },
  );
  it.skipIf(process.platform !== "linux")(
    "recovers the exact linked record left between link and unlink",
    async () => {
      const opened = await setup();
      if (opened.status !== "ok") throw new Error("store unavailable");
      const intent = newIntent();
      const pending = { ...intent, version: 1 };
      const temporary = join(directory, `.tmp-${randomUUID()}`);
      const record = join(directory, `${intent.id}.json`);
      await writeFile(temporary, JSON.stringify(pending), { mode: 0o600 });
      await link(temporary, record);
      expect(await opened.value.scanPending()).toEqual({
        status: "unavailable",
      });
      expect(
        await opened.value.recordAuthorizedIntent({
          ...intent,
          sessionId: randomUUID(),
        }),
      ).toEqual({ status: "conflict" });
      expect((await stat(temporary)).nlink).toBe(2);
      expect(await opened.value.recordAuthorizedIntent(intent)).toEqual({
        status: "ok",
        value: pending,
      });
      expect((await stat(record)).nlink).toBe(1);
      await expect(stat(temporary)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await opened.value.scanPending()).toEqual({
        status: "pending",
        intents: [pending],
      });
    },
  );
  it.skipIf(process.platform !== "linux")(
    "rejects wrong identity, unsafe permissions and corrupt records",
    async () => {
      const opened = await setup();
      if (opened.status !== "ok") throw new Error("store unavailable");
      expect(
        await ClosureIntentJournal.openExisting({
          directory,
          expectedStoreId: storeId,
          expectedDbEpoch: randomUUID(),
          coordinator,
        }),
      ).toEqual({ status: "unavailable" });
      await writeFile(join(directory, `${randomUUID()}.json`), "invalid", {
        mode: 0o600,
      });
      expect(await opened.value.scanPending()).toEqual({
        status: "unavailable",
      });
      await chmod(directory, 0o755);
      expect(await opened.value.scanPending()).toEqual({
        status: "unavailable",
      });
    },
  );
});
