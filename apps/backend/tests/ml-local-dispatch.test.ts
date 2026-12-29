import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { Readable } from "node:stream";
import { createLocalVoiceAdapter } from "../src/voice-local-adapter.js";
import type { VoiceReviewSession } from "../src/voice-review-session.js";
import {
  MlLocalDispatch,
  type LocalLeaseCoordinator,
} from "../src/ml-local-dispatch.js";

const authorization = vi.hoisted(() => ({ valid: true }));
vi.mock("../src/nlu-text-turn.js", () => ({
  authorizedScope: async () => authorization.valid,
  stillAuthorized: async () => authorization.valid,
}));

function fixture() {
  authorization.valid = true;
  let deadline = 0;
  const db = {
    $queryRaw: async () => [{ execution_until_ms: BigInt(deadline) }],
  } as unknown as PrismaClient;
  const acquired: string[] = [];
  const coordinator: LocalLeaseCoordinator = {
    async acquire(_kind, scope, signal) {
      acquired.push(scope.actorId);
      deadline = Date.now() + 59_000;
      return {
        ...scope,
        jobId: "job",
        generation: 1n,
        executionToken: "A".repeat(43),
        signal,
      };
    },
    async finish() {
      return true;
    },
  };
  return {
    queue: new MlLocalDispatch(db, coordinator, () => new Date()),
    coordinator,
    acquired,
  };
}
const scope = (actorId: string) => ({
  actorId,
  sessionId: actorId,
  ownerId: actorId,
  linkRevision: null,
});
const signal = () => new AbortController().signal;
const noRetry = () => false;
const noDispose = () => {};
const success = async () => ({ status: "ok" as const, value: "done" });

