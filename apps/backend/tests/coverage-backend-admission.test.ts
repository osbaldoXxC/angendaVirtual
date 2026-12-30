import { it, expect, vi } from "vitest";
import traces from "../../../docs/operacion/evidencias/I02/T-030d/admission.json";
import { randomBytes } from "node:crypto";
import {
  createIdentityAdmission,
  type IdentityAdmissionPolicies,
} from "../src/identity-admission.js";
const id = "00000000-0000-4000-8000-000000000001",
  requestId = "00000000-0000-4000-8000-000000000002";
const identity = { localPart: "test", domainAscii: "example.invalid" };
for (const op of [
  "login",
  "login-resend",
  "recovery",
  "recovery-resend",
  "registration",
  "invitation",
])
  for (const [name, trace] of Object.entries(traces)) {
    const retry = op.endsWith("-resend");
    if (!retry && (name === "Duplicate" || name === "Changed")) continue;
    if (name === "BadPolicy" && op !== "invitation" && op !== "login") continue;
    it(op + " " + name, async () => {
      const limits = [{ limit: 2, windowMs: 1000 }],
        normal = { identity: limits, global: limits, ip: limits };
      const policies: IdentityAdmissionPolicies = {
        "login-start": normal,
        "login-resend": normal,
        "registration-start": normal,
        "registration-verify": normal,
        "registration-resend": normal,
        "recovery-start": normal,
        "recovery-resend": normal,
        "invitation-issue": {
          owner: limits,
          recipient: limits,
          global: limits,
        },
      };
      const query = vi.fn(),
        write = vi.fn(),
        prisma = {
          $transaction: async (work: (tx: unknown) => unknown) =>
            work({ $queryRaw: query, $executeRaw: write }),
        } as never;
      const config = { prisma, policies, hmacKey: randomBytes(32) };
      if (name === "BadPolicy") {
        if (op === "login")
          policies["login-start"] = { ...normal, identity: [] };
        else
          policies["invitation-issue"].owner = [{ limit: 0, windowMs: 1000 }];
        expect(() => createIdentityAdmission(config)).toThrow(TypeError);
        return;
      }
      const api = createIdentityAdmission(config);
      let fingerprint: string | undefined;
      for (const [, s] of trace) {
        write.mockClear();
        query.mockReset().mockImplementation((parts: TemplateStringsArray) => {
          const sql = parts.join("?");
          if (s === "offline") throw Error("unavailable");
          if (sql.includes("FROM identity_admission_receipts"))
            return fingerprint ? [{ fingerprint }] : [];
          if (sql.includes("clock_timestamp"))
            return s === "unavailable"
              ? []
              : [{ now: new Date("2026-01-01T12:00:00Z") }];
          if (sql.includes("FROM identity_admission_events"))
            return [{ count: s === "saturated" ? 2 : 1 }];
          return [];
        });
        const ip =
            s === "malformed" && !retry
              ? "invalid"
              : s === "changed"
                ? "127.0.0.2"
                : "127.0.0.1",
          challengeId = s === "malformed" ? "bad" : id;
        const ok = await (op === "login"
          ? api.reserveLogin({ identity, ip })
          : op === "login-resend"
            ? api.admitLoginResend({ identity, ip, challengeId, requestId })
            : op === "recovery"
              ? api.admitRecovery({ userId: id, ip, operation: "start" })
              : op === "recovery-resend"
                ? api.admitRecovery({
                    userId: id,
                    ip,
                    operation: "resend",
                    challengeId,
                    requestId,
                  })
                : op === "registration"
                  ? api.admitRegistration({
                      identity,
                      ip,
                      operation: "registration-start",
                    })
                  : api.admitInvitation({ ownerId: challengeId, identity }));
        expect(ok).toBe(s === "admitted" || s === "duplicate");
        const calls = (table: string) =>
          write.mock.calls.filter(([parts]) => parts.join(" ").includes(table));
        expect(calls("identity_admission_events")).toHaveLength(
          s === "admitted" ? 3 : 0,
        );
        if (s === "admitted") {
          const locks = calls("identity_admission_locks").map((c) => c[1]);
          expect(locks).toHaveLength(retry ? 4 : 3);
          expect(locks).toEqual([...locks].sort());
          if (retry) {
            fingerprint = calls("identity_admission_receipts")[0][2];
            expect(fingerprint).toHaveLength(64);
          }
        }
        expect(write.mock.calls.flat()).not.toContain(ip);
        expect(write.mock.calls.flat()).not.toContain(identity.localPart);
      }
    });
  }
