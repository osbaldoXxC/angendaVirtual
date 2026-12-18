import { expect, it } from "vitest";
import { isHistoryMessageVisible } from "../src/nlu-history.js";

const scope = { actorId: "actor", ownerId: "owner" };
const start = new Date("2026-11-18T00:00:00.000Z");
const boundary = new Date("2026-12-18T00:00:00.000Z");
const row = {
  ...scope,
  conversationId: "conversation",
  createdAt: start,
  deletedAt: null,
};

it("expires each message at 30 days even if the conversation has newer activity", () => {
  const newer = { ...row, createdAt: new Date(start.getTime() + 1) };
  expect(isHistoryMessageVisible(row, scope, "conversation", boundary)).toBe(
    false,
  );
  expect(isHistoryMessageVisible(newer, scope, "conversation", boundary)).toBe(
    true,
  );
});

it("hides deleted, future and invalid records and requires the exact scope", () => {
  expect(isHistoryMessageVisible(row, scope, "conversation", start)).toBe(true);
  expect(isHistoryMessageVisible(row, scope, "other", start)).toBe(false);
  expect(
    isHistoryMessageVisible(
      row,
      { ...scope, ownerId: "other" },
      "conversation",
      start,
    ),
  ).toBe(false);
  expect(
    isHistoryMessageVisible(
      row,
      { ...scope, actorId: "other" },
      "conversation",
      start,
    ),
  ).toBe(false);
  expect(
    isHistoryMessageVisible(
      { ...row, deletedAt: start },
      scope,
      "conversation",
      start,
    ),
  ).toBe(false);
  expect(
    isHistoryMessageVisible(
      row,
      scope,
      "conversation",
      new Date(start.getTime() - 1),
    ),
  ).toBe(false);
  expect(
    isHistoryMessageVisible(
      { ...row, createdAt: new Date(NaN) },
      scope,
      "conversation",
      start,
    ),
  ).toBe(false);
});
