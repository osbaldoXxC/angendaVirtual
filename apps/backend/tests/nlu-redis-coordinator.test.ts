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
  it("limits the Redis claim to opaque local job IDs and rejects a foreign reply", async () => {
    const localJob = randomUUID();
    const grant = randomUUID();
    const calls: string[][] = [];
    const queue = createNluAdmissionExperiment(
      {
        async eval(_script, _keys, args) {
          calls.push([...args]);
          return calls.length === 1 ? "deferred" : [randomUUID(), 61_000];
        },
      },
      randomUUID(),
    );
    await expect(queue.claim(grant, ["private input"])).rejects.toThrow(
      "opaque pending job",
    );
    await expect(
      queue.claim(
        grant,
        Array.from({ length: 21 }, () => randomUUID()),
      ),
    ).rejects.toThrow("opaque pending job");
    expect(calls).toEqual([]);
    await expect(queue.claim(grant, [localJob])).resolves.toEqual({
      status: "deferred",
    });
    await expect(queue.claim(grant, [localJob])).rejects.toThrow(
      "Invalid claim",
    );
    expect(calls).toEqual([
      ["claim-local", grant, localJob],
      ["claim-local", grant, localJob],
    ]);
  });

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

describe("isolated Redis retry boundary", () => {
  const safe = {
    cause: "safe-transient",
    previousAttemptStopped: true,
    authorizationCurrent: true,
    effectsExcluded: true,
    inputStillAvailable: true,
  } as const;

  it("rotates the grant and keeps Redis's original deadline", async () => {
    const job = randomUUID(),
      previous = randomUUID(),
      next = randomUUID();
    const calls: unknown[][] = [];
    const queue = createNluAdmissionExperiment(
      {
        async eval(...args) {
          calls.push(args);
          return ["retried", 61_000];
        },
      },
      randomUUID(),
    );

    await expect(
      queue.retryAfterStop(job, previous, next, safe),
    ).resolves.toEqual({ status: "retried", deadlineMs: 61_000 });
    expect(calls).toHaveLength(1);
    expect(calls[0][2]).toEqual(["retry-stopped", job, previous, next]);
  });

  it("requires safe effects, authorization, input and actual prior cese", async () => {
    const job = randomUUID(),
      previous = randomUUID(),
      next = randomUUID();
    const calls: unknown[][] = [];
    const queue = createNluAdmissionExperiment(
      {
        async eval(...args) {
          calls.push(args);
          return "stale";
        },
      },
      randomUUID(),
    );
    const refusals = [
      { ...safe, cause: "interrupted" } as const,
      { ...safe, previousAttemptStopped: false },
      { ...safe, authorizationCurrent: false },
      { ...safe, effectsExcluded: false },
      { ...safe, inputStillAvailable: false },
    ];

    for (const evidence of refusals)
      await expect(
        queue.retryAfterStop(job, previous, next, evidence),
      ).resolves.toEqual({ status: "denied" });
    await expect(
      queue.retryAfterStop(job, previous, previous, safe),
    ).rejects.toThrow("distinct");
    expect(calls).toHaveLength(0);
    await expect(
      queue.retryAfterStop(job, previous, next, safe),
    ).resolves.toEqual({ status: "stale" });
  });
});

it("cancels through one scoped Redis operation and recognizes a fenced worker", async () => {
  const job = randomUUID();
  const owner = randomUUID();
  const grant = randomUUID();
  const calls: unknown[][] = [];
  const queue = createNluAdmissionExperiment(
    {
      async eval(...args) {
        calls.push(args);
        return ["cancellation-pending", "cancelled", "released"][
          calls.length - 1
        ];
      },
    },
    randomUUID(),
  );

  await expect(queue.cancel(job, "invalid")).rejects.toThrow("opaque UUIDs");
  await expect(queue.cancel(job, owner)).resolves.toBe("cancellation-pending");
  await expect(queue.canPublish(job, grant)).resolves.toBe("cancelled");
  await expect(queue.confirmStopped(job, grant)).resolves.toBe("released");
  expect(calls.map(([script, , args]) => [script, args])).toEqual([
    [NLU_WORKER_LUA, ["cancel", job, owner]],
    [NLU_WORKER_LUA, ["can-publish", job, grant]],
    [NLU_WORKER_LUA, ["stopped", job, grant]],
  ]);
});
