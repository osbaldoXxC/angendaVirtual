import { expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { holdRpoWriteAuthority } from "../src/rpo-write-authority.js";
vi.mock("../src/rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));
const actor = "00000000-0000-4000-8000-000000000001",
  owner = "00000000-0000-4000-8000-000000000002",
  sid = "00000000-0000-4000-8000-000000000003",
  token = "A".repeat(43);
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
import traces from "../../../docs/operacion/evidencias/I02/T-030d/delivery.json";
import { randomBytes } from "node:crypto";
import { createPushDeviceService } from "../src/push-devices.js";
import {
  deliverExpoReminderInLab,
  checkExpoReminderReceiptInLab,
} from "../src/reminder-delivery.js";
import * as timed from "../src/reminder-worker.js";
import * as civil from "../src/reminder-civil.js";
for (const [name, trace] of Object.entries(traces))
  for (const isCivil of trace.length > 1 &&
  !["Replayed", "KeyConflict", "Revoke", "Inactive"].includes(name)
    ? [false, true]
    : [false]) {
    it(name + (isCivil ? " civil" : " timed"), async () => {
      const encryptionKey = randomBytes(32),
        digestKey = randomBytes(32);
      const input = {
        requestKey: actor,
        deviceId: owner,
        token: "ExpoPushToken[synthetic]",
        consent: true,
      };
      const keys = { encryptionKey, digestKey },
        dueAt = new Date(now + 1000);
      let registrationId = "",
        device: Record<string, unknown> = {},
        key = "",
        attempted = false;
      const send = vi.fn(),
        receipt = vi.fn();
      try {
        for (const [, s] of trace) {
          if (!registrationId) {
            const sets = ["invalid", "expired", "denied"].includes(s)
              ? []
              : s === "revoked"
                ? [[]]
                : [[], s === "existing" ? [{ id: owner }] : []];
            const { db, done, write } = synthetic(s, ...sets);
            const api = createPushDeviceService({ prisma: db, clock, ...keys });
            expect(
              await api.register(token, { ...input, consent: s !== "invalid" }),
            ).toEqual({
              status:
                s === "expired" || s === "revoked"
                  ? "unauthorized"
                  : s === "denied"
                    ? "unavailable"
                    : s === "existing"
                      ? "state-conflict"
                      : s,
            });
            done();
            if (s !== "registered") {
              expect(write).not.toHaveBeenCalled();
              continue;
            }
            expect(write).toHaveBeenCalledTimes(3);
            const [
              ,
              rid,
              user_id,
              session_id,
              device_id,
              token_digest,
              token_ciphertext,
              token_nonce,
              token_tag,
            ] = write.mock.calls[0];
            registrationId = String(rid);
            device = {
              user_id,
              session_id,
              device_id,
              token_digest,
              token_ciphertext,
              token_nonce,
              token_tag,
              payload_digest: write.mock.calls[1][4],
            };
            expect(write.mock.calls.flat()).not.toContain(input.token);
            continue;
          }
          if (["replayed", "inactive", "keyConflict", "revoke"].includes(s)) {
            const { db, done, write } = synthetic(s, [
              {
                id: registrationId,
                payload_digest: device.payload_digest,
                revoked_at: s === "inactive" ? clock() : null,
              },
            ]);
            const api = createPushDeviceService({ prisma: db, clock, ...keys });
            if (s === "revoke") {
              expect(await api.revoke(token, { deviceId: owner })).toEqual({
                status: "revoked",
              });
              expect(write).toHaveBeenCalledTimes(2);
              expect(write.mock.calls[0][0].join(" ")).toContain(
                "token_ciphertext = NULL",
              );
            } else {
              expect(
                await api.register(token, {
                  ...input,
                  token:
                    s === "keyConflict"
                      ? "ExpoPushToken[changed]"
                      : input.token,
                }),
              ).toEqual({
                status:
                  s === "inactive"
                    ? "state-conflict"
                    : s === "keyConflict"
                      ? "idempotency-conflict"
                      : "replayed",
              });
              expect(write).not.toHaveBeenCalled();
            }
            done();
            continue;
          }
          vi.stubEnv("AGENDA_ALLOW_SYNTHETIC_DB", s === "disabled" ? "0" : "1");
          vi.stubEnv("AGENDA_TEST_PREPARED", "1");
          const destination = { registrationId, ...keys },
            job = isCivil
              ? { civilReminderId: owner, sessionId: sid }
              : { outboxId: owner, sessionId: sid };
          let current = clock(),
            locks = 0;
          const lock = async () => ({
            dueAt,
            validUntil: now + 30000,
            consentBy: clock(),
            attemptedAt: attempted ? dueAt : null,
          });
          vi.spyOn(timed, "lockTimedDelivery").mockImplementation(lock);
          vi.spyOn(timed, "lockTimedReceipt").mockResolvedValue({
            consentBy: clock(),
          });
          vi.spyOn(civil, "lockCivilDelivery").mockImplementation(async () => ({
            ...(await lock()),
            attemptedAt: null,
          }));
          const update = vi.fn(),
            create = vi.fn(async ({ data }) => {
              key = data.idempotencyKey;
              attempted = true;
            });
          const tx = {
            reminderDeliveryAttempt: {
              create,
              update,
              count: async () => (s === "duplicate" ? 1 : 0),
            },
            reminderOutbox: { update: vi.fn() },
            $queryRaw: async (parts: TemplateStringsArray) => {
              if (parts.join(" ").includes("FROM push_devices")) {
                locks++;
                if (s === "ambiguous") return [device, device];
                if (s === "lost" && locks === 2) return [];
                if (s === "deviceChanged" && locks === 2)
                  return [{ ...device, payload_digest: "" }];
                return [device];
              }
              return [
                {
                  idempotency_key:
                    s === "changedTicket" && locks > 1 ? actor : key,
                  provider_ticket_id: "ticket",
                  receipt_status: s === "final" ? "rejected" : "pending",
                },
              ];
            },
          };
          const db = {
            $transaction: async (work: (t: unknown) => unknown) => work(tx),
          } as unknown as PrismaClient;
          if (s === "thrown") send.mockRejectedValue(Error("offline"));
          else
            send.mockResolvedValue(
              s === "rejected"
                ? { status: "rejected" }
                : {
                    status: "accepted",
                    ticketId: s === "uncertain" ? "?" : "ticket",
                  },
            );
          if (s === "receiptFailure")
            receipt.mockRejectedValue(Error("offline"));
          else
            receipt.mockResolvedValue({
              status: s === "receipt" ? "provider-accepted" : "pending",
            });
          if (attempted) {
            receipt.mockClear();
            const result = await checkExpoReminderReceiptInLab(
              db,
              job,
              () => dueAt,
              destination,
              { receipt },
            );
            expect(result).toBe(
              s === "final"
                ? "rejected"
                : s === "changedTicket"
                  ? null
                  : s === "receiptFailure"
                    ? "uncertain"
                    : s === "receipt"
                      ? "provider-accepted"
                      : "pending",
            );
            expect(receipt).toHaveBeenCalledTimes(s === "final" ? 0 : 1);
            expect(update).toHaveBeenCalledTimes(
              s === "changedTicket" || s === "final" ? 0 : 1,
            );
            expect(send).toHaveBeenCalledTimes(1);
            continue;
          }
          const schedule = {
            now: () => current,
            waitForDue: async () => {
              current = s === "stale" ? new Date(now + 30000) : dueAt;
              return s === "aborted"
                ? AbortSignal.abort()
                : new AbortController().signal;
            },
            isSilent: () => s === "silent",
          };
          const result = await deliverExpoReminderInLab(
            db,
            isCivil ? job : { ...job, reservation: token },
            schedule,
            destination,
            { send, receipt },
          );
          const outcome =
            s === "thrown"
              ? "uncertain"
              : ["accepted", "rejected", "uncertain"].includes(s)
                ? s
                : "denied";
          expect(result).toEqual({
            attempt: outcome,
            receipt: outcome === "accepted" ? "pending" : null,
          });
          if (outcome === "denied") {
            expect(create).not.toHaveBeenCalled();
            expect(send).not.toHaveBeenCalled();
          } else {
            expect(create).toHaveBeenCalledWith({
              data: expect.objectContaining({
                outcome: "uncertain",
                registrationId,
                attemptedAt: dueAt,
              }),
            });
            expect(send).toHaveBeenCalledWith(input.token, expect.any(String));
            expect(send).toHaveBeenCalledTimes(1);
            expect(receipt).toHaveBeenCalledTimes(s === "accepted" ? 1 : 0);
          }
        }
      } finally {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
      }
    });
  }
