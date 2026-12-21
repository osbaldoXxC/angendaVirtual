import { expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { holdRpoWriteAuthority } from "../src/rpo-write-authority.js";
vi.mock("../src/rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));
const actor = "00000000-0000-4000-8000-000000000001",
  owner = "00000000-0000-4000-8000-000000000002",
  sid = "00000000-0000-4000-8000-000000000003";
const now = Date.parse("2026-06-01T12:00:00Z"),
  clock = () => new Date(now);
function synthetic(mode: string, ...sets: unknown[][]) {
  vi.mocked(holdRpoWriteAuthority)
    .mockReset()
    .mockResolvedValue(mode !== "denied");
  let checks = 0;
  const query = vi.fn(
    async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const sql = parts.join("?").trim();
      if (sql.startsWith("SELECT id FROM auth_sessions"))
        return mode === "expired" ? [] : [{ id: sid }];
      if (sql.startsWith("UPDATE auth_sessions")) {
        checks++;
        return checks > 1 && mode === "revoked"
          ? []
          : [{ user_id: actor, id: sid }];
      }
      if (!sets.length)
        throw Error(
          "unexpected query " +
            sql.slice(0, 60) +
            " with " +
            values.length +
            " parameters",
        );
      return sets.shift();
    },
  );
  const write = vi.fn(
    async (_parts: TemplateStringsArray, ..._values: unknown[]) => 1,
  );
  const tx = { $queryRaw: query, $executeRaw: write };
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(tx),
  } as unknown as PrismaClient;
  return {
    query,
    write,
    db,
    done: () => {
      expect(sets).toEqual([]);
      if (mode === "revoked") expect(checks).toBe(2);
    },
  };
}
import traces from "../../../docs/operacion/evidencias/I02/T-030d/reservations.json";
import {
  reserveReminder,
  revalidateReminderReservation,
  assessUncertainReminderRetry,
  lockTimedReceipt,
  lockTimedDelivery,
} from "../src/reminder-worker.js";
import { digestOpaqueToken } from "../src/opaque-token.js";
const due = new Date(now + 60000),
  starts = new Date(now + 120000),
  expires = new Date(now + 240000);
