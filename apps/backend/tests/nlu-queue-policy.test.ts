import { describe, expect, it } from "vitest";
import {
  assessNluAdmission,
  projectNluQueue,
  simulateNluDispatch,
  simulateNluRetry,
} from "../src/nlu-queue-policy.js";

const job = (id: string, account = "a", admittedAt = 0) => ({
  id,
  account,
  admittedAt,
});
const empty = { pending: [], active: null, terminalIds: new Set<string>() };

describe("candidate NLU queue policy", () => {
  it("enforces five pending per account and twenty globally", () => {
    const five = Array.from({ length: 5 }, (_, i) => job("a" + i));
    const current = {
      ...empty,
      pending: five,
      active: { id: "running", startedAt: 0 },
    };
    expect(assessNluAdmission(current, job("extra"), 1)).toBe("account-limit");
    expect(assessNluAdmission(current, job("extra", "b"), 1)).toBe("eligible");
    const twenty = Array.from({ length: 20 }, (_, i) =>
      job(String(i), String(i % 4)),
    );
    expect(
      assessNluAdmission({ ...current, pending: twenty }, job("extra", "e"), 1),
    ).toBe("global-limit");
  });

  it("compares FIFO with an account rotation without reordering a user's jobs", () => {
    const snapshot = {
      ...empty,
      pending: [job("a1"), job("b1", "b", 1), job("b2", "b", 2)],
      lastAccount: "a",
    };
    expect(projectNluQueue(snapshot, 3, "fifo").next?.id).toBe("a1");
    expect(projectNluQueue(snapshot, 3, "rotate-account").next?.id).toBe("b1");
  });

  it("expires waiting work at 60 seconds without releasing an active worker", () => {
    const snapshot = {
      ...empty,
      pending: [job("first"), job("second", "b", 10_000)],
      active: { id: "running", startedAt: 30_000 },
    };
    expect(projectNluQueue(snapshot, 59_999, "fifo").expired).toEqual([]);
    expect(projectNluQueue(snapshot, 60_000, "fifo")).toMatchObject({
      expired: [job("first")],
      activeTimedOut: false,
      next: null,
    });
    expect(projectNluQueue(snapshot, 90_000, "fifo")).toMatchObject({
      activeTimedOut: true,
      next: null,
    });
  });

  it("keeps the active slot after timeout even when another job can still run", () => {
    const snapshot = {
      ...empty,
      active: { id: "running", startedAt: 0 },
      pending: [job("next", "b", 20_000)],
    };
    expect(projectNluQueue(snapshot, 60_000, "fifo")).toMatchObject({
      activeTimedOut: true,
      next: null,
    });
    expect(
      projectNluQueue({ ...snapshot, active: null }, 60_000, "fifo").next?.id,
    ).toBe("next");
  });

  it("frees pending quota at the deadline while preventing reuse of a retained job ID", () => {
    const snapshot = {
      ...empty,
      pending: [job("expired")],
      terminalIds: new Set(["finished"]),
    };
    expect(assessNluAdmission(snapshot, job("expired"), 60_000)).toBe(
      "duplicate",
    );
    expect(
      assessNluAdmission({ ...snapshot, pending: [] }, job("finished"), 60_000),
    ).toBe("duplicate");
    expect(assessNluAdmission(snapshot, job("new"), 60_000)).toBe("eligible");
  });
});

