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
import traces from "../../../docs/operacion/evidencias/I02/T-030d/runtime.json";
import { createMlTextRuntime } from "../src/ml-coordinator.js";
import { VoiceReviewSession } from "../src/voice-review-session.js";
import * as scope from "../src/nlu-text-turn.js";
import * as turn from "../src/nlu-running-job.js";
import * as history from "../src/nlu-history.js";
import * as feedback from "../src/nlu-feedback.js";
import { Readable } from "node:stream";
for (const [name, trace] of Object.entries(traces))
  it("volatile runtime " + name, async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const { db, write, query } = synthetic("allowed");
    let job = "",
      status = "WAITING",
      generation = 0n,
      kind = "NLU",
      active: string | null = null;
    query.mockImplementation(async (parts) => {
      const sql = parts.join("?").trim();
      if (sql.includes("auth_sessions")) return [{ id: sid, user_id: actor }];
      if (sql.includes("FROM calendars")) return [{ id: owner }];
      if (sql.includes("FROM ml_coordinator"))
        return [{ generation, active_job_id: active }];
      if (sql.includes("FROM ml_jobs"))
        return [
          {
            kind,
            owner_id: actor,
            status,
            execution_until_ms: BigInt(now + 60000),
            wait_until_ms: BigInt(now + 60000),
            terminal_at_ms: null,
          },
        ];
      throw Error("unknown read");
    });
    write.mockImplementation(async (parts, ...args) => {
      const sql = parts.join("?").trim();
      if (sql.startsWith("INSERT INTO ml_jobs")) {
        kind = String(args[4]);
        status = "WAITING";
      }
      if (sql.startsWith("UPDATE ml_jobs SET status = 'RUNNING'"))
        status = "RUNNING";
      if (sql.startsWith("UPDATE ml_jobs SET status = ?"))
        status = String(args[0]);
      if (sql.startsWith("UPDATE ml_coordinator SET generation")) {
        generation = args[0] as bigint;
        active = String(args[1]);
      }
      if (sql.includes("SET active_job_id = NULL")) active = null;
      return 1;
    });
    const redis = {
      admit: vi.fn(async (id: string) => {
        job = id;
        if (name === "RedisFailure") throw Error("down");
        return name === "GlobalLimit"
          ? "global-limit"
          : name === "AccountLimit"
            ? "account-limit"
            : name === "Unavailable"
              ? "unavailable"
              : "admitted";
      }),
      cancel: vi.fn().mockResolvedValue("cancelled"),
      claim: vi.fn(async () => ({
        status: "claimed",
        jobId: job,
        deadlineMs: now + 60000,
      })),
      canPublish: vi.fn().mockResolvedValue("current"),
      confirmStopped: vi.fn().mockResolvedValue("released"),
    };
    const auth = vi.spyOn(scope, "authorizedScope").mockResolvedValue(true);
    const run = vi
      .spyOn(turn, "bindRunningText")
      .mockReturnValue(async () => ({ status: "unsupported" }) as never);
    const save = vi
      .spyOn(history, "recordPrivateHistoryTurn")
      .mockResolvedValue({
        status: "recorded",
        conversationId: owner,
      } as never);
    const rate = vi
      .spyOn(feedback, "recordNluFeedback")
      .mockResolvedValue({ status: "recorded" } as never);
    vi.spyOn(VoiceReviewSession.prototype, "configure").mockResolvedValue({
      status: "configured",
      revision: 1,
    } as never);
    vi.spyOn(VoiceReviewSession.prototype, "transcribe").mockResolvedValue({
      status: "review_required",
      revision: 2,
      text: "Prueba",
    } as never);
    vi.spyOn(VoiceReviewSession.prototype, "prepareReviewed").mockResolvedValue(
      { status: "unsupported" } as never,
    );
    const runtime = createMlTextRuntime({
      prisma: db,
      redis: redis as never,
      clock,
      opaqueAccount: () => "account",
      infer: vi.fn(),
      transcribe: vi.fn(),
      feedbackEnabled: true,
    });
    const input = {
        ownerId: actor,
        text: "Prueba",
        controls: [],
        continuationId: null,
      },
      signal = new AbortController().signal;
    let voiceId = "";
    try {
      for (const [, state] of trace) {
        if (state === "listening") {
          const result = await runtime.voice!.configure(token, {}, signal);
          if (result.status !== "configured") throw Error("voice");
          voiceId = result.id;
          expect(voiceId).toBeTruthy();
          continue;
        }
        if (state === "abandoned") {
          await runtime.voice!.revoke(token, voiceId);
          expect(await runtime.voice!.click(token, voiceId, {})).toEqual({
            status: "unavailable",
          });
          continue;
        }
        if (state === "transcribed" || state === "prepared") {
          const result =
            state === "transcribed"
              ? runtime.voice!.transcribe(
                  token,
                  voiceId,
                  1,
                  () => Readable.from([]),
                  signal,
                )
              : runtime.voice!.prepare(
                  token,
                  voiceId,
                  { text: "Prueba", revision: 1, controls: [] },
                  signal,
                );
          await vi.advanceTimersByTimeAsync(10);
          expect(redis.confirmStopped).toHaveBeenCalledTimes(1);
          expect(await result).toMatchObject({
            status: state === "transcribed" ? "review_required" : "unsupported",
          });
          expect(active).toBeNull();
          continue;
        }
        if (state === "closed") await runtime.close();
        if (!job) {
          const admission = await runtime.submit(
            token,
            state === "invalid" ? { ...input, text: "a\nb" } : input,
          );
          expect(admission.status).toBe(
            state === "submitted"
              ? "admitted"
              : state === "invalid"
                ? "invalid"
                : state.endsWith("Limit")
                  ? "saturated"
                  : "unavailable",
          );
          if (state === "submitted") {
            expect(admission).toEqual({ status: "admitted", jobId: job });
            expect(await runtime.poll(token, job)).toEqual({
              status: "WAITING",
            });
            expect(await runtime.click(token, job, {})).toEqual({
              status: "unavailable",
            });
          } else expect(redis.claim).not.toHaveBeenCalled();
          continue;
        }
        if (state === "cancelled" || state === "discarded") {
          if (state === "cancelled")
            expect(await runtime.cancel(token, job)).toEqual({
              status: "cancelled",
            });
          else await runtime.close();
          expect(redis.cancel).toHaveBeenCalledWith(job, "account");
          expect(run).not.toHaveBeenCalled();
          continue;
        }
        if (state === "published") {
          await vi.advanceTimersByTimeAsync(10);
          expect(redis.confirmStopped).toHaveBeenCalledWith(
            job,
            expect.any(String),
          );
          expect(active).toBeNull();
          expect(save).toHaveBeenCalledOnce();
          expect(await runtime.poll(token, job)).toEqual({
            status: "SUCCEEDED",
            result: { status: "unsupported" },
          });
          continue;
        }
        if (state === "revoked") {
          auth.mockResolvedValue(false);
          expect(await runtime.poll(token, job)).toEqual({
            status: "not-found",
          });
        }
        if (state === "expired") {
          await vi.advanceTimersByTimeAsync(900001);
          expect(await runtime.poll(token, job)).toEqual({
            status: "SUCCEEDED",
          });
        }
        if (state === "rated") {
          expect(
            await runtime.feedback!(token, job, { rating: "positive" }),
          ).toEqual({ status: "recorded" });
          expect(rate).toHaveBeenCalledOnce();
        }
      }
    } finally {
      await runtime.close();
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });
