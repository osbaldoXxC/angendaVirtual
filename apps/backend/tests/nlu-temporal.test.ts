import { expect, it } from "vitest";
import { civilReminderAnchor } from "../src/civil-temporal.js";
import {
  explicitDate,
  relativeDate,
  shiftCivilDay,
} from "../src/nlu-explicit-date.js";
import { checkedCivilFields } from "../src/nlu-civil-input.js";

it("resolves the local date before shifting days and never falls back to the series safety bound", () => {
  const instant = new Date("2026-03-08T04:45:00Z");
  expect(relativeDate("mañana", "America/New_York", instant)).toBe(
    "2026-03-08",
  );
  expect(relativeDate("mañana", "Pacific/Kiritimati", instant)).toBe(
    "2026-03-09",
  );
  for (const zone of ["", "Unknown/Zone", "+14:00", " UTC "]) {
    expect(relativeDate("hoy", zone, instant)).toBeNull();
  }
  expect(relativeDate("hoy", "UTC", new Date(NaN))).toBeNull();
  expect(shiftCivilDay("9999-12-31", 1)).toBeNull();
});

it("keeps explicit leap days civil and uses an exclusive upper bound for a whole day", () => {
  const text =
    "Agenda «Reunión» el 2028-02-29 todo el día para revisar en oficina modalidad virtual";
  const entities = Object.entries({
    EVENT_TITLE: "Reunión",
    DATE: "2028-02-29",
    EVENT_TYPE: "todo el día",
    REASON: "revisar",
    LOCATION: "oficina",
    MODALITY: "virtual",
  }).map(([label, value]) => {
    const start = text.indexOf(value);
    return { label, value, start, end: start + value.length };
  });
  const fields = checkedCivilFields(
    text,
    { intent: "CREATE_EVENT", entities },
    { visibility: "PRIVATE", timeZone: "Pacific/Kiritimati" },
    new Date("2026-12-13T01:00:00Z"),
  );
  expect(fields).toMatchObject({
    type: "ALL_DAY",
    startDate: "2028-02-29",
    endDate: "2028-03-01",
    busy: true,
  });
  expect(explicitDate("29 de febrero de 2028")).toBe("2028-02-29");
  expect(explicitDate("2026-02-29")).toBeNull();
});

it("accepts the two explicit offsets offered by ML05 and rejects an invented one", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  for (const [offset, utcHour] of [
    ["-04:00", "05"],
    ["-05:00", "06"],
    ["-06:00", null],
  ]) {
    const anchor = civilReminderAnchor(
      {
        date: "2026-11-01",
        timeZone: "America/New_York",
        anchor: "2026-11-01T01:30:00" + offset,
      },
      now,
    );
    if (utcHour === null) expect(anchor.status).toBe("choice-required");
    else
      expect(anchor).toEqual({
        status: "ready",
        instant: new Date("2026-11-01T" + utcHour + ":30:00Z"),
      });
  }
});
