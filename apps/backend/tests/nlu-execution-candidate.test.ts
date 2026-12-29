import { describe, expect, it, vi } from "vitest";
import { executeTextCandidate } from "../src/nlu-execution-candidate.js";

function lease(signal = new AbortController().signal) {
  return {
    deadline: Date.now() + 30_000,
    signal,
    isCurrent: vi.fn(async () => true),
  };
}

describe("experimental text execution", () => {
  it("retries one explicitly allowed completed transient failure on the same lease", async () => {
    const execution = lease();
    const attempt = vi
      .fn()
      .mockResolvedValueOnce({ status: "transient", reason: "temporary" })
      .mockResolvedValueOnce({ status: "ok", value: "result" });
    const result = await executeTextCandidate(
      execution,
      attempt,
      (reason) => reason === "temporary",
      vi.fn(),
    );
    expect(result).toEqual({ status: "ok", value: "result" });
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(attempt.mock.calls[0][0]).toBe(attempt.mock.calls[1][0]);
    expect(attempt.mock.calls[0][0].deadline).toBe(execution.deadline);
  });

  it("does not retry exceptions, unapproved failures, or more than once", async () => {
    const thrown = vi.fn().mockRejectedValue(new Error("ambiguous"));
    expect(
      await executeTextCandidate(lease(), thrown, () => true, vi.fn()),
    ).toEqual({ status: "unavailable" });
    expect(thrown).toHaveBeenCalledTimes(1);
    const denied = vi
      .fn()
      .mockResolvedValue({ status: "transient", reason: "unknown" });
    expect(
      await executeTextCandidate(lease(), denied, () => false, vi.fn()),
    ).toEqual({ status: "unavailable" });
    expect(denied).toHaveBeenCalledTimes(1);
    const repeated = vi
      .fn()
      .mockResolvedValue({ status: "transient", reason: "temporary" });
    expect(
      await executeTextCandidate(lease(), repeated, () => true, vi.fn()),
    ).toEqual({ status: "unavailable" });
    expect(repeated).toHaveBeenCalledTimes(2);
  });

  it("waits for a cancelled attempt to settle and disposes its late result", async () => {
    const controller = new AbortController();
    let finish!: (value: { status: "ok"; value: string }) => void;
    const attempt = vi.fn(
      () =>
        new Promise<{ status: "ok"; value: string }>((resolve) => {
          finish = resolve;
        }),
    );
    const dispose = vi.fn();
    let settled = false;
    const work = executeTextCandidate(
      lease(controller.signal),
      attempt,
      () => true,
      dispose,
    ).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(attempt).toHaveBeenCalledTimes(1));
    controller.abort();
    await Promise.resolve();
    expect(settled).toBe(false);
    finish({ status: "ok", value: "private" });
    expect(await work).toEqual({ status: "unavailable" });
    expect(dispose).toHaveBeenCalledWith("private");
  });

  it("suppresses a result after fencing is lost", async () => {
    const execution = lease();
    const dispose = vi.fn();
    const attempt = vi.fn(async () => {
      execution.isCurrent.mockResolvedValue(false);
      return { status: "ok" as const, value: "private" };
    });
    expect(
      await executeTextCandidate(execution, attempt, () => true, dispose),
    ).toEqual({ status: "unavailable" });
    expect(dispose).toHaveBeenCalledWith("private");
  });

  it("does not retry when the current scope is revoked after an attempt", async () => {
    const execution = lease();
    const attempt = vi.fn(async () => {
      execution.isCurrent.mockResolvedValue(false);
      return { status: "transient" as const, reason: "temporary" };
    });
    expect(
      await executeTextCandidate(execution, attempt, () => true, vi.fn()),
    ).toEqual({ status: "unavailable" });
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});
