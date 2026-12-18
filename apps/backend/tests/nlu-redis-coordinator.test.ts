import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createNluAdmissionExperiment,
  NLU_ADMISSION_LUA,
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
