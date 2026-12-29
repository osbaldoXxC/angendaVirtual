import { expect, it } from "vitest";
import {
  civilAppointmentInputSchema,
  delegatedCivilSchema,
} from "../src/civil-appointment-service.js";
import { timedAppointmentInputSchema } from "../src/timed-appointment-service.js";

const common = {
  requestKey: "10000000-0000-4000-8000-000000000001",
  title: "Consulta",
  reason: "Control",
};
const calendarId = "10000000-0000-4000-8000-000000000002";
it("defaults an absent place for own and delegated date-only appointments", () => {
  const civil = { ...common, type: "DATE_ONLY", startDate: "2028-05-20" };
  expect(
    civilAppointmentInputSchema.parse({
      ...civil,
      calendarId,
      visibility: "PRIVATE",
    }),
  ).toMatchObject({ place: "", modality: "IN_PERSON" });
  expect(delegatedCivilSchema.parse(civil)).toMatchObject({
    place: "",
    modality: "IN_PERSON",
  });
  expect(
    timedAppointmentInputSchema.parse({
      ...common,
      calendarId,
      visibility: "PRIVATE",
      timeZone: "UTC",
      startsAt: "2028-05-20T15:00:00Z",
    }),
  ).toMatchObject({ place: "", modality: "IN_PERSON" });
});
