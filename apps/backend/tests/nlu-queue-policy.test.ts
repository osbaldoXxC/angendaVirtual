import { describe, expect, it } from "vitest";
import {
  assessNluAdmission,
  projectNluQueue,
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
