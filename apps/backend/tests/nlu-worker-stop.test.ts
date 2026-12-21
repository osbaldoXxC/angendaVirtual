import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { connect } from "node:net";
import { isAbsolute, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { expect, it } from "vitest";
import { pythonTextInference } from "../src/nlu-python-worker.js";
import { createNluAdmissionExperiment } from "../src/nlu-redis-coordinator.js";

const executable = process.env.AGENDA_SYNTHETIC_PYTHON;
const liveRedisPort = process.env.AGENDA_SYNTHETIC_REDIS_PORT;

function evaluateInLocalRedis(
  port: number,
  script: string,
  keys: readonly string[],
  args: readonly string[],
): Promise<unknown> {
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
    throw new Error("Expected a disposable Redis port");
  const parts = ["EVAL", script, String(keys.length), ...keys, ...args];
  const command =
    "*" +
    parts.length +
    "\r\n" +
    parts
      .map((part) => "$" + Buffer.byteLength(part) + "\r\n" + part + "\r\n")
      .join("");
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => socket.write(command));
    let reply = "";
    socket.setEncoding("utf8");
    socket.setTimeout(3_000, () =>
      socket.destroy(new Error("Redis reply timed out")),
    );
    socket.once("error", reject);
    socket.once("end", () => reject(new Error("Incomplete Redis reply")));
    socket.on("data", (part: string) => {
      reply += part;
      const scalar = /^(?:\$\d+\r\n|\+)([a-z-]+)\r\n$/.exec(reply);
      const claim = /^\*2\r\n\$36\r\n([0-9a-f-]{36})\r\n:(\d+)\r\n$/.exec(
        reply,
      );
      if (scalar) {
        resolve(scalar[1]);
        socket.destroy();
      } else if (claim) {
        resolve([claim[1], Number(claim[2])]);
        socket.destroy();
      } else if (reply.startsWith("-") || reply.length > 256) {
        socket.destroy(new Error("Unexpected Redis reply"));
      }
    });
  });
}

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
    const ownerId = randomUUID();
    let deadline = Date.now() + 15_000;
    let pid = 0;
    let stopReports = 0;
    let finished: Promise<unknown> | undefined;
    const queue = createNluAdmissionExperiment(
      {
        async eval(script, keys, args) {
          if (args[0] === "stopped") {
            expect(args).toEqual(["stopped", jobId, grantId]);
            expect(pid).toBeGreaterThan(0);
            expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
            stopReports++;
          }
          if (liveRedisPort)
            return evaluateInLocalRedis(
              Number(liveRedisPort),
              script,
              keys,
              args,
            );
          if (args[0] === "cancel") return "cancellation-pending";
          if (args[0] !== "stopped")
            throw new Error("Unexpected Redis operation");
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
      const nextJobId = randomUUID();
      if (liveRedisPort) {
        await expect(queue.admit(jobId, ownerId)).resolves.toBe("admitted");
        const claim = await queue.claim(grantId);
        if (claim.status !== "claimed" || !("deadlineMs" in claim))
          throw new Error("Expected a Redis grant");
        expect(claim.jobId).toBe(jobId);
        deadline = claim.deadlineMs;
        await expect(queue.admit(nextJobId, randomUUID())).resolves.toBe(
          "admitted",
        );
      }
      const infer = pythonTextInference(executable, root, root);
      finished = infer("Cita ficticia", {
        deadline,
        signal: controller.signal,
        isCurrent: async () =>
          !controller.signal.aborted &&
          (!liveRedisPort ||
            (await queue.canPublish(jobId, grantId)) === "current"),
      });
      pid = await waitForPid(join(root, "pid"));
      expect(() => process.kill(pid, 0)).not.toThrow();
      await expect(queue.cancel(jobId, ownerId)).resolves.toBe(
        "cancellation-pending",
      );
      expect(stopReports).toBe(0);
      if (liveRedisPort) {
        await expect(queue.canPublish(jobId, grantId)).resolves.toBe(
          "cancelled",
        );
        await expect(queue.claim(randomUUID())).resolves.toEqual({
          status: "busy",
        });
      }
      expect(() => process.kill(pid, 0)).not.toThrow();
      controller.abort();
      await expect(finished).resolves.toBeNull();
      await expect(queue.confirmStopped(jobId, grantId)).resolves.toBe(
        "released",
      );
      expect(stopReports).toBe(1);
      if (liveRedisPort) {
        await expect(queue.claim(randomUUID())).resolves.toMatchObject({
          status: "claimed",
          jobId: nextJobId,
        });
      }
    } finally {
      controller.abort();
      await finished;
      await rm(root, { recursive: true });
    }
  },
  20_000,
);
