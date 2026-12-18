import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createNluAdmissionExperiment,
  NLU_ADMISSION_LUA,
  NLU_WORKER_LUA,
} from "../src/nlu-redis-coordinator.js";

describe("isolated Redis admission boundary", () => {
  it("passes only opaque identifiers and fixed same-slot keys to one evaluator call", async () => {
    const run = randomUUID(),
      job = randomUUID(),
      account = randomUUID();
    const calls: unknown[][] = [];
    const queue = createNluAdmissionExperiment(
      {
        eval: async (...args) => {
          calls.push(args);
          return "admitted";
        },
      },
      run,
    );
    expect(await queue.admit(job, account)).toBe("admitted");
    expect(calls).toEqual([
      [
        NLU_ADMISSION_LUA,
        [
          `nlu-lab:{${run}}:pending`,
          `nlu-lab:{${run}}:accounts`,
          `nlu-lab:{${run}}:seen`,
        ],
        [job, account],
      ],
    ]);
  });
  it("rejects invalid input before touching Redis and fails closed on unexpected replies", async () => {
    let calls = 0;
    const redis = {
      eval: async () => {
        calls++;
        return "unexpected";
      },
    };
    expect(() => createNluAdmissionExperiment(redis, "not-a-uuid")).toThrow();
    const queue = createNluAdmissionExperiment(redis, randomUUID());
    await expect(queue.admit("audio or text", randomUUID())).rejects.toThrow();
    expect(calls).toBe(0);
    await expect(queue.admit(randomUUID(), randomUUID())).rejects.toThrow();
    expect(calls).toBe(1);
  });
});

describe("isolated Redis worker boundary", () => {
  it("claims an opaque grant and checks the same job and grant before release", async () => {
    const run = randomUUID(),
      job = randomUUID(),
      grant = randomUUID();
    const calls: unknown[][] = [];
    const redis = {
      async eval(...args: unknown[]) {
        calls.push(args);
        return [[job, 61_000], "expired", "released"][calls.length - 1];
      },
    };
    const queue = createNluAdmissionExperiment(redis, run);

    await expect(queue.claim(grant)).resolves.toEqual({
      status: "claimed",
      jobId: job,
      deadlineMs: 61_000,
    });
    await expect(queue.canPublish(job, grant)).resolves.toBe("expired");
    await expect(queue.confirmStopped(job, grant)).resolves.toBe("released");
    const keys = ["pending", "accounts", "active", "account-order"].map(
      (name) => "nlu-lab:{" + run + "}:" + name,
    );
    expect(calls).toEqual([
      [NLU_WORKER_LUA, keys, ["claim", grant]],
      [NLU_WORKER_LUA, keys, ["can-publish", job, grant]],
      [NLU_WORKER_LUA, keys, ["stopped", job, grant]],
    ]);
  });

  it("rejects invalid grants, deadlines and result shapes", async () => {
    const queue = createNluAdmissionExperiment(
      {
        eval: async () => [randomUUID(), Infinity],
      },
      randomUUID(),
    );

    await expect(queue.claim("invalid grant")).rejects.toThrow("opaque grant");
    await expect(queue.claim(randomUUID())).rejects.toThrow("Invalid claim");
    await expect(
      queue.confirmStopped(randomUUID(), randomUUID()),
    ).rejects.toThrow("Invalid worker result");
  });
});
