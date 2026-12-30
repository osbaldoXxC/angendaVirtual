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
import traces from "../../../docs/operacion/evidencias/I02/T-030d/coordinator.json";
import {
  admitMlJob,
  cancelMlJob,
  getMlJobStatus,
  promoteMlJob,
  finishStoppedMlGrant,
} from "../src/ml-coordinator.js";
for (const kind of ["NLU", "STT"])
  for (const [name, trace] of Object.entries(traces)) {
    it(kind + " " + name, async () => {
      let jobId = "",
        grant:
          | { jobId: string; generation: bigint; executionToken: string }
          | undefined;
      const lock = [{ singleton: true }],
        calendar = [{ id: owner }],
        link = [{ status: "ACTIVE" }],
        scope = [{ owner_id: owner }],
        revision = [{ revision: 4 }];
      const access = [scope, calendar, link];
      for (const [, state] of trace) {
        if (!jobId) {
          const local = state === "globalLimit" || state === "userLimit",
            queue = {
              admit: vi
                .fn()
                .mockResolvedValue(
                  state === "saturated" || state === "unavailable"
                    ? state
                    : "admitted",
                ),
            };
          const sets =
            state === "invalid" || state === "expired"
              ? []
              : state === "hidden"
                ? [[]]
                : state === "inactive"
                  ? [calendar, [{ status: "REVOKED" }]]
                  : state === "unlocked"
                    ? [calendar, link, []]
                    : state === "revoked"
                      ? [calendar, link, lock]
                      : local
                        ? [
                            calendar,
                            lock,
                            [
                              {
                                global_count: state === "globalLimit" ? 20 : 5,
                                user_count: state === "userLimit" ? 5 : 0,
                              },
                            ],
                          ]
                        : [
                            calendar,
                            link,
                            lock,
                            state === "noLink" ? [] : revision,
                          ];
          const { db, write, done } = synthetic(state, ...sets);
          const result = await admitMlJob(
            db,
            token,
            {
              kind,
              ownerId: local ? actor : owner,
              ...(state === "invalid" ? { text: "never store" } : {}),
            },
            clock,
            local ? undefined : queue,
          );
          done();
          if (state !== "waiting") {
            expect(result.status).toBe(
              state === "invalid"
                ? "invalid"
                : state === "expired" || state === "revoked"
                  ? "unauthorized"
                  : ["hidden", "inactive", "noLink"].includes(state)
                    ? "not-found"
                    : local || state === "saturated"
                      ? "saturated"
                      : "unavailable",
            );
            expect(write).not.toHaveBeenCalled();
            if (state === "denied") expect(queue.admit).not.toHaveBeenCalled();
            continue;
          }
          if (result.status !== "admitted") throw Error(result.status);
          jobId = result.jobId;
          expect(result.scope).toEqual({
            actorId: actor,
            sessionId: sid,
            ownerId: owner,
            linkRevision: 4,
          });
          expect(queue.admit).toHaveBeenCalledWith(jobId, actor);
          expect(write.mock.lastCall?.slice(1)).toEqual([
            jobId,
            actor,
            sid,
            owner,
            kind,
            clock().toISOString(),
            new Date(now + 60000).toISOString(),
          ]);
          continue;
        }
        if (
          [
            "cancelled",
            "pending",
            "timeout",
            "expiredWait",
            "forgotten",
          ].includes(state)
        ) {
          const job = {
            status:
              state === "pending" || state === "timeout"
                ? "RUNNING"
                : "WAITING",
            wait_until_ms: BigInt(
              state === "forgotten"
                ? now - 900000
                : state === "expiredWait"
                  ? now
                  : now + 60000,
            ),
            execution_until_ms: BigInt(now),
            terminal_at_ms: null,
          };
          const { db, write, done } = synthetic(state, ...access, lock, [job]);
          if (state === "cancelled" || state === "pending") {
            expect(await cancelMlJob(db, token, jobId, clock)).toEqual({
              status:
                state === "pending" ? "cancellation-pending" : "cancelled",
            });
            expect(write).toHaveBeenCalledTimes(1);
            expect(write.mock.calls[0][0].join(" ")).not.toContain(
              "active_job_id",
            );
            if (state === "cancelled")
              expect(write.mock.calls[0][1]).toBe("CANCELLED");
            else
              expect(write.mock.calls[0][0].join(" ")).toContain(
                "CANCEL_REQUESTED",
              );
          } else {
            expect(await getMlJobStatus(db, token, jobId, clock)).toEqual({
              status:
                state === "timeout"
                  ? "STOP_REQUIRED"
                  : state === "forgotten"
                    ? "not-found"
                    : "EXPIRED",
            });
            expect(write).not.toHaveBeenCalled();
          }
          done();
          continue;
        }
        if (!grant) {
          const control = new AbortController();
          if (state === "aborted") control.abort();
          const current = vi.fn().mockResolvedValue(state !== "stopped");
          const coord = [
            { generation: 6n, active_job_id: state === "busy" ? sid : null },
          ];
          const sets =
            state === "aborted" || state === "stopped"
              ? []
              : state === "outdated"
                ? [...access, revision]
                : state === "lostLock" || state === "busy"
                  ? [...access, revision, state === "lostLock" ? [] : coord]
                  : [...access, revision, coord, [{ kind }]];
          const { db, write, done } = synthetic(state, ...sets);
          const result = await promoteMlJob(
            db,
            {
              jobId,
              grantId: sid,
              deadlineMs: now + 60000,
              accessToken: token,
              linkRevision: state === "outdated" ? 3 : 4,
              signal: control.signal,
              isCoordinatorCurrent: current,
            },
            clock,
          );
          done();
          if (state !== "running") {
            expect(result.status).toBe("unavailable");
            expect(write).not.toHaveBeenCalled();
            continue;
          }
          if (result.status !== "running") throw Error(result.status);
          expect(result.kind).toBe(kind);
          grant = result.dispatch;
          expect(grant).toMatchObject({
            actorId: actor,
            ownerId: owner,
            jobId,
            generation: 7n,
            sessionId: sid,
            linkRevision: 4,
          });
          expect(write).toHaveBeenCalledTimes(2);
          expect(write.mock.calls.flat()).not.toContain(grant.executionToken);
          continue;
        }
        const coordinator = [
          {
            generation: state === "stale" ? 8n : 7n,
            active_job_id: state === "reconciled" ? null : jobId,
          },
        ];
        const job = [
          {
            status:
              state === "confirmed"
                ? "CANCEL_REQUESTED"
                : state === "released"
                  ? "STOP_REQUIRED"
                  : state === "reconciled"
                    ? "SUCCEEDED"
                    : "RUNNING",
            execution_until_ms: BigInt(now + 60000),
          },
        ];
        const { db, write, done } = synthetic(
          state,
          coordinator,
          ...(state === "stale" ? [] : [job]),
        );
        expect(
          await finishStoppedMlGrant(
            db,
            grant,
            state === "failure" ? "failed" : "succeeded",
            clock,
          ),
        ).toEqual({ status: state === "stale" ? "stale" : "finished" });
        done();
        if (state === "stale" || state === "reconciled")
          expect(write).not.toHaveBeenCalled();
        else {
          expect(write.mock.calls[0][1]).toBe(
            state === "confirmed"
              ? "CANCELLED"
              : state === "released"
                ? "EXPIRED"
                : state === "failure"
                  ? "FAILED"
                  : "SUCCEEDED",
          );
          expect(write.mock.calls[1][0].join(" ")).toContain(
            "active_job_id = NULL",
          );
        }
      }
    });
  }
