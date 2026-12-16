import { describe, expect, it } from "vitest";
import { reconcilePendingReminders } from "../src/reminder-service.js";

const now = new Date("2026-01-10T12:00:00Z");
const appointment = {
  version: 2,
  startsAt: new Date("2026-01-10T13:00:00Z"),
  cancelledAt: null,
  deletedAt: null,
  completedAt: null,
};
const dueAt = new Date("2026-01-10T12:30:00Z");
const pending = { recipientId: "owner", dueAt };
const recipients = new Set(["owner", "assistant"]);

describe("local reminder reconciliation", () => {
  it("deduplicates by recipient and instant without reviving expired or withdrawn rows", () => {
    const rows = reconcilePendingReminders(
      [
        pending,
        { ...pending, dueAt: new Date(dueAt) },
        { ...pending, recipientId: "assistant" },
        { ...pending, recipientId: "removed" },
        { ...pending, dueAt: now },
        { ...pending, dueAt: new Date(NaN) },
      ],
      2,
      appointment,
      recipients,
      now,
    );
    expect(rows.map((row) => row.disposition)).toEqual([
      "pending",
      "pending",
      "withdrawn",
      "expired",
      "invalid-time",
    ]);
    expect(rows[0].dueAt).not.toBe(pending.dueAt);
  });

  it("withdraws pending rows when the appointment is unavailable or no longer current", () => {
    for (const current of [
      null,
      { ...appointment, version: 3 },
      { ...appointment, cancelledAt: now },
      { ...appointment, completedAt: now },
      { ...appointment, deletedAt: now },
      { ...appointment, startsAt: now },
      { ...appointment, startsAt: new Date(0) },
      { ...appointment, startsAt: new Date(NaN) },
    ]) {
      const rows = reconcilePendingReminders(
        [pending, { ...pending, dueAt: now }],
        2,
        current,
        recipients,
        now,
      );
      expect(rows.map((row) => row.disposition)).toEqual([
        "withdrawn",
        "expired",
      ]);
    }
  });

  it("does not treat an instant at or beyond appointment start as pending", () => {
    const rows = reconcilePendingReminders(
      [
        { ...pending, dueAt: appointment.startsAt },
        { ...pending, dueAt: new Date(appointment.startsAt.getTime() + 1) },
      ],
      2,
      appointment,
      recipients,
      now,
    );
    expect(rows.map((row) => row.disposition)).toEqual([
      "withdrawn",
      "withdrawn",
    ]);
  });

  it("rechecks recipients, revision and clock on a new snapshot", () => {
    const run = (allowed: Set<string>, revision: number, at: Date) =>
      reconcilePendingReminders(
        [pending],
        revision,
        appointment,
        allowed,
        at,
      )[0].disposition;
    expect(run(recipients, 2, now)).toBe("pending");
    expect(run(new Set(), 2, now)).toBe("withdrawn");
    expect(run(recipients, 1, now)).toBe("withdrawn");
    expect(run(recipients, 2, dueAt)).toBe("expired");
    expect(() => run(recipients, 2, new Date(NaN))).toThrow(RangeError);
  });
});
