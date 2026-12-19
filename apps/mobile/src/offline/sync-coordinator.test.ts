import { expect, it } from "vitest";
import {
  readSyncReceipt,
  toSyncOperation,
  type QueuedOwnedAction,
} from "./sync-coordinator";

const appointmentId = "00000000-0000-4000-8000-000000000018";
const requestKey = "00000000-0000-4000-8000-0000000000AB";
const opId = requestKey.toLowerCase();
const row = {
  format: 1,
  actorId: "00000000-0000-4000-8000-000000000001",
  ownerId: "00000000-0000-4000-8000-000000000001",
  sessionId: "00000000-0000-4000-8000-000000000002",
  requestKey,
  action: "cancel",
  state: "sending",
  appointmentId,
  baseVersion: 9,
} satisfies QueuedOwnedAction;

it("sends one operation with the original request identity and no client authority fields", () => {
  expect(toSyncOperation(row)).toEqual({
    opId,
    action: "cancelTimed",
    payload: { appointmentId, baseVersion: 9, confirmed: true },
  });
  expect(toSyncOperation({ ...row, state: "uncertain" })).toEqual(
    toSyncOperation(row),
  );
});

it("accepts only a correlated receipt with the expected revision", () => {
  expect(
    readSyncReceipt(row, {
      results: [{ opId, status: "replayed", version: 10 }],
    }),
  ).toEqual({
    state: "applied",
  });
  expect(
    readSyncReceipt(row, {
      results: [{ opId, status: "applied", version: 7 }],
    }),
  ).toEqual({
    state: "uncertain",
  });
  expect(
    readSyncReceipt(row, {
      results: [{ opId: appointmentId, status: "applied", version: 10 }],
    }),
  ).toEqual({
    state: "uncertain",
  });
  expect(
    readSyncReceipt(row, {
      results: [
        { opId, status: "replayed" },
        { opId, status: "applied", version: 10 },
      ],
    }),
  ).toEqual({
    state: "uncertain",
  });
});

it("retains version conflicts and treats explicit rejection as final", () => {
  expect(
    readSyncReceipt(row, {
      results: [{ opId, status: "conflict", code: "VERSION_CONFLICT" }],
    }),
  ).toEqual({
    state: "conflict",
  });
  expect(
    readSyncReceipt(row, {
      results: [{ opId, status: "rejected", code: "NOT_AVAILABLE" }],
    }),
  ).toEqual({
    state: "rejected",
  });
  expect(
    readSyncReceipt(row, {
      results: [
        { opId, status: "unavailable", code: "NOT_APPLIED_OR_UNKNOWN" },
      ],
    }),
  ).toEqual({
    state: "uncertain",
  });
});
