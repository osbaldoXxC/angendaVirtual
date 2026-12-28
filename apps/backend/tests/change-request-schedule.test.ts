import { describe, expect, it } from "vitest";
import {
  changeRequestPatchSchema,
  storedChangeRequestPatchSchema,
  prepareChangeRequestPatch,
} from "../src/change-request-patch.js";

describe("schedule change requests", () => {
  const schedule = {
    startsAt: "2027-02-10T10:00:00-06:00",
    endsAt: "2027-02-10T11:00:00-06:00",
    timeZone: "America/Mexico_City",
  };
  it("accepts an offset matching the zone and an optional end", () => {
    expect(changeRequestPatchSchema.safeParse({ schedule }).success).toBe(true);
    expect(
      storedChangeRequestPatchSchema.safeParse({
        schedule: { ...schedule, endsAt: null },
      }).success,
    ).toBe(true);
  });
  it("rejects invalid zones, offsets, intervals and extra fields", () => {
    for (const value of [
      { ...schedule, timeZone: "Invalid/Zone" },
      { ...schedule, startsAt: "2027-02-10T10:00:00Z" },
      { ...schedule, endsAt: schedule.startsAt },
      { ...schedule, extra: true },
    ])
      expect(
        changeRequestPatchSchema.safeParse({ schedule: value }).success,
      ).toBe(false);
  });
  it("never drops schedule from text-only preparation", () => {
    expect(
      prepareChangeRequestPatch(
        { title: "a", reason: "b", place: "c" },
        { schedule },
      ),
    ).toBeNull();
  });
});