describe("local dispatcher candidate", () => {
  it("holds a single active slot, enforces account limits and alternates waiting accounts", async () => {
    const { queue, acquired } = fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = queue.submit(
      scope("a"),
      "token",
      "NLU",
      signal(),
      async () => {
        await gate;
        return { status: "ok", value: "first" };
      },
      noRetry,
      noDispose,
    );
    await vi.waitFor(() => expect(acquired).toEqual(["a"]));
    const pending = Array.from({ length: 5 }, () =>
      queue.submit(
        scope("a"),
        "token",
        "NLU",
        signal(),
        success,
        noRetry,
        noDispose,
      ),
    );
    const rejected = await queue.submit(
      scope("a"),
      "token",
      "NLU",
      signal(),
      success,
      noRetry,
      noDispose,
    );
    const other = queue.submit(
      scope("b"),
      "token",
      "STT",
      signal(),
      success,
      noRetry,
      noDispose,
    );
    expect(rejected).toEqual({ status: "unavailable" });
    expect(acquired).toEqual(["a"]);
    release();
    await Promise.all([first, ...pending, other]);
    expect(acquired.slice(0, 3)).toEqual(["a", "b", "a"]);
  });

  it("limits waiting jobs globally and removes a cancelled waiter", async () => {
    const { queue, acquired } = fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = queue.submit(
      scope("active"),
      "token",
      "NLU",
      signal(),
      async () => {
        await gate;
        return { status: "ok", value: "done" };
      },
      noRetry,
      noDispose,
    );
    await vi.waitFor(() => expect(acquired).toHaveLength(1));
    const abort = new AbortController();
    const cancelled = queue.submit(
      scope("cancel"),
      "token",
      "NLU",
      abort.signal,
      success,
      noRetry,
      noDispose,
    );
    const pending = Array.from({ length: 19 }, (_, n) =>
      queue.submit(
        scope(`u${n}`),
        "token",
        "NLU",
        signal(),
        success,
        noRetry,
        noDispose,
      ),
    );
    expect(
      await queue.submit(
        scope("overflow"),
        "token",
        "NLU",
        signal(),
        success,
        noRetry,
        noDispose,
      ),
    ).toEqual({ status: "unavailable" });
    abort.abort();
    expect(await cancelled).toEqual({ status: "unavailable" });
    const replacement = queue.submit(
      scope("replacement"),
      "token",
      "NLU",
      signal(),
      success,
      noRetry,
      noDispose,
    );
    release();
    await Promise.all([first, ...pending, replacement]);
    expect(acquired).not.toContain("cancel");
    expect(acquired).toContain("replacement");
  });

  it("rotates three accounts while preserving FIFO within each account", async () => {
    const { queue, acquired } = fixture();
    const executed: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const active = queue.submit(
      scope("a"),
      "token",
      "NLU",
      signal(),
      async () => {
        executed.push("a0");
        await gate;
        return { status: "ok" as const, value: "active" };
      },
      noRetry,
      noDispose,
    );
    await vi.waitFor(() => expect(acquired).toEqual(["a"]));

    const waiting = ["a1", "a2", "b1", "b2", "c1", "c2"].map((id) => {
      const actorId = id[0]!;
      return queue.submit(
        { ...scope(actorId), sessionId: id },
        "token",
        "NLU",
        signal(),
        async () => {
          executed.push(id);
          return { status: "ok" as const, value: id };
        },
        noRetry,
        noDispose,
      );
    });
    release();
    await Promise.all([active, ...waiting]);
    expect(acquired).toEqual(["a", "b", "c", "a", "b", "c", "a"]);
    expect(executed).toEqual(["a0", "b1", "c1", "a1", "b2", "c2", "a2"]);
  });

  it("aborts a coordinator acquire at 60 seconds and keeps the slot until it settles", async () => {
    vi.useFakeTimers();
    try {
      const { queue, coordinator, acquired } = fixture();
      const originalAcquire = coordinator.acquire.bind(coordinator);
      const finishSpy = vi.spyOn(coordinator, "finish");
      let finishAcquire!: (
        dispatch: Awaited<ReturnType<typeof originalAcquire>>,
      ) => void;
      let acquisitionSignal!: AbortSignal;
      const attempt = vi.fn(success);
      vi.spyOn(coordinator, "acquire").mockImplementation(
        (kind, selected, currentSignal) => {
          if (selected.actorId === "a") {
            acquired.push(selected.actorId);
            acquisitionSignal = currentSignal;
            return new Promise((resolve) => {
              finishAcquire = resolve;
            });
          }
          return originalAcquire(kind, selected, currentSignal);
        },
      );
      const first = queue.submit(
        scope("a"),
        "token",
        "NLU",
        signal(),
        attempt,
        noRetry,
        noDispose,
      );
      await vi.waitFor(() => expect(finishAcquire).toBeTypeOf("function"));
      await vi.advanceTimersByTimeAsync(1);
      const second = queue.submit(
        scope("b"),
        "token",
        "NLU",
        signal(),
        success,
        noRetry,
        noDispose,
      );

      await vi.advanceTimersByTimeAsync(59_999);
      expect(acquired).toEqual(["a"]);
      expect(await first).toEqual({ status: "unavailable" });
      expect(acquisitionSignal.aborted).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      expect(await second).toEqual({ status: "unavailable" });
      expect(acquired).toEqual(["a"]);

      const dispatch = {
        ...scope("a"),
        jobId: "job",
        generation: 1n,
        executionToken: "A".repeat(43),
        signal: acquisitionSignal,
      };
      finishAcquire(dispatch);
      expect(attempt).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(finishSpy).toHaveBeenCalledOnce());
      expect(acquired).toEqual(["a"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("discards a result when the lease deadline expires during finish", async () => {
    vi.useFakeTimers();
    try {
      const { queue, coordinator } = fixture();
      let finish!: () => void;
      vi.spyOn(coordinator, "finish").mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = () => resolve(true);
          }),
      );
      const dispose = vi.fn();
      const result = queue.submit(
        scope("a"),
        "token",
        "NLU",
        signal(),
        success,
        noRetry,
        dispose,
      );
      await vi.waitFor(() => expect(finish).toBeTypeOf("function"));

      await vi.advanceTimersByTimeAsync(60_000);
      finish();
      expect(await result).toEqual({ status: "unavailable" });
      expect(dispose).toHaveBeenCalledWith("done");
    } finally {
      vi.useRealTimers();
    }
  });

  it("discards a result when final authorization is revoked during finish", async () => {
    const { queue, coordinator } = fixture();
    vi.spyOn(coordinator, "finish").mockImplementation(async () => {
      authorization.valid = false;
      return true;
    });
    const dispose = vi.fn();
    expect(
      await queue.submit(
        scope("a"),
        "token",
        "NLU",
        signal(),
        success,
        noRetry,
        dispose,
      ),
    ).toEqual({ status: "unavailable" });
    expect(dispose).toHaveBeenCalledWith("done");
  });

  it("waits for an aborted attempt to stop and suppresses its result", async () => {
    const { queue, coordinator } = fixture();
    const finish = vi.spyOn(coordinator, "finish");
    const abort = new AbortController();
    const dispose = vi.fn();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const attempt = vi.fn(async () => {
      await gate;
      return { status: "ok" as const, value: "late" };
    });
    const result = queue.submit(
      scope("a"),
      "token",
      "NLU",
      abort.signal,
      attempt,
      noRetry,
      dispose,
    );
    await vi.waitFor(() => expect(attempt).toHaveBeenCalled());
    abort.abort();
    expect(finish).not.toHaveBeenCalled();
    release();
    expect(await result).toEqual({ status: "unavailable" });
    expect(dispose).toHaveBeenCalledWith("late");
    expect(finish).toHaveBeenCalledOnce();
  });

  it("uses the retry policy and rejects a result when scope is revoked", async () => {
    const { queue } = fixture();
    const attempt = vi
      .fn()
      .mockResolvedValueOnce({ status: "transient", reason: "safe" })
      .mockResolvedValueOnce({ status: "ok", value: "done" });
    expect(
      await queue.submit(
        scope("a"),
        "token",
        "NLU",
        signal(),
        attempt,
        (reason) => reason === "safe",
        noDispose,
      ),
    ).toBe("done");
    expect(attempt).toHaveBeenCalledTimes(2);
    const dispose = vi.fn();
    const revoked = async () => {
      authorization.valid = false;
      return { status: "ok" as const, value: "private" };
    };
    expect(
      await queue.submit(
        scope("a"),
        "token",
        "NLU",
        signal(),
        revoked,
        noRetry,
        dispose,
      ),
    ).toEqual({ status: "unavailable" });
    expect(dispose).toHaveBeenCalledWith("private");
  });

  it("keeps the voice opener closed while waiting and runs the real local adapter", async () => {
    const { queue, acquired } = fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const active = queue.submit(
      scope("a"),
      "token",
      "NLU",
      signal(),
      async () => {
        await gate;
        return { status: "ok", value: "done" };
      },
      noRetry,
      noDispose,
    );
    await vi.waitFor(() => expect(acquired).toHaveLength(1));
    const open = vi.fn(() => Readable.from([]));
    const session = {
      close() {},
      async transcribe(
        _dispatch: unknown,
        _token: unknown,
        _revision: unknown,
        opener: () => Readable,
      ) {
        opener().destroy();
        return { status: "review_required", text: "ficticio", revision: 1 };
      },
    } as unknown as VoiceReviewSession;
    const adapter = createLocalVoiceAdapter(
      session,
      "token",
      queue.voiceLease(scope("b"), "token"),
      async () => null,
      async () => null,
    );
    const voice = adapter.transcribe(open, signal(), 1);
    expect(open).not.toHaveBeenCalled();
    release();
    await active;
    expect(await voice).toEqual({
      status: "review_required",
      text: "ficticio",
      revision: 1,
    });
    expect(open).toHaveBeenCalledOnce();
  });

  it("fails closed when release is uncertain and supports the voice lease", async () => {
    const { queue, coordinator } = fixture();
    const voice = queue.voiceLease(scope("a"), "token");
    expect(await voice("STT", signal(), async () => "voice")).toBe("voice");
    vi.spyOn(coordinator, "finish").mockResolvedValue(false);
    expect(await voice("NLU", signal(), async () => "late")).toEqual({
      status: "unavailable",
    });
    expect(await voice("STT", signal(), async () => "never")).toEqual({
      status: "unavailable",
    });
  });
});
