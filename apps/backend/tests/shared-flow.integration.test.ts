import { randomBytes, randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";
import { hashPasswordBytes } from "../src/password-hash.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { createAssistantInvitationService } from "../src/assistant-invitations.js";
import { revokeAssistantLink } from "../src/assistant-link-revocation.js";
import { querySharedAgenda } from "../src/shared-agenda.js";
import { createOwnedTimedAppointment } from "../src/timed-appointment-service.js";
import { shareAppointment } from "../src/appointment-privacy.js";
import { assignAppointment } from "../src/appointment-assignments.js";
import { acknowledgeOwnAssignment } from "../src/assignment-acknowledgments.js";
import { completeOwnAssignment } from "../src/assignment-completion.js";
import { createAppointmentChangeRequest } from "../src/appointment-change-requests.js";
import { createApprovalChallengeService } from "../src/approval-challenges.js";
import { applyApprovedChange } from "../src/approval-text-mutation.js";

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "revokes a partially completed appointment and readmits only through a fresh invitation",
  async () => {
    await withSyntheticCustody(async (db) => {
      const clock = () => new Date();
      async function account() {
        const id = randomUUID(),
          calendarId = randomUUID(),
          localPart = "qa" + id.slice(0, 12);
        const passwordHash = await hashPasswordBytes(randomBytes(32));
        return db.$transaction(async (tx) => {
          await tx.user.create({
            data: { id, calendar: { create: { id: calendarId } } },
          });
          await tx.userCredential.create({
            data: {
              userId: id,
              localPart,
              domainAscii: "example.test",
              passwordHash,
              verifiedAt: clock(),
            },
          });
          const session = await issueAuthenticatedSession(
            tx,
            id,
            null,
            clock(),
          );
          if (session.status !== "issued")
            throw Error("Synthetic session missing");
          return {
            id,
            calendarId,
            email: localPart + "@example.test",
            token: session.accessToken,
          };
        });
      }
      const owner = await account(),
        assistant = await account();
      let invitation = "",
        code = "";
      const service = createAssistantInvitationService({
        prisma: db,
        clock,
        hmacKey: randomBytes(32),
        admit: async () => true,
        provider: async (mail) => {
          invitation = mail.token;
          return "accepted";
        },
      });
      async function issue() {
        invitation = "";
        expect(await service.issue(owner.token, assistant.email)).toBe(
          "accepted",
        );
        expect(invitation.length).toBe(43);
        return invitation;
      }
      const read = (id: string) =>
        querySharedAgenda(db, assistant.token, owner.id, clock, {
          kind: "detail",
          id,
        });
      async function create(visibility: "SHARED" | "PRIVATE", hours: number) {
        const result = await createOwnedTimedAppointment(
          db,
          owner.token,
          {
            calendarId: owner.calendarId,
            requestKey: randomUUID(),
            title: "QA",
            reason: "QA",
            place: "Virtual",
            modality: "VIRTUAL",
            visibility,
            timeZone: "UTC",
            startsAt: new Date(Date.now() + hours * 3600000).toISOString(),
          },
          clock,
        );
        if (result.status !== "created") throw Error(result.status);
        return result.appointmentId;
      }
      const all = await create("SHARED", 24),
        selected = await create("PRIVATE", 28);
      const unused = await issue(),
        first = await issue();
      expect((await read(all)).status).toBe("not-found");
      expect((await service.accept(owner.token, first)).status).toBe("denied");
      const accept = (token: string) => service.accept(assistant.token, token);
      expect((await accept(first)).status).toBe("accepted");
      expect((await accept(first)).status).toBe("denied");
      const link = await db.ownerAssistantLink.findFirstOrThrow({
        where: { ownerId: owner.id, assistantId: assistant.id },
      });
      expect((await read(selected)).status).toBe("not-found");
      expect(
        (
          await shareAppointment(
            db,
            owner.token,
            selected,
            {
              requestKey: randomUUID(),
              baseVersion: 1,
              confirmed: true,
              viewers: [{ linkId: link.id, revision: link.revision }],
            },
            clock,
          )
        ).status,
      ).toBe("applied");
      expect((await read(selected)).status).toBe("ok");
      const request = await createAppointmentChangeRequest(
        db,
        assistant.token,
        {
          appointmentId: all,
          baseVersion: 1,
          requestKey: randomUUID(),
          patch: { title: "Updated" },
        },
        clock,
      );
      if (request.status !== "created") throw Error(request.status);
      expect(await read(all)).toMatchObject({ items: [{ title: "QA" }] });
      const approval = createApprovalChallengeService({
        prisma: db,
        clock,
        hmacKey: randomBytes(32),
        admit: async () => true,
        provider: async (mail) => {
          code = mail.code;
          return "accepted";
        },
        apply: applyApprovedChange,
      });
      const challenge = await approval.start(
        owner.token,
        request.requestId,
        randomUUID(),
      );
      if (challenge.status !== "created") throw Error(challenge.status);
      expect(
        await approval.approve(
          owner.token,
          request.requestId,
          challenge.challengeId,
          randomUUID(),
          code,
        ),
      ).toBe("applied");
      expect(await read(all)).toMatchObject({ items: [{ title: "Updated" }] });
      for (const [assigneeId, baseVersion] of [
        [owner.id, 2],
        [assistant.id, 3],
      ] as const) {
        expect(
          (
            await assignAppointment(
              db,
              owner.token,
              all,
              { requestKey: randomUUID(), assigneeId, baseVersion },
              clock,
            )
          ).status,
        ).toBe("assigned");
      }
      const detail = await read(all);
      if (detail.status !== "ok" || !detail.items[0]?.assignment)
        throw Error("Assignment missing");
      const assignment = detail.items[0].assignment.id,
        revision = detail.items[0].version;
      expect(
        (
          await acknowledgeOwnAssignment(
            db,
            assistant.token,
            assignment,
            { revision },
            clock,
          )
        ).status,
      ).toBe("acknowledged");
      expect(
        await completeOwnAssignment(
          db,
          assistant.token,
          assignment,
          { revision, confirmed: true },
          clock,
        ),
      ).toMatchObject({ status: "completed", appointmentCompleted: false });
      expect(
        (await revokeAssistantLink(db, owner.token, assistant.id, clock))
          .status,
      ).toBe("revoked");
      expect((await read(all)).status).toBe("not-found");
      expect((await read(selected)).status).toBe("not-found");
      expect((await accept(unused)).status).toBe("denied");
      expect((await accept(await issue())).status).toBe("accepted");
      expect((await accept(unused)).status).toBe("denied");
      expect((await read(selected)).status).toBe("not-found");
      expect(await read(all)).toMatchObject({ items: [{ assignment: null }] });
    });
  },
  30000,
);
