import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { expect, it } from "vitest";
import { pythonTextInference } from "../src/nlu-python-worker.js";
import { createNluAdmissionExperiment } from "../src/nlu-redis-coordinator.js";

const executable = process.env.AGENDA_SYNTHETIC_PYTHON;
const fixture = [
  "import json, os, pathlib, sys, time",
  "json.load(sys.stdin)",
  "pathlib.Path(os.environ['LOCALAPPDATA'], 'pid').write_text(str(os.getpid()))",
  "time.sleep(30)",
].join("\n");

async function waitForPid(path: string): Promise<number> {
  const until = Date.now() + 5_000;
  while (Date.now() < until) {
    try {
      const pid = Number(await readFile(path, "utf8"));
      if (Number.isSafeInteger(pid) && pid > 0) return pid;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await wait(20);
  }
  throw new Error("Synthetic inference subprocess did not start");
}

it.skipIf(!executable)(
  "waits for the actual inference subprocess to close before acknowledging cancellation",
  async () => {
    if (!executable || !isAbsolute(executable))
      throw new Error("Use the absolute path of a local Python executable");
    const check = spawnSync(executable, ["--version"], { timeout: 1000 });
    expect(check.status).toBe(0);

    const root = await mkdtemp(join(tmpdir(), "agenda-ml08-stop-"));
    const controller = new AbortController();
    const jobId = randomUUID();
    const grantId = randomUUID();
    let pid = 0;
    let stopReports = 0;
    let finished: Promise<unknown> | undefined;
    const queue = createNluAdmissionExperiment(
      {
        async eval(_script, _keys, args) {
          if (args[0] === "cancel") return "cancellation-pending";
          if (args[0] !== "stopped")
            throw new Error("Unexpected Redis operation");
          expect(args).toEqual(["stopped", jobId, grantId]);
          expect(pid).toBeGreaterThan(0);
          expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
          stopReports++;
          return "released";
        },
      },
      randomUUID(),
    );
    try {
      const source = join(root, "agenda_nlu");
      await mkdir(source);
      await writeFile(join(source, "__init__.py"), "");
      await writeFile(join(source, "text_turn.py"), fixture);
      const infer = pythonTextInference(executable, root, root);
      finished = infer("Cita ficticia", {
        deadline: Date.now() + 15_000,
        signal: controller.signal,
        isCurrent: async () => !controller.signal.aborted,
      });
      pid = await waitForPid(join(root, "pid"));
      expect(() => process.kill(pid, 0)).not.toThrow();
      await expect(queue.cancel(jobId, randomUUID())).resolves.toBe(
        "cancellation-pending",
      );
      expect(stopReports).toBe(0);
      controller.abort();
      await expect(finished).resolves.toBeNull();
      await expect(queue.confirmStopped(jobId, grantId)).resolves.toBe(
        "released",
      );
      expect(stopReports).toBe(1);
    } finally {
      controller.abort();
      await finished;
      await rm(root, { recursive: true });
    }
  },
  20_000,
);
