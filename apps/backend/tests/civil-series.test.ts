import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { currentCivilDay, civilReminderAnchor } from "../src/civil-temporal.js";
import {
  expandCivilRecurrence,
  resolveCivilMonthDates,
  type CivilRecurrenceRule,
} from "../src/civil-recurrence.js";
import { projectCivilSeriesWindow } from "../src/civil-series-projection.js";
import { planMaterializedCivilSeriesChanges } from "../src/civil-series-change-plan.js";

const rule: CivilRecurrenceRule = {
  frequency: "MONTHLY",
  interval: 1,
  startDate: "2028-01-31",
  end: { type: "NEVER" },
};
const bounds = {
  start: "2028-01-01",
  end: "2028-06-01",
  nextOrdinal: 0,
  maxOccurrences: 1000,
  maxScanned: 10000,
};
const template = {
  title: "Agenda",
  place: "Local",
  reason: "Ensayo",
  modality: "VIRTUAL",
  visibility: "PRIVATE",
  calendarId: randomUUID(),
  requestKey: randomUUID(),
  startDate: rule.startDate,
};
test("AP169–171: días civiles invariables y extremos semiabiertos", () => {
  const point = projectCivilSeriesWindow(
    { ...template, type: "DATE_ONLY" },
    rule,
    bounds,
  );
  expect(point.status === "ok" && point.occurrences[0]).toEqual({
    type: "DATE_ONLY",
    startDate: rule.startDate,
    ordinal: 0,
  });
  const all = { ...template, type: "ALL_DAY", endDate: "2028-02-03" };
  const slice = projectCivilSeriesWindow(all, rule, {
    ...bounds,
    start: "2028-02-01",
    end: "2028-02-29",
  });
  expect(slice.status === "ok" && slice.occurrences).toEqual([
    {
      ordinal: 0,
      type: "ALL_DAY",
      startDate: "2028-01-31",
      endDate: "2028-02-03",
      busy: true,
    },
  ]);
  expect(
    projectCivilSeriesWindow(all, rule, {
      ...bounds,
      start: "2028-02-03",
      end: "2028-02-29",
    }),
  ).toMatchObject({ occurrences: [] });
  expect(
    projectCivilSeriesWindow({ ...all, endDate: rule.startDate }, rule, bounds)
      .status,
  ).toBe("invalid");
  const instant = new Date("2028-01-02T00:01Z");
  expect(currentCivilDay(instant, "America/Mexico_City")).toBe("2028-01-01");
  expect(currentCivilDay(instant, "Asia/Tokyo")).toBe("2028-01-02");
  expect(currentCivilDay(instant, "")).toBeNull();
  expect(currentCivilDay(new Date(NaN), "UTC")).toBeNull();
});
test("AP172/175: ancla individual, hora repetida, salto y vencimiento", () => {
  const at = (anchor?: string) =>
    civilReminderAnchor(
      {
        anchor,
        timeZone: "America/New_York",
        date: anchor?.slice(0, 10) ?? "2026-11-01",
      },
      new Date("2026-11-01T06:00:00Z"),
    );
  expect(at().status).toBe("choice-required");
  expect(at("2026-11-01T01:30:00").status).toBe("choice-required");
  expect(at("2026-11-01T01:30:00-04:00").status).toBe("expired");
  expect(at("2026-11-01T01:30:00-05:00")).toEqual({
    instant: new Date("2026-11-01T06:30:00Z"),
    status: "ready",
  });
  expect(at("2026-11-01T01:30:00-06:00").status).toBe("choice-required");
  expect(at("2026-03-08T02:30:00-05:00").status).toBe("choice-required");
  expect(at("2026-03-08T02:30:00-04:00").status).toBe("choice-required");
});
test("AP173/174 y AP252–255: nominales, intersección y deduplicación", () => {
  for (const [year, day] of [
    [2027, 28],
    [2028, 29],
  ]) {
    expect(
      resolveCivilMonthDates({ year, month: 2, nominalDays: [29, 30, 31, 30] }),
    ).toEqual([year + "-02-" + day]);
  }
  expect(
    resolveCivilMonthDates({
      year: 2028,
      month: 2,
      nominalDays: [28, 29, 31],
      isoWeekdays: [2],
    }),
  ).toEqual(["2028-02-29"]);
  expect(
    expandCivilRecurrence(
      { ...rule, end: { type: "COUNT", count: 3 } },
      bounds,
    ).occurrences.map((o) => o.date),
  ).toEqual(["2028-01-31", "2028-02-29", "2028-03-31"]);
  expect(
    expandCivilRecurrence(
      { ...rule, frequency: "YEARLY", startDate: "2028-02-29" },
      { ...bounds, end: "2032-03-01" },
    ).occurrences.map((o) => o.date),
  ).toEqual([
    "2028-02-29",
    "2029-02-28",
    "2030-02-28",
    "2031-02-28",
    "2032-02-29",
  ]);
  expect(
    expandCivilRecurrence(
      {
        ...rule,
        frequency: "WEEKLY",
        interval: 2,
        end: { type: "UNTIL", date: "2028-02-14" },
      },
      bounds,
    ).occurrences.map((o) => o.date),
  ).toEqual(["2028-01-31", "2028-02-14"]);
});
test("AP176: límite de trabajo, continuación y ventana sin fin", () => {
  const daily = { ...rule, frequency: "DAILY" as const };
  const long = { ...bounds, end: "9999-12-31" };
  const start = performance.now();
  const page = expandCivilRecurrence(daily, long);
  const elapsed = performance.now() - start;
  expect(page.occurrences).toHaveLength(1000);
  expect(page.nextOrdinal).toBe(1000);
  expect(
    expandCivilRecurrence(daily, { ...long, nextOrdinal: 1000 }).occurrences[0]
      .ordinal,
  ).toBe(1000);
  expect(
    expandCivilRecurrence(daily, { ...long, start: "9000-01-01" }),
  ).toEqual({ occurrences: [], nextOrdinal: 10000 });
  expect(() =>
    expandCivilRecurrence(daily, { ...long, maxOccurrences: 1001 }),
  ).toThrow();
  expect(() =>
    expandCivilRecurrence(daily, { ...long, maxScanned: 10001 }),
  ).toThrow();
  console.log("T010 expanded=1000 elapsed_ms=" + elapsed.toFixed(3));
});
test("AP177/256: preservar iniciadas y realizadas, rechazar selección incoherente", () => {
  const now = new Date("2028-01-01T23:00Z");
  const occurrences = [1, 2, 3].map((n) => ({
    id: randomUUID(),
    ordinal: n - 1,
    startDate: "2028-01-0" + n,
    version: 1,
    completedAt: n === 3 ? now : null,
    cancelledAt: null,
    deletedAt: null,
  }));
  const data = { occurrences, scope: { kind: "ALL" } };
  const plan = planMaterializedCivilSeriesChanges(data, now, "UTC");
  expect(
    plan.status === "ready" && plan.affected.map((o) => o.ordinal),
  ).toEqual([1]);
  const other = planMaterializedCivilSeriesChanges(data, now, "Asia/Tokyo");
  expect(other.status === "ready" && other.affected).toEqual([]);
  expect(
    planMaterializedCivilSeriesChanges(
      { ...data, occurrences: [...occurrences, occurrences[0]] },
      now,
    ).status,
  ).toBe("invalid");
  expect(
    planMaterializedCivilSeriesChanges(
      { ...data, scope: { kind: "ONE", ordinal: 7 } },
      now,
    ).status,
  ).toBe("invalid");
  expect(
    planMaterializedCivilSeriesChanges({ ...data, scope: undefined }, now)
      .status,
  ).toBe("invalid");
  expect(planMaterializedCivilSeriesChanges(data, now, "Bad/Zone").status).toBe(
    "invalid",
  );
  expect(
    planMaterializedCivilSeriesChanges(
      { ...data, occurrences: [{ ...occurrences[1], deletedAt: now }] },
      now,
      "UTC",
    ).status,
  ).toBe("unavailable");
});
