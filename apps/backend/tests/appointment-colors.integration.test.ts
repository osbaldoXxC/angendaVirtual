import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { readColors, updateColors } from "../src/appointment-colors.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { createOwnedTimedAppointment } from "../src/timed-appointment-service.js";
import { saveCivilSeriesDraft } from "../src/civil-series-drafts.js";
import { createOwnedCivilAppointment } from "../src/civil-appointment-service.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "persists group and individual colors only for the authenticated owner and session",
  async () => {
    await withSyntheticCustody(async (db) => {
      const clock = () => new Date();
      const account = () =>
        db.$transaction(async (tx) => {
          const id = randomUUID(),
            calendarId = randomUUID();
          await tx.user.create({
            data: { id, calendar: { create: { id: calendarId } } },
          });
          const session = await issueAuthenticatedSession(
            tx,
            id,
            null,
            clock(),
          );
          if (session.status !== "issued")
            throw new Error("Expected a test session");
          return { ...session, calendarId };
        });
      const a = await account(),
        b = await account();
      const minimal = {
        calendarId: a.calendarId,
        title: "Consulta",
        reason: "Revisar resultados",
        visibility: "PRIVATE",
        modality: "IN_PERSON",
      };
      expect(
        (
          await createOwnedTimedAppointment(
            db,
            a.accessToken,
            {
              ...minimal,
              requestKey: randomUUID(),
              timeZone: "UTC",
              startsAt: "2032-03-01T12:00:00Z",
            },
            clock,
          )
        ).status,
      ).toBe("created");
      expect(
        (
          await createOwnedCivilAppointment(
            db,
            a.accessToken,
            {
              ...minimal,
              requestKey: randomUUID(),
              type: "DATE_ONLY",
              startDate: "2032-03-02",
            },
            clock,
          )
        ).status,
      ).toBe("created");
      const startDate = "2032-03-03";
      expect(
        (
          await saveCivilSeriesDraft(
            db,
            a.accessToken,
            {
              template: {
                ...minimal,
                startDate,
                type: "DATE_ONLY",
                requestKey: randomUUID(),
              },
              rule: {
                startDate,
                frequency: "WEEKLY",
                interval: 1,
                end: { type: "COUNT", count: 3 },
              },
            },
            clock,
          )
        ).status,
      ).toBe("created");
      const base = {
        calendarId: a.calendarId,
        title: "Ejemplo",
        reason: "Prueba",
        place: "Sala",
        modality: "VIRTUAL",
        visibility: "PRIVATE",
      };
      const timed = await createOwnedTimedAppointment(
        db,
        a.accessToken,
        {
          ...base,
          requestKey: randomUUID(),
          priority: "NORMAL",
          timeZone: "UTC",
          startsAt: "2032-01-01T10:00:00+00:00",
          endsAt: "2032-01-01T11:00:00+00:00",
        },
        clock,
      );
      const civil = await createOwnedCivilAppointment(
        db,
        a.accessToken,
        {
          ...base,
          requestKey: randomUUID(),
          type: "DATE_ONLY",
          startDate: "2032-02-02",
        },
        clock,
      );
      if (timed.status !== "created" || civil.status !== "created")
        throw new Error(
          "Missing fixture appointments: " + timed.status + " " + civil.status,
        );
      const write = (user: typeof a, patch: object) =>
        updateColors(
          db,
          user.accessToken,
          { sessionId: user.sessionId, ...patch },
          clock,
        );
      const list = async (user: typeof a) =>
        (await readColors(db, user.accessToken, clock))?.colors;
      const color = "#aabbcc";
      const preference = { target: timed.appointmentId, color };
      expect(await readColors(db, "invalid", clock)).toBeNull();
      expect((await write(b, preference)).status).toBe("not-found");
      expect(
        (await write(b, { ...preference, sessionId: a.sessionId })).status,
      ).toBe("unauthorized");
      expect((await write(a, { ...preference, color: "red" })).status).toBe(
        "invalid",
      );
      expect(
        (await write(a, { ...preference, userId: randomUUID() })).status,
      ).toBe("invalid");
      expect((await write(a, { target: "timed", color })).status).toBe("ok");
      expect((await write(a, { ...preference, color: "#000000" })).status).toBe(
        "ok",
      );
      expect((await write(a, preference)).status).toBe("ok");
      expect(
        (await write(a, { target: civil.appointmentId, color })).status,
      ).toBe("ok");
      expect(
        (await write(a, { target: "visual-accent", color: "#123456" })).status,
      ).toBe("ok");
      expect((await write(a, { target: "visual-wash", wash: 12 })).status).toBe(
        "ok",
      );
      expect((await write(a, { target: "visual-wash", wash: 13 })).status).toBe(
        "invalid",
      );
      expect(
        (await write(a, { target: "visual-wash", color: "#00000c" })).status,
      ).toBe("invalid");
      expect(await list(a)).toContainEqual({ target: "visual-wash", wash: 12 });
      expect(await list(a)).toContainEqual({
        target: "visual-accent",
        color: "#123456",
      });
      expect(await list(a)).toHaveLength(5);
      expect(await list(a)).toContainEqual(preference);
      expect(await list(b)).toEqual([]);
      expect((await write(b, { target: "timed", color })).status).toBe("ok");
      expect((await write(a, { ...preference, color: null })).status).toBe(
        "ok",
      );
      expect(await list(a)).not.toContainEqual(preference);
      expect((await write(a, { reset: true })).status).toBe("ok");
      expect(await list(a)).toEqual([]);
      expect(await list(b)).toEqual([{ target: "timed", color }]);
    });
  },
  20000,
);
