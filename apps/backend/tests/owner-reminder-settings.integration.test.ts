import { queryAssignedAgenda } from "../src/assigned-agenda.js";
import { listOwnAssistantLinks } from "../src/collaboration-queries.js";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { setTimedAppointmentCategories } from "../src/categories.js";
import { shareAppointment } from "../src/appointment-privacy.js";
import { querySharedAgenda } from "../src/shared-agenda.js";
import { listAppointmentComments } from "../src/appointment-comments.js";
import { assignAppointment } from "../src/appointment-assignments.js";
import { replaceGeneralReminderPreferences } from "../src/general-reminder-preferences.js";
import { createConfirmedReminders } from "../src/reminder-service.js";
import {
  getOwnerReminderSettings,
  saveOwnerReminderSettings,
} from "../src/owner-reminder-settings.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test" ||
  !["postgresql:", "postgres:"].includes(new URL(url).protocol) ||
  !["", "?schema=public"].includes(new URL(url).search)
)
  throw new Error("Requires isolated synthetic agenda_test");

describe.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "owner reminder settings",
  () => {
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    });
    const ownerId = randomUUID(),
      otherId = randomUUID(),
      includedId = randomUUID(),
      linkId = randomUUID(),
      selectedId = randomUUID(),
      inheritedId = randomUUID(),
      noAlertsId = randomUUID(),
      categoryId = randomUUID(),
      legacyId = randomUUID(),
      calendarId = randomUUID(),
      appointmentId = randomUUID();
    const now = new Date("2026-12-17T11:00:00Z");
    const clock = () => now;
    const users = [ownerId, otherId, includedId];
    let owner: string, other: string, included: string;
    beforeAll(async () => {
      await db.user.create({
        data: { id: ownerId, calendar: { create: { id: calendarId } } },
      });
      await db.user.create({ data: { id: otherId } });
      await db.user.create({ data: { id: includedId } });
      await db.ownerAssistantLink.createMany({
        data: [includedId, otherId].map((assistantId) => ({
          id: assistantId === includedId ? linkId : randomUUID(),
          ownerId,
          assistantId,
          status: "ACTIVE" as const,
          revision: 1,
        })),
      });
      for (const user of users) {
        const session = await db.$transaction((tx) =>
          issueAuthenticatedSession(tx, user, null, now),
        );
        if (session.status !== "issued") throw new Error("Session unavailable");
        if (user === ownerId) owner = session.accessToken;
        else if (user === otherId) other = session.accessToken;
        else included = session.accessToken;
      }
      for (const id of [
        appointmentId,
        selectedId,
        inheritedId,
        legacyId,
        noAlertsId,
      ])
        await db.timedAppointment.create({
          data: {
            id,
            ownerId,
            calendarId,
            startsAt: new Date("2026-12-18T11:00:00Z"),
            endsAt: new Date("2026-12-18T12:00:00Z"),
            title: "Prueba",
            timeZone: "America/Mexico_City",
            reason: "Ficticio",
            place: "Local",
            modality: "VIRTUAL",
            priority: "NORMAL",
            visibility: "PRIVATE",
            createdAt: now,
          },
        });
    });
    afterAll(async () => {
      await db.$executeRaw`DELETE FROM reminder_outbox WHERE reminder_id IN (SELECT id FROM scheduled_reminders WHERE owner_id = ${ownerId}::uuid)`;
      await db.$executeRaw`DELETE FROM scheduled_reminders WHERE owner_id = ${ownerId}::uuid`;
      await db.$executeRaw`DELETE FROM appointment_reminder_preferences WHERE appointment_id IN (SELECT id FROM timed_appointments WHERE owner_id = ${ownerId}::uuid)`;
      await db.$executeRaw`DELETE FROM general_reminder_preferences WHERE user_id = ${ownerId}::uuid`;
      await db.$executeRaw`DELETE FROM timed_appointment_category_revisions WHERE appointment_id = ${noAlertsId}::uuid`;
      await db.$executeRaw`DELETE FROM timed_appointment_category_sets WHERE appointment_id = ${noAlertsId}::uuid`;
      await db.$executeRaw`DELETE FROM timed_appointment_categories WHERE appointment_id = ${noAlertsId}::uuid`;
      await db.$executeRaw`DELETE FROM categories WHERE id = ${categoryId}::uuid`;
      await db.timedAppointmentMutationReceipt.deleteMany({
        where: { ownerId },
      });
      await db.timedAppointmentRevision.deleteMany({ where: { ownerId } });
      await db.timedAppointmentAudit.deleteMany({ where: { ownerId } });
      await db.timedAppointment.deleteMany({ where: { ownerId } });
      await db.ownerAssistantLink.deleteMany({ where: { ownerId } });
      await db.refreshToken.deleteMany({
        where: { session: { userId: { in: users } } },
      });
      await db.authSession.deleteMany({
        where: { userId: { in: users } },
      });
      await db.calendar.deleteMany({ where: { ownerId } });
      await db.user.deleteMany({ where: { id: { in: users } } });
      await db.$disconnect();
    });
    it("limits reassignment choices to the live scope of my own assignment", async () => {
      const id = randomUUID();
      const detail = { kind: "detail" as const, id };
      const event = await db.timedAppointment.findUniqueOrThrow({
        where: { id: appointmentId },
      });
      await db.timedAppointment.create({
        data: { ...event, id, viewerLinks: undefined, visibility: "SHARED" },
      });
      const assignment = {
        id: randomUUID(),
        appointmentId: id,
        ownerId,
        assigneeId: includedId,
        linkRevision: 1,
        createdAt: now,
      };
      try {
        const links = await listOwnAssistantLinks(db, owner, null, clock);
        if (links.status !== "ok") throw Error("links");
        const alias = links.items.find((l) => l.assistantId === otherId)?.alias;
        expect(alias).toBeTruthy();
        const read = () =>
          querySharedAgenda(db, included, ownerId, clock, detail);
        expect(await read()).toMatchObject({
          status: "ok",
          items: [{ reassignmentTargets: [] }],
        });
        await db.appointmentAssignment.create({ data: assignment });
        const expected = {
          status: "ok",
          items: [{ reassignmentTargets: [{ id: otherId, alias }] }],
        };
        expect(await read()).toMatchObject(expected);
        expect(
          await queryAssignedAgenda(db, included, clock, ownerId, detail),
        ).toMatchObject(expected);
        expect(
          await queryAssignedAgenda(db, other, clock, ownerId, detail),
        ).toMatchObject({ status: "not-found" });
        await db.timedAppointment.update({
          where: { id },
          data: { viewerLinks: { [linkId]: 1 } },
        });
        expect(await read()).toMatchObject({
          status: "ok",
          items: [{ reassignmentTargets: [] }],
        });
        expect(
          await querySharedAgenda(db, other, ownerId, clock, detail),
        ).toMatchObject({ status: "not-found" });
      } finally {
        await db.appointmentAssignment.deleteMany({
          where: { appointmentId: id },
        });
        await db.timedAppointment.delete({ where: { id } });
      }
    });
    it("saves exact settings, checks observations, permits edits and safely reactivates", async () => {
      await withSyntheticCustody(async (guarded) => {
        const base = {
          appointmentId,
          revision: 1,
          confirmed: true,
          saveAsDefault: false,
          offsetsMs: [60000],
          observedOffsetsMs: null,
          observedDefaultsMs: [],
        };
        expect(
          (await getOwnerReminderSettings(guarded, other, appointmentId, clock))
            .status,
        ).toBe("not-found");
        expect(
          await saveOwnerReminderSettings(guarded, owner, base, clock),
        ).toMatchObject({
          status: "ok",
          revision: 1,
          offsetsMs: [60000],
          defaultsMs: [],
        });
        expect(
          (await saveOwnerReminderSettings(guarded, owner, base, clock)).status,
        ).toBe("state-conflict");
        expect(
          (
            await saveOwnerReminderSettings(
              guarded,
              owner,
              { ...base, revision: 2 },
              clock,
            )
          ).status,
        ).toBe("version-conflict");
        expect(
          (
            await saveOwnerReminderSettings(
              guarded,
              owner,
              {
                ...base,
                observedOffsetsMs: [60000],
                offsetsMs: [],
                saveAsDefault: true,
              },
              clock,
            )
          ).status,
        ).toBe("ok");
        expect(
          await getOwnerReminderSettings(guarded, owner, appointmentId, clock),
        ).toMatchObject({ status: "ok", offsetsMs: [], defaultsMs: [] });
        expect(
          (
            await saveOwnerReminderSettings(
              guarded,
              owner,
              { ...base, observedOffsetsMs: [] },
              clock,
            )
          ).status,
        ).toBe("ok");
        const rows = await db.$queryRaw<
          Array<{ cancelled_at: Date | null }>
        >`SELECT cancelled_at FROM scheduled_reminders WHERE appointment_id = ${appointmentId}::uuid`;
        expect(rows).toEqual([{ cancelled_at: null }]);
        expect(
          (
            await saveOwnerReminderSettings(
              guarded,
              owner,
              { ...base, observedOffsetsMs: [60000], offsetsMs: [86400000] },
              clock,
            )
          ).status,
        ).toBe("invalid");
      });
    });
    it("preserves the explicit choice of no reminders when categories change", async () => {
      await withSyntheticCustody(async (guarded) => {
        const previous = await getOwnerReminderSettings(
          guarded,
          owner,
          noAlertsId,
          clock,
        );
        if (previous.status !== "ok")
          throw new Error("Missing reminder settings");
        expect(previous.offsetsMs).toBeNull();
        expect(
          await saveOwnerReminderSettings(
            guarded,
            owner,
            {
              appointmentId: noAlertsId,
              revision: 1,
              confirmed: true,
              saveAsDefault: false,
              offsetsMs: [],
              observedOffsetsMs: null,
              observedDefaultsMs: previous.defaultsMs,
            },
            clock,
          ),
        ).toMatchObject({ status: "ok", offsetsMs: [] });
        await db.$executeRaw`INSERT INTO categories (id,owner_id,name,color,created_at) VALUES (${categoryId}::uuid,${ownerId}::uuid,'Prueba','azul',${now})`;
        expect(
          await setTimedAppointmentCategories(
            guarded,
            owner,
            noAlertsId,
            {
              requestKey: randomUUID(),
              baseVersion: 1,
              categoryIds: [categoryId],
            },
            clock,
          ),
        ).toMatchObject({ status: "applied", version: 2 });
        expect(
          await getOwnerReminderSettings(guarded, owner, noAlertsId, clock),
        ).toMatchObject({ status: "ok", revision: 2, offsetsMs: [] });
      });
    });
    it("keeps legacy reminders eligible when an inherited interval is removed from defaults", async () => {
      await withSyntheticCustody(async (guarded) => {
        const offsetsMs = [300000, 600000];
        const change = (next: number[]) =>
          replaceGeneralReminderPreferences(
            guarded,
            owner,
            { offsetsMs: next, futureOnly: true },
            clock,
          );
        expect(await change(offsetsMs)).toMatchObject({ status: "ok" });
        expect(
          await createConfirmedReminders(
            guarded,
            owner,
            {
              appointmentId: legacyId,
              recipientId: ownerId,
              revision: 1,
              confirmed: true,
              customOffsetMs: [],
            },
            clock,
          ),
        ).toMatchObject({ status: "created" });
        const pinned = () =>
          db.appointmentReminderPreference.count({
            where: { appointmentId: legacyId },
          });
        expect(await pinned()).toBe(0);
        expect(await change([600000])).toMatchObject({ status: "ok" });
        expect(await pinned()).toBe(1);
        expect(await change([])).toMatchObject({ status: "ok" });
        expect(await pinned()).toBe(2);
        expect(
          await getOwnerReminderSettings(guarded, owner, legacyId, clock),
        ).toMatchObject({ status: "ok", offsetsMs, defaultsMs: [] });
      });
    });
    it("inherits three defaults, isolates an override and limits sharing to a live selected link", async () => {
      await withSyntheticCustody(async (guarded) => {
        const defaultsMs = [300000, 600000, 900000];
        const base = {
          appointmentId: selectedId,
          revision: 1,
          confirmed: true,
          saveAsDefault: true,
          offsetsMs: defaultsMs,
          observedOffsetsMs: null,
          observedDefaultsMs: [],
        };
        expect(
          await saveOwnerReminderSettings(guarded, owner, base, clock),
        ).toMatchObject({ status: "ok", defaultsMs, offsetsMs: defaultsMs });
        expect(
          await getOwnerReminderSettings(guarded, owner, inheritedId, clock),
        ).toMatchObject({ status: "ok", defaultsMs, offsetsMs: null });
        expect(
          await saveOwnerReminderSettings(
            guarded,
            owner,
            {
              ...base,
              appointmentId: inheritedId,
              saveAsDefault: false,
              observedDefaultsMs: defaultsMs,
              offsetsMs: [120000],
            },
            clock,
          ),
        ).toMatchObject({ status: "ok", defaultsMs, offsetsMs: [120000] });
        const share = {
          requestKey: randomUUID(),
          confirmed: true,
          baseVersion: 1,
          viewers: [{ linkId, revision: 1 }],
        };
        expect(
          await shareAppointment(
            guarded,
            owner,
            selectedId,
            { ...share, viewers: [{ linkId, revision: 2 }] },
            clock,
          ),
        ).toMatchObject({ status: "state-conflict" });
        expect(
          await shareAppointment(guarded, owner, selectedId, share, clock),
        ).toMatchObject({ status: "applied", version: 2 });
        expect(
          await getOwnerReminderSettings(guarded, owner, selectedId, clock),
        ).toMatchObject({
          status: "ok",
          revision: 2,
          offsetsMs: defaultsMs,
          defaultsMs,
        });
        const detail = { kind: "detail" as const, id: selectedId };
        expect(
          await querySharedAgenda(guarded, included, ownerId, clock, detail),
        ).toMatchObject({ status: "ok", items: [{ id: selectedId }] });
        expect(
          await querySharedAgenda(guarded, other, ownerId, clock, detail),
        ).toMatchObject({ status: "not-found" });
        expect(
          await querySharedAgenda(guarded, other, ownerId, clock, {
            kind: "list",
            cursor: null,
          }),
        ).toMatchObject({ status: "ok", items: [] });
        expect(
          await listAppointmentComments(
            guarded,
            other,
            selectedId,
            null,
            clock,
          ),
        ).toMatchObject({ status: "not-found" });
        expect(
          await assignAppointment(
            guarded,
            owner,
            selectedId,
            { requestKey: randomUUID(), baseVersion: 2, assigneeId: otherId },
            clock,
          ),
        ).toMatchObject({ status: "not-found" });
        await db.ownerAssistantLink.update({
          where: { id: linkId },
          data: { revision: 2 },
        });
        expect(
          await querySharedAgenda(guarded, included, ownerId, clock, detail),
        ).toMatchObject({ status: "not-found" });
      });
    });
  },
);
