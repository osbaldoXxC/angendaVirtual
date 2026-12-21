import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { bindRunningExecution } from "../src/nlu-running-job.js";

function scenario() {
  const abort = new AbortController();
  const actorId = randomUUID();
  const ownerId = randomUUID();
  const sessionId = randomUUID();
  const dispatch = {
    jobId: randomUUID(),
    generation: 7n,
    executionToken: "A".repeat(43),
    signal: abort.signal,
    actorId,
    ownerId,
    sessionId,
    linkRevision: 3,
  };
  const deadline = new Date("2026-12-18T21:16:00Z");
  const query = vi
    .fn()
    .mockResolvedValue([{ execution_until_ms: BigInt(deadline.getTime()) }]);
  const db = { $queryRaw: query } as unknown as PrismaClient;
  return { abort, dispatch, deadline, query, db };
}

it("checks the exact grant and link revision before accepting the worker output", async () => {
  const { dispatch, deadline, query, db } = scenario();
  const run = vi.fn(async () => ({ status: "ready" }));
  const execute = bindRunningExecution(db, dispatch, "NLU", run);
  await expect(execute()).resolves.toEqual({ status: "ready" });
  await expect(execute()).resolves.toEqual({ status: "unavailable" });

  expect(run).toHaveBeenCalledOnce();
  expect(run.mock.calls).toHaveLength(1);
  expect(query).toHaveBeenCalledTimes(2);
  for (const [statement, ...parameters] of query.mock.calls) {
    expect(statement.join("?")).toContain("link.revision=?::int");
    expect(parameters).toContain(dispatch.linkRevision);
  }
  expect(run).toHaveBeenCalledWith(
    expect.objectContaining({ deadline: deadline.getTime() }),
  );
});

it("drops output if an active grant disappears while the worker finishes", async () => {
  const { dispatch, deadline, query, db } = scenario();
  query
    .mockResolvedValueOnce([{ execution_until_ms: BigInt(deadline.getTime()) }])
    .mockResolvedValueOnce([]);
  const run = vi.fn(async () => ({ status: "ready" }));
  const execute = bindRunningExecution(db, dispatch, "STT", run);

  await expect(execute()).resolves.toEqual({ status: "unavailable" });
  expect(run).toHaveBeenCalledOnce();
  expect(query).toHaveBeenCalledTimes(2);
});

it("drops output when abort is observed during the final grant lookup", async () => {
  const { abort, dispatch, deadline, query, db } = scenario();
  query
    .mockResolvedValueOnce([{ execution_until_ms: BigInt(deadline.getTime()) }])
    .mockImplementationOnce(async () => {
      abort.abort();
      return [{ execution_until_ms: BigInt(deadline.getTime()) }];
    });
  const execute = bindRunningExecution(db, dispatch, "NLU", async () => ({
    status: "ready",
  }));

  await expect(execute()).resolves.toEqual({ status: "unavailable" });
});

it("disposes the worker result if the final authorization query fails", async () => {
  const { dispatch, deadline, query, db } = scenario();
  query
    .mockResolvedValueOnce([{ execution_until_ms: BigInt(deadline.getTime()) }])
    .mockRejectedValueOnce(new Error("Database unavailable"));
  const result = { status: "review", turn: { close: vi.fn() } };
  const discard = vi.fn((value: typeof result) => value.turn.close());
  const execute = bindRunningExecution(
    db,
    dispatch,
    "NLU",
    async () => result,
    discard,
  );

  await expect(execute()).resolves.toEqual({ status: "unavailable" });
  expect(discard).toHaveBeenCalledExactlyOnceWith(result);
  expect(result.turn.close).toHaveBeenCalledOnce();
});

it("leaves delivered private output open for the authorized caller", async () => {
  const { dispatch, db } = scenario();
  const result = { status: "review" };
  const discard = vi.fn();
  const execute = bindRunningExecution(
    db,
    dispatch,
    "NLU",
    async () => result,
    discard,
  );

  await expect(execute()).resolves.toBe(result);
  expect(discard).not.toHaveBeenCalled();
});
