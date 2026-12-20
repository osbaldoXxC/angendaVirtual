import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { expect, it } from "vitest";
import { createApplicationHttpApp } from "../src/application-http.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "I02 isolates live search and conditional calendar reads by identity and session state",
  async () => {
    await withSyntheticCustody(async (db) => {
      const origin = "https://agenda.example.invalid";
      const identity = {
        channel: { kind: "web", origin },
      } as Parameters<typeof createApplicationHttpApp>[0]["identity"];
      const clock = () => new Date();
      const app = createApplicationHttpApp({
        identity,
        appointments: { prisma: db, clock },
      });
      const listener = app.listen(0, "127.0.0.1");
      const owners = [randomUUID(), randomUUID()];
      try {
        await once(listener, "listening");
        const address = listener.address();
        if (!address || typeof address === "string")
          throw new Error("Synthetic listener required");
        const base = "http://127.0.0.1:" + address.port;
        const records = await db.$transaction(async (tx) => {
          const created = [];
          for (const id of owners) {
            const now = clock();
            const calendar = await tx.calendar.create({
              data: { id: randomUUID(), owner: { create: { id } } },
            });
            const appointment = await tx.timedAppointment.create({
              data: {
                id: randomUUID(),
                ownerId: id,
                calendarId: calendar.id,
                createdAt: now,
                startsAt: new Date(now.getTime() + 86_400_000),
                timeZone: "UTC",
                title: "Cita ficticia I02",
                reason: "Ensayo",
                place: "Local",
                modality: "VIRTUAL",
                priority: "NORMAL",
                visibility: "PRIVATE",
              },
            });
            const session = await issueAuthenticatedSession(tx, id, null, now);
            if (session.status !== "issued")
              throw new Error("Synthetic session required");
            created.push({
              calendarId: calendar.id,
              appointmentId: appointment.id,
              session,
            });
          }
          return created;
        });

        for (const { calendarId, appointmentId, session } of records) {
          const auth = {
            Origin: origin,
            Cookie: "__Host-agenda_access=" + session.accessToken,
          };
          const mine = base + "/api/v1/appointments/mine";
          const owned = await fetch(mine, { headers: auth });
          expect(owned.status).toBe(200);
          expect(await owned.json()).toMatchObject({ calendarId });
          const tag = owned.headers.get("etag");
          if (!tag) throw new Error("Owned calendar must supply a validator");
          const conditional = { ...auth, "If-None-Match": tag };
          await expect(
            fetch(mine, { headers: conditional }),
          ).resolves.toMatchObject({ status: 304 });
          const search = (route: string, payload: object, csrf = "1") =>
            fetch(base + "/api/v1/appointment-search/" + route, {
              method: "POST",
              headers: {
                ...auth,
                "Content-Type": "application/json",
                "X-Agenda-CSRF": csrf,
              },
              body: JSON.stringify(payload),
            });
          for (const [route, payload] of [
            ["", { type: "TIMED", text: "ficticia" }],
            ["tolerant/", { type: "TIMED", text: "fictcia", maxEdits: 1 }],
          ] as const) {
            const response = await search(route, payload);
            expect(response.status).toBe(200);
            expect(await response.json()).toMatchObject({
              items: [{ id: appointmentId }],
            });
          }
          await expect(
            search("", { type: "TIMED", text: "I02" }, "wrong"),
          ).resolves.toMatchObject({ status: 403 });
          await expect(
            search("tolerant/", { type: "TIMED", text: "I02", maxEdits: 3 }),
          ).resolves.toMatchObject({ status: 400 });
          await db.authSession.update({
            where: { id: session.sessionId },
            data: { revokedAt: clock() },
          });
          await expect(
            fetch(mine, { headers: conditional }),
          ).resolves.toMatchObject({ status: 401 });
          await expect(
            search("", { type: "TIMED", text: "I02" }),
          ).resolves.toMatchObject({ status: 401 });
        }
      } finally {
        listener.closeAllConnections();
        await new Promise<void>((resolve) => listener.close(() => resolve()));
        await db.$transaction([
          db.timedAppointment.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.refreshToken.deleteMany({
            where: { session: { userId: { in: owners } } },
          }),
          db.authSession.deleteMany({ where: { userId: { in: owners } } }),
          db.calendar.deleteMany({ where: { ownerId: { in: owners } } }),
          db.user.deleteMany({ where: { id: { in: owners } } }),
        ]);
      }
    });
  },
  15_000,
);
