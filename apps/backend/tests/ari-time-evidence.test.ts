import { expect, it } from "vitest";
import {
  ambiguousAriHour,
  ariTimeSnapshot,
  sameAriCorrection,
} from "../src/ari-time-evidence.js";

it("links only the same appointment and changed period", () => {
  const fields = {
    title: "Ejemplo",
    reason: "Visita",
    timeZone: "America/Mexico_City",
    startsAt: "2026-06-13T22:00:00-06:00",
    endsAt: "2026-06-13T23:00:00-06:00",
  };
  const before = ariTimeSnapshot(fields)!;
  const after = ariTimeSnapshot({
    ...fields,
    startsAt: "2026-06-13T10:00:00-06:00",
    endsAt: "2026-06-13T11:00:00-06:00",
  })!;
  expect(sameAriCorrection(before, after, "am")).toBe(true);
  expect(
    sameAriCorrection(before, { ...after, otherHash: "different" }, "am"),
  ).toBe(false);
  expect(sameAriCorrection(before, { ...after, minute: 30 }, "am")).toBe(false);
  expect(sameAriCorrection(before, after, "pm")).toBe(false);
});
it("suggests only for an isolated unresolved period question", () => {
  const question = ["¿Es por la mañana o por la tarde?"];
  expect(
    ambiguousAriHour("Agenda mañana a las diez para visita", question),
  ).toBe(10);
  expect(
    ambiguousAriHour("Agenda mañana a las diez para visita", [
      "¿A qué hora empieza? Indica la mañana o la tarde, o usa HH:MM en 24 horas.",
    ]),
  ).toBe(10);
  expect(
    ambiguousAriHour("Agenda mañana a las diez de la noche", question),
  ).toBeUndefined();
  expect(
    ambiguousAriHour("Agenda mañana a las diez y media", question),
  ).toBeUndefined();
  expect(
    ambiguousAriHour("Agenda mañana a las diez", ["¿Cuál es el lugar?"]),
  ).toBeUndefined();
  expect(
    ambiguousAriHour("Agenda a las diez y a las once", question),
  ).toBeUndefined();
});
