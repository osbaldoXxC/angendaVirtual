import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { expect, it } from "vitest";
import { createApplicationHttpApp } from "../src/application-http.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "I02 isolates reads, timed lifecycle writes and revision pages by owner and session",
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
          const appointments = base + "/api/v1/appointments/";
          const detail = appointments + appointmentId;
          const request = (path: string, input?: object) =>
            fetch(path, {
              method: input ? "POST" : "GET",
              headers: {
                ...auth,
                ...(input
                  ? { "Content-Type": "application/json", "X-Agenda-CSRF": "1" }
                  : {}),
              },
              ...(input ? { body: JSON.stringify(input) } : {}),
            });
          const foreign = records.find(
            (entry) => entry.appointmentId !== appointmentId,
          );
          if (!foreign) throw new Error("Second synthetic owner required");
          await expect(
            request(appointments + foreign.appointmentId),
          ).resolves.toMatchObject({ status: 404 });
          await expect(
            request(appointments + foreign.appointmentId + "/cancel", {
              requestKey: randomUUID(),
              baseVersion: 1,
              confirmed: true,
            }),
          ).resolves.toMatchObject({ status: 404 });

          const original = await request(detail);
          expect(original.status).toBe(200);
          expect(await original.json()).toMatchObject({
            id: appointmentId,
            version: 1,
            cancelledAt: null,
          });
          const detailTag = original.headers.get("etag");
          if (!detailTag) throw new Error("Detail must supply a validator");
          const conditionalDetail = { ...auth, "If-None-Match": detailTag };
          await expect(
            fetch(detail, { headers: conditionalDetail }),
          ).resolves.toMatchObject({ status: 304 });

          const cancel = {
            requestKey: randomUUID(),
            baseVersion: 1,
            confirmed: true,
          };
          await expect(
            request(detail + "/cancel", { ...cancel, confirmed: false }),
          ).resolves.toMatchObject({ status: 400 });
          await expect(
            request(detail + "/cancel", { ...cancel, baseVersion: 2 }),
          ).resolves.toMatchObject({ status: 412 });
          for (let attempt = 0; attempt < 2; attempt++) {
            const cancelled = await request(detail + "/cancel", cancel);
            expect(cancelled.status).toBe(200);
            expect(await cancelled.json()).toEqual({ version: 2 });
          }
          const changed = await fetch(detail, { headers: conditionalDetail });
          expect(changed.status).toBe(200);
          expect(changed.headers.get("etag")).not.toBe(detailTag);
          expect(await changed.json()).toMatchObject({
            id: appointmentId,
            version: 2,
            cancelledAt: expect.any(String),
          });

          const preview = await request(detail + "/deletion-preview");
          expect(preview.status).toBe(200);
          const impact = await preview.json();
          expect(impact).toMatchObject({
            version: 2,
            assignments: [],
            impactToken: expect.stringMatching(/^[0-9a-f]{64}$/),
          });
          const deletion = await request(detail + "/delete", {
            requestKey: randomUUID(),
            baseVersion: 2,
            confirmed: true,
            impactToken: impact.impactToken,
          });
          expect(deletion.status).toBe(200);
          expect(await deletion.json()).toEqual({ version: 3 });
          await expect(request(detail)).resolves.toMatchObject({ status: 404 });
          const deleted = await request(appointments + "deleted");
          expect(deleted.status).toBe(200);
          expect(await deleted.json()).toMatchObject({
            items: [{ id: appointmentId, version: 3 }],
          });
          const restored = await request(detail + "/restore", {
            requestKey: randomUUID(),
            baseVersion: 3,
            confirmed: true,
          });
          expect(restored.status).toBe(200);
          expect(await restored.json()).toEqual({ version: 4 });
          const history = await request(detail + "/revisions");
          expect(history.status).toBe(200);
          expect(await history.json()).toMatchObject({
            items: [
              { version: 4, operation: "RESTORE" },
              { version: 3, operation: "DELETE" },
              { version: 2, operation: "CANCEL" },
            ],
            nextCursor: null,
          });
          const timedPage = await request(detail + "/revisions/page/4");
          expect(timedPage.status).toBe(200);
          expect(await timedPage.json()).toMatchObject({
            items: [{ version: 3 }, { version: 2 }],
            nextCursor: null,
          });
          const civil = await request(appointments + "civil", {
            calendarId,
            requestKey: randomUUID(),
            type: "DATE_ONLY",
            startDate: new Date(clock().getTime() + 604_800_000)
              .toISOString()
              .slice(0, 10),
            title: "Cita civil sintética",
            reason: "Ensayo",
            place: "Local",
            modality: "VIRTUAL",
            visibility: "PRIVATE",
          });
          expect(civil.status).toBe(201);
          const civilId: string = (await civil.json()).id;
          const civilDetail = appointments + "civil/" + civilId;
          const civilHistory = await request(civilDetail + "/revisions");
          expect(civilHistory.status).toBe(200);
          expect(await civilHistory.json()).toMatchObject({
            items: [{ version: 1, operation: "CREATE" }],
            nextCursor: null,
          });
          for (const empty of [
            civilDetail + "/revisions/page/1",
            civilDetail + "/historical-corrections/history",
            detail + "/historical-corrections/history",
          ]) {
            const response = await request(empty);
            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({
              items: [],
              nextCursor: null,
            });
          }
          for (const invalid of [
            detail + "/revisions/page/2147483648",
            civilDetail + "/revisions/page/2147483648",
            civilDetail + "/historical-corrections/history/page/2147483648",
            detail + "/historical-corrections/history/page/2147483648",
          ])
            await expect(request(invalid)).resolves.toMatchObject({
              status: 400,
            });

          const categories = base + "/api/v1/categories";
          const categoryInput = {
            requestKey: randomUUID(),
            name: "Ensayo de catálogo I02",
            color: "#346EA8",
          };
          const category = await request(categories + "/", categoryInput);
          expect(category.status).toBe(201);
          const savedCategory = await category.json();
          expect(savedCategory).toMatchObject({ version: 1 });
          const categoryReplay = await request(categories + "/", categoryInput);
          expect(categoryReplay.status).toBe(200);
          expect(await categoryReplay.json()).toEqual(savedCategory);
          await expect(
            request(categories + "/", {
              ...categoryInput,
              name: "Otro nombre",
            }),
          ).resolves.toMatchObject({ status: 409 });
          const catalog = await request(categories + "/");
          expect(catalog.status).toBe(200);
          expect(await catalog.json()).toEqual({
            items: [
              {
                ...savedCategory,
                name: categoryInput.name,
                color: categoryInput.color,
              },
            ],
            nextCursor: null,
          });
          await expect(
            request(categories + "/page/" + randomUUID()),
          ).resolves.toMatchObject({ status: 400 });
          await expect(
            request(categories + "/appointments/" + foreign.appointmentId),
          ).resolves.toMatchObject({ status: 404 });
          const retire = {
            requestKey: randomUUID(),
            baseVersion: 1,
            confirmed: true,
          };
          const categoryRetired = await request(
            categories + "/" + savedCategory.id + "/retire",
            retire,
          );
          expect(categoryRetired.status).toBe(200);
          expect(await categoryRetired.json()).toEqual({ version: 2 });
          const activeCategories = await request(categories + "/");
          expect(await activeCategories.json()).toEqual({
            items: [],
            nextCursor: null,
          });

          const modalities = base + "/api/v1/custom-modalities/me";
          const modalityInput = {
            requestKey: randomUUID(),
            name: "Modalidad I02",
          };
          const modality = await request(modalities + "/create", modalityInput);
          expect(modality.status).toBe(201);
          const savedModality = await modality.json();
          const editModality = await request(
            modalities + "/" + savedModality.id + "/edit",
            {
              ...retire,
              requestKey: randomUUID(),
              name: "Modalidad editada I02",
            },
          );
          expect(editModality.status).toBe(200);
          expect(await editModality.json()).toEqual({
            id: savedModality.id,
            version: 2,
          });
          const modalityPath = modalities + "/" + savedModality.id;
          const modalityHistory = await request(modalityPath + "/history");
          expect(modalityHistory.status).toBe(200);
          expect(await modalityHistory.json()).toMatchObject({
            items: [
              { version: 2, name: "Modalidad editada I02" },
              { version: 1, name: modalityInput.name },
            ],
            nextCursor: null,
          });
          const olderModalityRevisions = await request(
            modalityPath + "/history/page/2",
          );
          expect(olderModalityRevisions.status).toBe(200);
          expect(await olderModalityRevisions.json()).toMatchObject({
            items: [{ version: 1, name: modalityInput.name }],
            nextCursor: null,
          });
          await expect(
            request(modalityPath + "/history/page/3"),
          ).resolves.toMatchObject({ status: 400 });
          await expect(
            request(modalityPath + "/retire", retire),
          ).resolves.toMatchObject({ status: 412 });
          const modalityRetired = await request(modalityPath + "/retire", {
            ...retire,
            requestKey: randomUUID(),
            baseVersion: 2,
          });
          expect(modalityRetired.status).toBe(200);
          const activeModalities = await request(modalities);
          expect(await activeModalities.json()).toEqual({
            items: [],
            nextCursor: null,
          });
          const retiredModalities = await request(modalities + "/retired");
          expect(await retiredModalities.json()).toMatchObject({
            items: [{ id: savedModality.id, name: "Modalidad editada I02" }],
            nextCursor: null,
          });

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
          db.customModalityReceipt.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.customModalityRevision.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.customModality.deleteMany({ where: { ownerId: { in: owners } } }),
          db.categoryReceipt.deleteMany({ where: { ownerId: { in: owners } } }),
          db.categoryRevision.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.category.deleteMany({ where: { ownerId: { in: owners } } }),
          db.civilAppointmentRevision.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.civilAppointmentRequest.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.civilAppointmentCategorySet.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.civilAppointment.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointmentMutationReceipt.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointmentRevision.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointmentAudit.deleteMany({
            where: { ownerId: { in: owners } },
          }),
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