describe("serialized queue simulations", () => {
  it("serves each account once per round and preserves FIFO within the account", () => {
    const fixture = {
      ...empty,
      pending: [
        job("a1"),
        job("a2"),
        job("a3"),
        job("b1", "b"),
        job("b2", "b"),
        job("c1", "c"),
      ],
    };
    let state: Parameters<typeof simulateNluDispatch>[0] = fixture;
    const order = [];
    for (let tick = 0; tick < fixture.pending.length; tick++) {
      state = simulateNluDispatch(state, tick, "rotate-account");
      const id = state.active!.id;
      order.push(id);
      state = {
        ...state,
        active: null,
        terminalIds: new Set([...state.terminalIds, id]),
      };
    }
    expect(order).toEqual(["a1", "b1", "c1", "a2", "b2", "a3"]);
    expect(fixture.pending).toHaveLength(6);
    expect(fixture.terminalIds.size).toBe(0);
  });

  it("does not schedule cancelled or expired work and retains IDs across ticks", () => {
    const fixture = {
      ...empty,
      pending: [job("expired"), job("cancelled", "b", 1), job("live", "c", 2)],
    };
    const state = simulateNluDispatch(
      fixture,
      60000,
      "rotate-account",
      new Set(["cancelled", "unknown"]),
    );
    expect(state.active).toEqual({ id: "live", startedAt: 60000 });
    expect(state.pending).toEqual([]);
    expect(state.terminalIds).toEqual(new Set(["expired", "cancelled"]));
    for (const id of ["expired", "cancelled", "live"])
      expect(assessNluAdmission(state, job(id), 60001)).toBe("duplicate");
    expect(projectNluQueue(state, 119999, "fifo").activeTimedOut).toBe(false);
    expect(projectNluQueue(state, 120000, "fifo").activeTimedOut).toBe(true);
  });

  it("leaves a timed-out slot occupied and skips stale terminal entries for quotas", () => {
    const fixture = {
      ...empty,
      active: { id: "busy", startedAt: 0 },
      pending: Array.from({ length: 5 }, (_, i) => job(String(i), "a", 50000)),
      terminalIds: new Set(["1"]),
    };
    expect(assessNluAdmission(fixture, job("new"), 60000)).toBe("eligible");
    const state = simulateNluDispatch(
      fixture,
      60000,
      "fifo",
      new Set(["busy", "2"]),
    );
    expect(state.active).toEqual(fixture.active);
    expect(state.pending.map((j) => j.id)).toEqual(["0", "3", "4"]);
    expect(state.terminalIds).toEqual(new Set(["1", "2"]));
  });

  it("rejects duplicate IDs and invalid admission times before dispatch", () => {
    for (const pending of [
      [job("x"), job("x", "b")],
      [job("y", "b", NaN)],
      [job("z", "a", 1)],
    ])
      expect(() =>
        simulateNluDispatch({ ...empty, pending }, 0, "fifo"),
      ).toThrow(RangeError);
  });
});

describe("single retry within the original active slot", () => {
  const active = { id: "first", startedAt: 50000 };
  const snapshot = { ...empty, active, pending: [job("next", "b", 80000)] };
  const safe = {
    ...active,
    cause: "safe-transient" as const,
    previousAttemptStopped: true,
    authorizationCurrent: true,
    effectsExcluded: true,
    inputStillAvailable: true,
  };

  it("preserves both clocks and never allocates a second slot", () => {
    const retry = simulateNluRetry(snapshot, 109999, safe);
    if (!retry) throw new Error("Expected eligible retry");
    expect(retry.active).toEqual({ ...active, retried: true });
    expect(retry.pending).toEqual(snapshot.pending);
    expect(projectNluQueue(retry, 110000, "fifo")).toMatchObject({
      activeTimedOut: true,
      next: null,
      expired: [],
    });
    expect(simulateNluRetry(retry, 109999, safe)).toBeNull();
    expect(snapshot.active).toEqual({ id: "first", startedAt: 50000 });
  });

  it("rejects expired, early and untrusted clocks", () => {
    for (const now of [110000, 110001, 49999, NaN, Infinity])
      expect(simulateNluRetry(snapshot, now, safe)).toBeNull();
  });

  it("does not retry unsafe, interrupted or unconfirmed attempts", () => {
    for (const cause of ["cancelled", "permanent", "interrupted"] as const)
      expect(simulateNluRetry(snapshot, 90000, { ...safe, cause })).toBeNull();
    for (const field of [
      "authorizationCurrent",
      "previousAttemptStopped",
      "effectsExcluded",
      "inputStillAvailable",
    ] as const)
      expect(
        simulateNluRetry(snapshot, 90000, { ...safe, [field]: false }),
      ).toBeNull();
    expect(projectNluQueue(snapshot, 90000, "fifo").next).toBeNull();
  });

  it("ignores stale notifications and never replays a terminal or absent job", () => {
    expect(
      simulateNluRetry(snapshot, 90000, { ...safe, id: "other" }),
    ).toBeNull();
    expect(
      simulateNluRetry(snapshot, 90000, { ...safe, startedAt: 49999 }),
    ).toBeNull();
    expect(
      simulateNluRetry(
        { ...snapshot, terminalIds: new Set(["first"]) },
        90000,
        safe,
      ),
    ).toBeNull();
    expect(simulateNluRetry(empty, 90000, safe)).toBeNull();
  });
});
