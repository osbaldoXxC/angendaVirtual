import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasRequiredEventText,
  hasValidAllDayRange,
  hasValidCategoryCount,
  hasValidTimedInterval,
  hasValidEventLocation,
  isCivilDate,
  isEventPriority,
  newEventPriority,
  timedEventsConflict,
} from "../apps/backend/src/event-validation.ts";

test("required text rejects missing and whitespace-only values", () => {
  for (const value of [undefined, null, 1, "", " \t\n"]) {
    assert.equal(hasRequiredEventText(value), false);
  }
  assert.equal(hasRequiredEventText(" cita "), true);
});

test("civil dates preserve calendar semantics and reject invalid days", () => {
  for (const value of ["2024-02-29", "2000-02-29", "2026-12-07"]) {
    assert.equal(isCivilDate(value), true);
  }
  for (const value of [
    "1900-02-29", "2025-02-29", "2026-04-31", "0000-01-01", "2026-00-01",
    "2026-13-01", "2026-01-00", "2026-1-01", "2026-01-01T00:00:00Z", null,
  ]) {
    assert.equal(isCivilDate(value), false);
  }
});

test("new event priority defaults only when omitted", () => {
  assert.equal(newEventPriority(undefined), "NORMAL");
  for (const value of ["LOW", "NORMAL", "HIGH", "URGENT"]) {
    assert.equal(newEventPriority(value), value);
  }
  for (const value of [null, "", "unknown"]) {
    assert.equal(newEventPriority(value), undefined);
  }
});

test("place is always required and in-person events also require address", () => {
  assert.equal(hasValidEventLocation("Office", true, "Street 1"), true);
  assert.equal(hasValidEventLocation("Online", false, undefined), true);
  assert.equal(hasValidEventLocation("Office", true, " "), false);
  assert.equal(hasValidEventLocation(" ", false, "Street 1"), false);
});

test("timed intervals require a valid start and an optional later end", () => {
  const start = new Date("2026-12-07T12:00:00Z");
  assert.equal(hasValidTimedInterval(start, undefined), true);
  assert.equal(hasValidTimedInterval(start, null), true);
  assert.equal(hasValidTimedInterval(start, new Date("2026-12-07T12:00:01Z")), true);
  for (const end of [start, new Date("2026-12-07T11:59:59Z"), new Date(NaN), "2027"]) {
    assert.equal(hasValidTimedInterval(start, end), false);
  }
  for (const invalid of [undefined, null, new Date(NaN), "2026-12-07"]) {
    assert.equal(hasValidTimedInterval(invalid, undefined), false);
  }
});

test("category limit counts distinct IDs without inferring ownership", () => {
  const ten = Array.from({ length: 10 }, (_, i) => String(i));
  assert.equal(hasValidCategoryCount([]), true);
  assert.equal(hasValidCategoryCount(ten), true);
  assert.equal(hasValidCategoryCount([...ten, ten[0]]), true);
  assert.equal(hasValidCategoryCount([...ten, "10"]), false);
});

test("only the four approved priorities are recognized", () => {
  for (const value of ["LOW", "NORMAL", "HIGH", "URGENT"]) {
    assert.equal(isEventPriority(value), true);
  }
  for (const value of ["", "urgent", "CRITICAL", null, undefined]) {
    assert.equal(isEventPriority(value), false);
  }
});

test("all-day ranges compare civil dates with exclusive end", () => {
  assert.equal(hasValidAllDayRange("2024-02-29", "2024-03-01"), true);
  for (const [start, end] of [
    ["2026-01-01", "2026-01-01"],
    ["2026-01-02", "2026-01-01"],
    ["2025-02-29", "2025-03-01"],
    ["2026-01-01", undefined],
  ]) assert.equal(hasValidAllDayRange(start, end), false);
});

test("timed conflicts use half-open intervals and do not invent duration", () => {
  const at = (hour) => new Date(`2026-12-07T${String(hour).padStart(2, "0")}:00:00Z`);
  const cases = [
    [at(15), at(17), at(16), at(18), true],
    [at(15), at(17), at(17), at(18), false],
    [at(16), null, at(15), at(17), true],
    [at(17), null, at(15), at(17), false],
    [at(15), undefined, at(15), null, true],
    [at(15), null, at(16), null, false],
  ];
  for (const [a, ae, b, be, expected] of cases) {
    assert.equal(timedEventsConflict(a, ae, b, be), expected);
    assert.equal(timedEventsConflict(b, be, a, ae), expected);
  }
  assert.equal(timedEventsConflict(at(15), at(15), at(16), null), undefined);
  assert.equal(timedEventsConflict("invalid", null, at(16), null), undefined);
});
