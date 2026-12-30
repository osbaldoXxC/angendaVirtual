import { describe, expect, it, vi } from "vitest";
import { executeSyncBatch, parseSyncBatch } from "../src/sync-batch.js";

const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const third = "00000000-0000-4000-8000-000000000003";
const independent = "00000000-0000-4000-8000-000000000004";

function createTimed(opId: string, dependsOn: string[] = []) {
  return {
    opId,
    dependsOn,
    action: "createTimed",
    payload: {
      calendarId: "00000000-0000-4000-8000-000000000010",
      title: "Consulta",
      reason: "Seguimiento",
      place: "Consultorio",
      address: "Calle 1",
      modality: "IN_PERSON",
      priority: "NORMAL",
      visibility: "PRIVATE",
      timeZone: "America/Mexico_City",
      startsAt: "2026-12-19T10:00:00-06:00",
    },
  };
}

describe("sync batch orchestration", () => {
  it("rejects the whole envelope before dispatch for duplicate IDs or non-causal dependencies", async () => {
    const execute = vi.fn(async () => ({ status: "created" }));
    const duplicate = await executeSyncBatch(
      { operations: [createTimed(first), createTimed(first)] },
      execute,
    );
    const forwardDependency = await executeSyncBatch(
      { operations: [createTimed(first, [second]), createTimed(second)] },
      execute,
    );

    expect(duplicate).toEqual({ status: "invalid", results: [] });
    expect(forwardDependency).toEqual({ status: "invalid", results: [] });
    expect(execute).not.toHaveBeenCalled();
  });

  it("blocks descendants after conflict while continuing independent operations", async () => {
    const execute = vi.fn(async (operation: { opId: string }) =>
      operation.opId === first
        ? { status: "version-conflict" }
        : { status: "created", appointmentId: operation.opId, version: 1 },
    );
    const result = await executeSyncBatch(
      {
        operations: [
          createTimed(first),
          createTimed(second, [first]),
          createTimed(independent),
        ],
      },
      execute,
    );

    expect(result.status).toBe("complete");
    expect(execute.mock.calls.map(([operation]) => operation.opId)).toEqual([
      first,
      independent,
    ]);
    expect(result.results).toEqual([
      { opId: first, status: "conflict", code: "VERSION_CONFLICT" },
      { opId: second, status: "blocked", code: "DEPENDENCY_NOT_APPLIED" },
      {
        opId: independent,
        status: "applied",
        resultId: independent,
        version: 1,
      },
    ]);
  });

  it("returns overlap evidence for explicit confirmation without retrying or dispatching descendants", async () => {
    const overlapConfirmation = "a".repeat(64);
    const original = createTimed(first);
    const dependent = createTimed(second, [first]);
    const execute = vi
      .fn()
      .mockResolvedValueOnce({
        status: "overlap",
        confirmationToken: overlapConfirmation,
      })
      .mockResolvedValue({ status: "applied" });

    const pending = await executeSyncBatch(
      { operations: [original, dependent] },
      execute,
    );
    expect(pending.results).toEqual([
      {
        opId: first,
        status: "conflict",
        code: "RECONFIRMATION_REQUIRED",
        overlapConfirmation,
      },
      { opId: second, status: "blocked", code: "DEPENDENCY_NOT_APPLIED" },
    ]);
    expect(execute).toHaveBeenCalledTimes(1);

    const confirmed = {
      ...original,
      payload: { ...original.payload, overlapConfirmation },
    };
    const retried = await executeSyncBatch(
      { operations: [confirmed, dependent] },
      execute,
    );
    expect(execute).toHaveBeenNthCalledWith(2, confirmed);
    expect(execute).toHaveBeenNthCalledWith(3, dependent);
    expect(retried.results).toEqual([
      { opId: first, status: "applied" },
      { opId: second, status: "applied" },
    ]);
  });

  it("requires explicit client intent for cancellation, deletion and completion", async () => {
    const execute = vi.fn();
    for (const operation of [
      {
        action: "cancelTimed",
        payload: { appointmentId: second, baseVersion: 1 },
      },
      {
        action: "deleteTimed",
        payload: { appointmentId: second, baseVersion: 1 },
      },
      {
        action: "completeAssignment",
        payload: { assignmentId: second, revision: 1 },
      },
    ]) {
      const result = await executeSyncBatch(
        { operations: [{ opId: first, ...operation }] },
        execute,
      );
      expect(result).toEqual({ status: "invalid", results: [] });
    }
    expect(execute).not.toHaveBeenCalled();
  });

  it("stops on lost authorization and does not dispatch later operations", async () => {
    const execute = vi.fn(async (operation: { opId: string }) =>
      operation.opId === first
        ? { status: "unauthorized" }
        : { status: "created" },
    );
    const result = await executeSyncBatch(
      {
        operations: [
          createTimed(first),
          createTimed(second),
          createTimed(third),
        ],
      },
      execute,
    );

    expect(result.status).toBe("authorization-lost");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("stops on unavailable and marks unattempted operations blocked", async () => {
    const execute = vi.fn(async () => ({ status: "unavailable" }));
    const result = await executeSyncBatch(
      {
        operations: [
          createTimed(first),
          createTimed(second),
          createTimed(third),
        ],
      },
      execute,
    );

    expect(result.status).toBe("unavailable");
    expect(execute).toHaveBeenCalledTimes(1);
    expect(result.results).toEqual([
      { opId: first, status: "unavailable", code: "NOT_APPLIED_OR_UNKNOWN" },
      { opId: second, status: "blocked", code: "BATCH_STOPPED" },
      { opId: third, status: "blocked", code: "BATCH_STOPPED" },
    ]);
  });

  it("keeps approval preparation online-only and does not impose an eight-item cap", async () => {
    const operations = Array.from({ length: 9 }, (_, index) => ({
      opId: `00000000-0000-4000-8000-${String(index + 100).padStart(12, "0")}`,
      action: "prepareApproval",
      payload: {},
    }));
    const execute = vi.fn(async () => ({ status: "applied" }));

    expect(parseSyncBatch({ operations })?.operations).toHaveLength(9);
    const result = await executeSyncBatch({ operations }, execute);
    expect(result.status).toBe("complete");
    expect(execute).not.toHaveBeenCalled();
    expect(result.results).toHaveLength(9);
    expect(
      result.results.every((item) => item.code === "ONLINE_APPROVAL_REQUIRED"),
    ).toBe(true);
  });
});
