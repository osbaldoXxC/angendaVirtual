import { describe, expect, it } from "vitest";
import {
  reconcileCivilReminders,
  reconcilePendingReminders,
} from "../src/reminder-service.js";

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
  it("expires reminders at the exact recovery instant even when the appointment is still ahead", () => {
    const rows = reconcilePendingReminders(
      [-1, 0, 1].map((ms) => ({
        ...pending,
        dueAt: new Date(now.getTime() + ms),
      })),
      2,
      appointment,
      recipients,
      now,
    );
    expect(rows.map((row) => row.disposition)).toEqual([
      "expired",
      "expired",
      "pending",
    ]);
  });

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

describe("OP06 recovery for dates without a start time", () => {
  const civil = {
    version: 2,
    cancelledAt: null,
    completedAt: null,
    deletedAt: null,
    startDate: "2026-11-01",
    timeZone: "America/New_York",
  };
  const recoveredAt = new Date("2026-11-01T05:30:00Z");
  const first = "2026-11-01T01:30:00-04:00";
  const second = "2026-11-01T01:30:00-05:00";

  it("requires each explicit local choice and never borrows a time from another reminder", () => {
    const rows = reconcileCivilReminders(
      [
        undefined,
        null,
        "2026-11-01T01:30:00",
        "2026-11-02T01:30:00-05:00",
        "2026-11-01T01:30:00-06:00",
        second,
      ].map((anchor) => ({ recipientId: "owner", anchor })),
      2,
      civil,
      recipients,
      recoveredAt,
    );
    expect(rows).toHaveLength(6);
    for (const row of rows.slice(0, 5)) {
      expect(row).toEqual({
        recipientId: "owner",
        disposition: "choice-required",
        dueAt: null,
      });
    }
    expect(rows[5]).toEqual({
      recipientId: "owner",
      disposition: "pending",
      dueAt: new Date(second),
    });
  });

  it("deduplicates by recipient and instant across the repeated hour and never revives an expired choice", () => {
    const entries = [
      { recipientId: "owner", anchor: first },
      { recipientId: "owner", anchor: first },
      { recipientId: "owner", anchor: second },
      { recipientId: "assistant", anchor: second },
    ];
    const run = (at: Date) =>
      reconcileCivilReminders(entries, 2, civil, recipients, at).map(
        (row) => row.disposition,
      );
    expect(run(recoveredAt)).toEqual(["expired", "pending", "pending"]);
    expect(run(new Date(second))).toEqual(["expired", "expired", "expired"]);
    expect(() => run(new Date(NaN))).toThrow(RangeError);
  });

  it("withdraws invalidated civil reminders before requesting any new time", () => {
    for (const current of [
      null,
      { ...civil, version: 3 },
      { ...civil, cancelledAt: now },
      { ...civil, completedAt: now },
      { ...civil, deletedAt: now },
    ]) {
      expect(
        reconcileCivilReminders(
          [{ recipientId: "owner", anchor: second }],
          2,
          current,
          recipients,
          recoveredAt,
        ),
      ).toEqual([
        { recipientId: "owner", dueAt: null, disposition: "withdrawn" },
      ]);
    }
    expect(
      reconcileCivilReminders(
        [{ recipientId: "removed" }],
        2,
        civil,
        recipients,
        recoveredAt,
      ),
    ).toEqual([
      { recipientId: "removed", dueAt: null, disposition: "withdrawn" },
    ]);
  });
});
