import { chmod, mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ExperimentalAdmissionInterlock } from "../apps/backend/src/experimental-admission-interlock.js";
import { ExperimentalAdmissionSupervisor } from "../apps/backend/src/experimental-admission-supervisor.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function harness() {
  const verifyArmed = vi.fn(async () => true);
  const lock = {
    verifyArmed,
    run: async (work: () => Promise<unknown>) => work(),
  } as unknown as ExperimentalAdmissionInterlock;
  return { supervisor: new ExperimentalAdmissionSupervisor(lock), verifyArmed };
}
describe("experimental admission supervisor", () => {
  it.skipIf(process.platform !== "linux")(
    "blocks another process after SIGKILL",
    async () => {
      const directory = await mkdtemp(join(tmpdir(), "supervisor-process-"));
      let child: ReturnType<typeof spawn> | undefined;
      try {
        await chmod(directory, 0o700);
        const storeId = randomUUID(),
          dbEpoch = randomUUID();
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
        child = spawn(
          process.execPath,
          [
            "--experimental-transform-types",
            "tests/fixtures/admission-supervisor-child.mjs",
          ],
          {
            env: {
              ...process.env,
              INTERLOCK_TEST_OPTIONS: JSON.stringify(options),
            },
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        const activeChild = child;
        await new Promise<void>((resolve, reject) => {
          activeChild.stdout!.on("data", (chunk: Buffer) => {
            if (chunk.toString().includes("serving\n")) resolve();
          });
          activeChild.on("error", reject);
          activeChild.on("exit", (code) =>
            reject(new Error(`child exited ${code}`)),
          );
        });
        const opened =
          await ExperimentalAdmissionInterlock.openExisting(options);
        if (opened.status !== "ok") throw new Error("open failed");
        const other = new ExperimentalAdmissionSupervisor(opened.value);
        expect(await other.start()).toEqual({ status: "unavailable" });
        const exit = new Promise<void>((resolve) =>
          activeChild.once("exit", () => resolve()),
        );
        activeChild.kill("SIGKILL");
        await exit;
        const restarted =
          await ExperimentalAdmissionInterlock.openExisting(options);
        if (restarted.status !== "ok") throw new Error("open failed");
        expect(
          await new ExperimentalAdmissionSupervisor(restarted.value).start(),
        ).toEqual({ status: "unavailable" });
      } finally {
        child?.kill("SIGKILL");
        await rm(directory, { recursive: true, force: true });
      }
    },
  );
  it("serializes operations, seals immediately on stop, and waits for real completion", async () => {
    const { supervisor } = harness();
    expect(await supervisor.start()).toEqual({ status: "serving" });
    const gate = deferred<{ status: "clear"; value: number }>();
    const entered = deferred<void>();
    const first = supervisor.run(async () => {
      entered.resolve();
      return gate.promise;
    });
    expect(
      await supervisor.run(async () => ({ status: "clear", value: 2 })),
    ).toEqual({ status: "busy" });
    await entered.promise;
    let stopped = false;
    const stop = supervisor.stop().then(() => {
      stopped = true;
    });
    expect(
      await supervisor.run(async () => ({ status: "clear", value: 3 })),
    ).toEqual({ status: "unavailable" });
    await Promise.resolve();
    expect(stopped).toBe(false);
    gate.resolve({ status: "clear", value: 1 });
    expect(await first).toEqual({ status: "indeterminate" });
    await stop;
    expect(supervisor.getState()).toBe("CLOSED");
  });
  it("allows multiple clear operations but poisons on uncertainty, exception or lost authority", async () => {
    for (const failure of ["uncertain", "throw", "lost"]) {
      const { supervisor, verifyArmed } = harness();
      await supervisor.start();
      expect(
        await supervisor.run(async () => ({ status: "clear", value: 1 })),
      ).toEqual({ status: "ok", value: 1 });
      const result = await supervisor.run(async () => {
        if (failure === "throw") throw new Error("unknown commit");
        if (failure === "lost") verifyArmed.mockResolvedValue(false);
        return failure === "uncertain"
          ? { status: "uncertain" }
          : { status: "clear", value: 2 };
      });
      expect(result).toEqual({ status: "indeterminate" });
      expect(supervisor.getState()).toBe("POISONED");
      expect(
        await supervisor.run(async () => ({ status: "clear", value: 3 })),
      ).toEqual({ status: "unavailable" });
      await supervisor.stop();
    }
  });
  it("seals while arming and never starts work", async () => {
    const gate = deferred<void>();
    const lock = {
      run: async (work: () => Promise<unknown>) => {
        await gate.promise;
        return work();
      },
    } as unknown as ExperimentalAdmissionInterlock;
    const supervisor = new ExperimentalAdmissionSupervisor(lock);
    const starting = supervisor.start();
    const stopping = supervisor.stop();
    gate.resolve();
    expect(await starting).toEqual({ status: "unavailable" });
    await stopping;
    expect(supervisor.getState()).toBe("CLOSED");
  });
  it.each(["blocked", "unavailable", "rejected"] as const)(
    "settles startup when stopped during arming and interlock settles as %s without admission",
    async (outcome) => {
      const gate = deferred<void>();
      const lock = {
        run: async () => {
          await gate.promise;
          if (outcome === "rejected") throw new Error("Interlock failed");
          return { status: outcome };
        },
      } as unknown as ExperimentalAdmissionInterlock;
      const supervisor = new ExperimentalAdmissionSupervisor(lock);
      const starting = supervisor.start();
      const stopping = supervisor.stop();
      expect(supervisor.getState()).toBe("DRAINING");

      gate.resolve();
      await stopping;

      const startup = await Promise.race([
        starting,
        new Promise((resolve) => setImmediate(() => resolve("pending"))),
      ]);
      expect(startup).toEqual({ status: "unavailable" });
      expect(supervisor.getState()).toBe(
        outcome === "rejected" ? "POISONED" : "CLOSED",
      );
    },
  );
  it.skipIf(process.platform !== "linux")(
    "retains reservation and detects removed marker during work",
    async () => {
      const directory = await mkdtemp(join(tmpdir(), "supervisor-"));
      try {
        await chmod(directory, 0o700);
        const storeId = randomUUID();
        const dbEpoch = randomUUID();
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
        const opened =
          await ExperimentalAdmissionInterlock.openExisting(options);
        if (opened.status !== "ok") throw new Error("open failed");
        const supervisor = new ExperimentalAdmissionSupervisor(opened.value);
        expect(await supervisor.start()).toEqual({ status: "serving" });
        const competitor =
          await ExperimentalAdmissionInterlock.openExisting(options);
        if (competitor.status !== "ok") throw new Error("open failed");
        expect(
          await competitor.value.run(async () => ({
            status: "clear",
            value: 0,
          })),
        ).toEqual({ status: "blocked" });
        expect(
          await supervisor.run(async () => ({ status: "clear", value: 1 })),
        ).toEqual({ status: "ok", value: 1 });
        expect(
          await supervisor.run(async () => {
            await rmdir(join(directory, "armed"));
            return { status: "clear", value: 2 };
          }),
        ).toEqual({ status: "indeterminate" });
        expect(supervisor.getState()).toBe("POISONED");
        await supervisor.stop();
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  );
});
