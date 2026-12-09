import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, mkdtemp, open, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExperimentalAdmissionInterlock } from "../apps/backend/src/experimental-admission-interlock.js";

vi.mock(import("node:fs/promises"), async (original) => {
  const actual = await original();
  return { ...actual, open: vi.fn(actual.open) };
});
let directory = "";
const storeId = randomUUID();
const dbEpoch = randomUUID();
async function setup() {
  directory = await mkdtemp(join(tmpdir(), "admission-interlock-"));
  await chmod(directory, 0o700);
  await writeFile(
    join(directory, "identity.json"),
    JSON.stringify({ version: 1, storeId, dbEpoch }),
    { mode: 0o600 },
  );
  const options = {
    directory,
    expectedStoreId: storeId,
    expectedDbEpoch: dbEpoch,
  };
  const opened = await ExperimentalAdmissionInterlock.openExisting(options);
  if (opened.status !== "ok") throw new Error("open failed");
  return { lock: opened.value, options };
}
afterEach(async () => {
  vi.mocked(open).mockReset();
  if (directory) await rm(directory, { recursive: true, force: true });
});

describe("experimental admission interlock", () => {
  it.skipIf(process.platform !== "linux")(
    "blocks other processes during work and after SIGKILL until offline reconciliation",
    async () => {
      const { lock, options } = await setup();
      const child = spawn(
        process.execPath,
        [
          "--experimental-transform-types",
          "tests/fixtures/admission-interlock-child.mjs",
        ],
        {
          env: {
            ...process.env,
            INTERLOCK_TEST_OPTIONS: JSON.stringify(options),
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      try {
        await new Promise<void>((resolve, reject) => {
          child.stdout.setEncoding("utf8");
          child.stdout.on("data", (chunk: string) => {
            if (chunk.includes("armed\n")) resolve();
          });
          child.on("error", reject);
          child.on("exit", (code) => reject(new Error(`child exited ${code}`)));
        });
        const work = vi.fn(async () => ({
          status: "clear" as const,
          value: true,
        }));
        expect(await lock.run(work)).toEqual({ status: "blocked" });
        const competitors = await Promise.all(
          Array.from(
            { length: 3 },
            () =>
              new Promise<string>((resolve, reject) => {
                const contender = spawn(
                  process.execPath,
                  [
                    "--experimental-transform-types",
                    "tests/fixtures/admission-interlock-child.mjs",
                  ],
                  {
                    env: {
                      ...process.env,
                      INTERLOCK_TEST_OPTIONS: JSON.stringify(options),
                    },
                    stdio: ["ignore", "pipe", "pipe"],
                  },
                );
                let output = "";
                contender.stdout.setEncoding("utf8");
                contender.stdout.on("data", (chunk: string) => {
                  output += chunk;
                });
                contender.on("error", reject);
                contender.on("exit", (code) =>
                  code === 0
                    ? resolve(output.trim())
                    : reject(new Error(`contender exited ${code}`)),
                );
              }),
          ),
        );
        expect(competitors).toEqual(["blocked", "blocked", "blocked"]);
        const exited = new Promise((resolve) => child.once("exit", resolve));
        child.kill("SIGKILL");
        await exited;
        const restarted =
          await ExperimentalAdmissionInterlock.openExisting(options);
        if (restarted.status !== "ok") throw new Error("restart failed");
        expect(await restarted.value.run(work)).toEqual({ status: "blocked" });
        expect(work).not.toHaveBeenCalled();
        // Simulated offline operator after stopping all participants and reconciliation.
        await rmdir(join(directory, "armed"));
        const dir = await open(directory, "r");
        await dir.sync();
        await dir.close();
        expect(await restarted.value.run(work)).toEqual({
          status: "ok",
          value: true,
        });
        expect(await restarted.value.run(work)).toEqual({ status: "blocked" });
      } finally {
        child.kill("SIGKILL");
      }
    },
  );
  it.skipIf(process.platform !== "linux")(
    "retains marker after uncertain work and rejects identity mismatch",
    async () => {
      const { lock, options } = await setup();
      expect(await lock.run(async () => ({ status: "uncertain" }))).toEqual({
        status: "indeterminate",
      });
      expect(
        await lock.run(async () => ({ status: "clear", value: 1 })),
      ).toEqual({ status: "blocked" });
      expect(
        await ExperimentalAdmissionInterlock.openExisting({
          ...options,
          expectedDbEpoch: randomUUID(),
        }),
      ).toEqual({ status: "unavailable" });
    },
  );
  it.skipIf(process.platform !== "linux")(
    "does not admit work when the prearm sync fails",
    async () => {
      const { lock } = await setup();
      const actualOpen =
        await vi.importActual<typeof import("node:fs/promises")>(
          "node:fs/promises",
        );
      vi.mocked(open).mockImplementation(async (...args) => {
        const handle = await actualOpen.open(...args);
        if (args[0] === directory) {
          const realSync = handle.sync.bind(handle);
          let count = 0;
          handle.sync = async () => {
            if (++count === 1) throw new Error("sync failure");
            return realSync();
          };
        }
        return handle;
      });
      const work = vi.fn(async () => ({
        status: "clear" as const,
        value: true,
      }));
      expect(await lock.run(work)).toEqual({ status: "indeterminate" });
      expect(work).not.toHaveBeenCalled();
      expect(await lock.run(work)).toEqual({ status: "blocked" });
    },
  );
  it.skipIf(process.platform === "linux")(
    "fails closed on unsupported platforms",
    async () => {
      expect(
        await ExperimentalAdmissionInterlock.openExisting({
          directory: ".",
          expectedStoreId: storeId,
          expectedDbEpoch: dbEpoch,
        }),
      ).toEqual({ status: "unavailable" });
    },
  );
});