for (const delegated of [false, true])
  for (const [name, trace] of Object.entries(traces))
    it(name + (delegated ? " delegated" : " owner"), async () => {
      let reservation = "";
      for (const [, s] of trace) {
        const retry = [
          "eligible",
          "noGuarantee",
          "mismatch",
          "stale",
          "rejected",
        ].includes(s);
        const attempted = retry || s === "uncertain" || s === "attempted";
        const credential = { verified_at: s === "unverified" ? due : clock() };
        const appointment = {
          version: 1,
          visibility: delegated ? "SHARED" : "PRIVATE",
          starts_at: starts,
          deleted_at: s === "deleted" ? clock() : null,
          cancelled_at: null,
          completed_at: s === "completed" ? clock() : null,
        };
        const reminder = {
          revision: s === "changed" ? 2 : 1,
          due_at: s === "tooLate" ? clock() : due,
          confirmed_at: s === "unconfirmed" ? null : clock(),
          cancelled_at: s === "cancelled" ? clock() : null,
          processed_at: null,
        };
        const outbox = {
          cancelled_at: null,
          dispatched_at: s === "delivered" || s === "receipt" ? clock() : null,
          delivery_attempted_at: attempted ? clock() : null,
          reservation_digest: reservation
            ? digestOpaqueToken(reservation)
            : null,
          reservation_session_id: s === "differentSession" ? actor : sid,
          reserved_at: reservation ? clock() : null,
          reserved_until:
            s === "elapsed"
              ? clock()
              : reservation || s === "held"
                ? due
                : null,
        };
        const sets: unknown[][] = [
          [
            {
              owner_id: owner,
              recipient_id: delegated ? actor : owner,
              appointment_id: sid,
            },
          ],
          [
            {
              expires_at: s === "expiredSession" ? clock() : expires,
              revoked_at: s === "revoked" ? clock() : null,
            },
          ],
          [{ id: owner }],
          ...(delegated ? [[{ status: "ACTIVE", revision: 2 }]] : []),
          [appointment],
          ...(delegated ? [[{ completed_at: null, link_revision: 2 }]] : []),
          [reminder],
          [outbox],
          [credential],
        ];
        const cut = [
          "missing",
          "noSession",
          "noCalendar",
          ...(delegated ? ["link"] : []),
          "noAppointment",
        ].indexOf(s);
        if (cut >= 0) sets.splice(cut, sets.length - cut, []);
        if (s === "absentReminder") sets[sets.length - 3] = [];
        if (s === "absentOutbox") sets[sets.length - 2] = [];
        if (s === "noCredential") sets[sets.length - 1] = [];
        if (["badId", "badTime", "corrupt", "noGuarantee"].includes(s))
          sets.length = 0;
        else if (retry)
          sets.push(
            [{ id: actor }],
            [
              {
                outcome: s === "rejected" ? "rejected" : "uncertain",
                attempted_at: clock(),
                idempotency_key: "key",
                provider_scope: "lab",
              },
            ],
          );
        else if (
          ["push", "noConsent", "delivery", "receipt", "noPreference"].includes(
            s,
          )
        )
          sets.push(
            s === "noConsent" || s === "noPreference" ? [] : [{ id: actor }],
          );
        const { db, write, query, done } = synthetic(
          s === "revoked" ? "session-row-revoked" : s,
          ...sets,
        );
        if (!reservation) {
          const result = await reserveReminder(
            db,
            s === "badId" ? "?" : owner,
            sid,
            s === "badTime" ? new Date(NaN) : s === "overlong" ? starts : due,
            clock,
          );
          if (s === "reserved") {
            expect(result).not.toBeNull();
            reservation = result!.reservation;
            expect(write.mock.calls[0].slice(1)).toEqual([
              digestOpaqueToken(reservation),
              sid,
              clock(),
              due,
              owner,
            ]);
          } else {
            expect(result).toBeNull();
            expect(write).not.toHaveBeenCalled();
          }
        } else if (retry) {
          const attempt = {
            outcome: "uncertain" as const,
            outboxId: owner,
            registrationId: actor,
            attemptedAt: clock(),
            providerScope: "lab",
            idempotencyKey: "key",
          };
          const guarantee = {
            providerScope: "lab",
            idempotencyKey: s === "mismatch" ? "other" : "key",
            deduplicates: true,
            validFrom: clock(),
            validUntil: s === "stale" ? clock() : due,
          };
          expect(
            await assessUncertainReminderRetry(
              db,
              owner,
              sid,
              reservation,
              clock,
              actor,
              { attempt, guarantee: s === "noGuarantee" ? null : guarantee },
            ),
          ).toBe(s === "eligible" ? "retry-eligible" : "denied");
        } else if (s === "receipt")
          expect(
            await lockTimedReceipt(
              { $queryRaw: query } as never,
              owner,
              sid,
              due,
            ),
          ).toEqual({ consentBy: clock() });
        else if (s === "delivery" || s === "noPreference")
          expect(
            await lockTimedDelivery(
              { $queryRaw: query } as never,
              owner,
              sid,
              reservation,
              due,
            ),
          ).toEqual(
            s === "delivery"
              ? {
                  dueAt: due,
                  consentBy: clock(),
                  validUntil: starts.getTime(),
                  attemptedAt: null,
                }
              : null,
          );
        else
          expect(
            await revalidateReminderReservation(
              db,
              owner,
              sid,
              s === "corrupt" ? "?" : reservation,
              clock,
              s === "push" || s === "noConsent"
                ? { kind: "push", registrationId: actor }
                : undefined,
            ),
          ).toBe(
            s === "internal" || s === "push"
              ? "dispatch-unavailable"
              : "denied",
          );
        done();
        if (s !== "reserved") expect(write).not.toHaveBeenCalled();
      }
    });
