import { randomBytes, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { Prisma } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { createHttpNluTransport } from "../../web/src/NluConversation.js";
import { createApplicationHttpApp } from "../src/application-http.js";
import {
  admitMlJob,
  cancelMlJob,
  createMlTextRuntime,
  finishStoppedMlGrant,
  getMlJobStatus,
  promoteMlJob,
  purgeExpiredMlJobs,
} from "../src/ml-coordinator.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import {
  createLoopbackNluRedisEvaluator,
  createNluAdmissionExperiment,
  type NluAdmissionRedis,
} from "../src/nlu-redis-coordinator.js";
import { outsideAgenda } from "../src/nlu-text-turn.js";
import {
  pythonTextInference,
  type TextInference,
} from "../src/nlu-python-worker.js";
import { nluStoppedBeforeInference } from "../src/nlu-queue-policy.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";
import { startAgendaServer } from "../src/server.js";

const tlsCertificate = process.env.AGENDA_SYNTHETIC_NLU_TLS_CERT;
const tlsKey = process.env.AGENDA_SYNTHETIC_NLU_TLS_KEY;
const redisPort = process.env.AGENDA_SYNTHETIC_NLU_REDIS_PORT;

it.runIf(
  process.env.AGENDA_TEST_PREPARED === "1" &&
    !!tlsCertificate &&
    !!tlsKey &&
    redisPort === "55187",
)(
  "runs the web NLU transport through the ordinary HTTPS listener",
  async () => {
    const tls = {
      cert: await readFile(tlsCertificate!),
      key: await readFile(tlsKey!),
    };
    await withSyntheticCustody(async (db) => {
      const ownerId = randomUUID();
      const clock = () => new Date();
      const origin = "https://agenda.example.invalid";
      const interval = [{ limit: 5, windowMs: 60_000 }];
      const policy = { identity: interval, ip: interval, global: interval };
      try {
        const session = await db.$transaction(async (tx) => {
          await tx.user.create({ data: { id: ownerId } });
          await tx.calendar.create({ data: { id: randomUUID(), ownerId } });
          return issueAuthenticatedSession(tx, ownerId, null, clock());
        });
        if (session.status !== "issued")
          throw new Error("Synthetic session required");
        const infer = vi.fn<TextInference>(async () => ({
          status: "unsupported",
          questions: [],
        }));
        const host = await startAgendaServer({
          application: {
            prisma: db,
            clock,
            channel: { kind: "web", origin },
            login: { hmacKey: randomBytes(32), issuanceIpKey: randomBytes(32) },
            registration: {
              hmacKey: randomBytes(32),
              readVerifiedRange: async () => {
                throw new Error("No password range expected");
              },
            },
            recovery: { hmacKey: randomBytes(32) },
            admission: {
              hmacKey: randomBytes(32),
              policies: {
                "login-start": policy,
                "login-resend": policy,
                "recovery-start": policy,
                "recovery-resend": policy,
                "registration-start": policy,
                "registration-resend": policy,
                "registration-verify": policy,
                "invitation-issue": {
                  owner: interval,
                  recipient: interval,
                  global: interval,
                },
              },
            },
            resend: { apiKey: "re_synthetic", from: "agenda@example.invalid" },
          },
          tls,
          host: "127.0.0.1",
          port: 0,
          nlu: {
            redis: createNluAdmissionExperiment(
              createLoopbackNluRedisEvaluator(Number(redisPort)),
              randomUUID(),
            ),
            opaqueAccount: () => ownerId,
            infer,
          },
        });
        try {
          const address = host.server.address();
          if (!address || typeof address === "string")
            throw new Error("Synthetic HTTPS listener required");
          const fetchHttps = globalThis.fetch;
          const requests: Array<{ path: string; status: number }> = [];
          vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
            const headers = new Headers(options.headers);
            headers.set("Origin", origin);
            headers.set(
              "Cookie",
              `__Host-agenda_access=${session.accessToken}`,
            );
            const response = await fetchHttps(
              `https://127.0.0.1:${address.port}${path}`,
              {
                ...options,
                headers,
              },
            );
            requests.push({ path, status: response.status });
            return response;
          });
          const transport = createHttpNluTransport();
          const result = await transport.prepare(
            { text: "Consulta ficticia en el arranque HTTPS", controls: [] },
            new AbortController().signal,
          );
          expect(requests.slice(0, 2)).toEqual([
            { path: "/api/v1/appointments/mine", status: 200 },
            { path: "/api/v1/ml/", status: 201 },
          ]);
          expect(result).toEqual({
            status: "unsupported",
            questions: [outsideAgenda],
          });
          expect(infer).toHaveBeenCalledTimes(1);
          expect(host.close()).toBe(host.close());
          await host.close();
          expect(host.server.listening).toBe(false);
        } finally {
          vi.unstubAllGlobals();
          await host.close();
        }
      } finally {
        await db.$transaction([
          db.nluHistoryConversation.deleteMany({ where: { actorId: ownerId } }),
          db.mlJob.deleteMany({ where: { ownerId } }),
          db.refreshToken.deleteMany({
            where: { session: { userId: ownerId } },
          }),
          db.authSession.deleteMany({ where: { userId: ownerId } }),
          db.calendar.deleteMany({ where: { ownerId } }),
          db.user.deleteMany({ where: { id: ownerId } }),
        ]);
      }
    });
  },
  20000,
);

const writeQueryFixture = `
import hashlib
import json
from pathlib import Path
import sys

import torch
from agenda_nlu.fit_policy import recurrent_name
from agenda_nlu.tokenizers import FrozenTokenizer, VocabularyConfig
from agenda_nlu.weak_training import WeakModel, write_artifact

root = Path(sys.argv[1]) / "AgendaVirtual" / "ML" / "weak"
name = recurrent_name(hashlib.sha256(b"synthetic coordinator read fixture").hexdigest())
model = WeakModel(2, 0, 2, 1, "bigru")
with torch.no_grad():
    for parameter in model.parameters():
        parameter.zero_()
    model.intent.bias[0] = 1.0
tokenizer = FrozenTokenizer(VocabularyConfig("word", "<pad>", "<unk>", (), 1, 12000), ("<pad>", "<unk>"))
output = root / name
write_artifact(output, model, tokenizer, (), ("QUERY_EVENTS", "OUT_OF_SCOPE"), {"O": 0}, "bigru", 1.0)
(output / "artifacts.json").write_text(json.dumps({
    filename: hashlib.sha256((output / filename).read_bytes()).hexdigest()
    for filename in ("metadata.json", "tensors.npz")
}), encoding="utf-8")
(root / "cycle.json").write_text(json.dumps({"model": name}), encoding="utf-8")
`;

const fault = vi.hoisted(() => ({
  afterPromotion: undefined as (() => void | Promise<void>) | undefined,
  beforeHistory: undefined as (() => Promise<void>) | undefined,
}));

vi.mock(import("../src/nlu-history.js"), async (loadOriginal) => {
  const original = await loadOriginal();
  return {
    ...original,
    async recordPrivateHistoryTurn(
      ...args: Parameters<typeof original.recordPrivateHistoryTurn>
    ) {
      await fault.beforeHistory?.();
      return original.recordPrivateHistoryTurn(...args);
    },
  };
});

vi.mock(import("../src/calendar-repository.js"), async (loadOriginal) => {
  const original = await loadOriginal();
  return {
    ...original,
    runAgendaMutation: (async (...args) => {
      const result = await original.runAgendaMutation(...args);
      if (
        result !== null &&
        typeof result === "object" &&
        "status" in result &&
        result.status === "running"
      )
        await fault.afterPromotion?.();
      return result;
    }) as typeof original.runAgendaMutation,
  };
});

it.skipIf(process.env.AGENDA_TEST_PREPARED !== "1")(
  "writes admission and cancellation under prepared recovery authority",
  async () => {
    await withSyntheticCustody(async (db) => {
      // An isolated coordinator and jobs table avoids changing the singleton
      // used by other suites in the same synthetic cluster.
      const [current] = await db.$queryRaw<Array<{ name: string }>>`
        SELECT current_schema()::text AS name
      `;
      if (!current || !/^a06_[a-f0-9]{32}$/.test(current.name))
        throw new Error("Private custody fixture schema required");
      const schema = Prisma.raw(current.name);
      const ownerId = randomUUID();
      const calendarId = randomUUID();
      const clock = () => new Date();
      try {
        await db.$executeRaw`CREATE TABLE ${schema}.ml_coordinator (LIKE public.ml_coordinator INCLUDING ALL)`;
        await db.$executeRaw`CREATE TABLE ${schema}.ml_jobs (LIKE public.ml_jobs INCLUDING ALL)`;
        await db.$executeRaw`INSERT INTO ${schema}.ml_coordinator (singleton) VALUES (TRUE)`;
        const session = await db.$transaction(async (tx) => {
          await tx.user.create({ data: { id: ownerId } });
          await tx.calendar.create({ data: { id: calendarId, ownerId } });
          return issueAuthenticatedSession(tx, ownerId, null, clock());
        });
        if (session.status !== "issued")
          throw new Error("Synthetic session required");

        // A different client wrapper cannot inherit the custody authorization.
        const unguarded = new Proxy(db, {});
        await expect(
          admitMlJob(
            unguarded,
            session.accessToken,
            { ownerId, kind: "NLU" },
            clock,
          ),
        ).resolves.toEqual({
          status: "unavailable",
        });
        await expect(db.mlJob.count({ where: { ownerId } })).resolves.toBe(0);

        const result = await admitMlJob(
          db,
          session.accessToken,
          { ownerId, kind: "NLU" },
          clock,
        );
        expect(result.status).toBe("admitted");
        if (result.status !== "admitted")
          throw new Error("Expected guarded admission");
        await expect(
          getMlJobStatus(db, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({
          status: "WAITING",
        });
        await expect(
          cancelMlJob(unguarded, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({
          status: "unavailable",
        });
        await expect(
          cancelMlJob(db, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({
          status: "cancelled",
        });
        await expect(
          getMlJobStatus(db, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({
          status: "CANCELLED",
        });
        await expect(
          cancelMlJob(db, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({ status: "cancelled" });
        for (let queued = 0; queued < 5; queued++) {
          await expect(
            admitMlJob(
              db,
              session.accessToken,
              { ownerId, kind: "NLU" },
              clock,
            ),
          ).resolves.toMatchObject({ status: "admitted" });
        }
        await expect(
          admitMlJob(db, session.accessToken, { ownerId, kind: "NLU" }, clock),
        ).resolves.toEqual({ status: "saturated" });

        const pending = await db.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM ${schema}.ml_jobs
          WHERE owner_id = ${ownerId}::uuid AND status = 'WAITING'
          ORDER BY admitted_at, id
        `;
        expect(pending).toHaveLength(5);
        const grant = {
          jobId: pending[0].id,
          grantId: randomUUID(),
          deadlineMs: clock().getTime() + 60_000,
          accessToken: session.accessToken,
          linkRevision: null,
          signal: new AbortController().signal,
          isCoordinatorCurrent: async () => true,
        };
        await expect(promoteMlJob(unguarded, grant, clock)).resolves.toEqual({
          status: "unavailable",
        });
        await expect(
          promoteMlJob(
            db,
            { ...grant, isCoordinatorCurrent: async () => false },
            clock,
          ),
        ).resolves.toEqual({ status: "unavailable" });
        const running = await promoteMlJob(db, grant, clock);
        expect(running.status).toBe("running");
        if (running.status !== "running")
          throw new Error("Grant not projected");
        await expect(
          getMlJobStatus(db, session.accessToken, grant.jobId, clock),
        ).resolves.toEqual({ status: "RUNNING" });
        // Age a synthetic terminal row without expiring the real fixture
        // session. The boundary is inclusive, while the live grant is retained.
        const cutoffClock = clock();
        const justBeforeCutoff = () => new Date(cutoffClock.getTime() - 1);
        await db.$executeRaw`
          UPDATE ${schema}.ml_jobs SET
            admitted_at = ${new Date(cutoffClock.getTime() - 960_000).toISOString()}::timestamptz,
            wait_until = ${new Date(cutoffClock.getTime() - 900_000).toISOString()}::timestamptz,
            terminal_at = ${new Date(cutoffClock.getTime() - 900_000).toISOString()}::timestamptz
          WHERE id = ${result.jobId}::uuid
        `;
        await expect(
          getMlJobStatus(
            db,
            session.accessToken,
            result.jobId,
            justBeforeCutoff,
          ),
        ).resolves.toEqual({ status: "CANCELLED" });
        await expect(purgeExpiredMlJobs(db, justBeforeCutoff)).resolves.toEqual(
          {
            status: "purged",
            jobs: 0,
          },
        );
        await expect(
          getMlJobStatus(
            db,
            session.accessToken,
            result.jobId,
            () => cutoffClock,
          ),
        ).resolves.toEqual({ status: "not-found" });
        await expect(
          purgeExpiredMlJobs(unguarded, () => cutoffClock),
        ).resolves.toEqual({ status: "unavailable" });
        const terminalRows = () => db.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM ${schema}.ml_jobs WHERE id = ${result.jobId}::uuid
        `;
        await expect(terminalRows()).resolves.toHaveLength(1);
        await expect(
          purgeExpiredMlJobs(db, () => cutoffClock),
        ).resolves.toEqual({ status: "purged", jobs: 1 });
        await expect(terminalRows()).resolves.toHaveLength(0);
        await db.$executeRaw`
          UPDATE ${schema}.ml_jobs SET
            admitted_at = ${new Date(cutoffClock.getTime() - 960_000).toISOString()}::timestamptz,
            wait_until = ${new Date(cutoffClock.getTime() - 900_000).toISOString()}::timestamptz
          WHERE id = ${pending[4].id}::uuid AND status = 'WAITING'
        `;
        await expect(
          getMlJobStatus(
            db,
            session.accessToken,
            pending[4].id,
            justBeforeCutoff,
          ),
        ).resolves.toEqual({ status: "EXPIRED" });
        await expect(
          getMlJobStatus(
            db,
            session.accessToken,
            pending[4].id,
            () => cutoffClock,
          ),
        ).resolves.toEqual({ status: "not-found" });
        await expect(
          purgeExpiredMlJobs(db, () => cutoffClock),
        ).resolves.toEqual({ status: "purged", jobs: 1 });
        await expect(
          getMlJobStatus(db, session.accessToken, pending[4].id, clock),
        ).resolves.toEqual({ status: "not-found" });
        await expect(
          getMlJobStatus(db, session.accessToken, pending[1].id, clock),
        ).resolves.toEqual({ status: "WAITING" });
        await expect(
          getMlJobStatus(db, session.accessToken, grant.jobId, clock),
        ).resolves.toEqual({ status: "RUNNING" });

        await expect(
          promoteMlJob(
            db,
            { ...grant, jobId: pending[1].id, grantId: randomUUID() },
            clock,
          ),
        ).resolves.toEqual({ status: "unavailable" });
        await expect(
          cancelMlJob(db, session.accessToken, grant.jobId, clock),
        ).resolves.toEqual({ status: "cancellation-pending" });
        await expect(
          finishStoppedMlGrant(
            db,
            { ...running.dispatch, executionToken: generateOpaqueToken() },
            "succeeded",
            clock,
          ),
        ).resolves.toEqual({ status: "stale" });
        await expect(
          finishStoppedMlGrant(unguarded, running.dispatch, "succeeded", clock),
        ).resolves.toEqual({ status: "unavailable" });
        await expect(
          getMlJobStatus(db, session.accessToken, grant.jobId, clock),
        ).resolves.toEqual({ status: "CANCEL_REQUESTED" });
        for (let attempt = 0; attempt < 2; attempt++) {
          await expect(
            finishStoppedMlGrant(db, running.dispatch, "succeeded", clock),
          ).resolves.toEqual({ status: "finished" });
        }
        await expect(
          getMlJobStatus(db, session.accessToken, grant.jobId, clock),
        ).resolves.toEqual({ status: "CANCELLED" });

        const container = process.env.AGENDA_SYNTHETIC_NLU_REDIS_CONTAINER;
        const port = process.env.AGENDA_SYNTHETIC_NLU_REDIS_PORT;
        if (port || container) {
          if (port && port !== "55187")
            throw new Error("Expected the isolated Redis loopback fixture");
          if (
            !container ||
            !/^agenda-t026-runtime-[0-9a-f]{10}$/.test(container)
          )
            throw new Error("Expected an isolated runtime fixture container");
          const setupRedis: NluAdmissionRedis = {
            async eval(script, keys, args) {
              const response = await promisify(execFile)(
                "docker",
                [
                  "exec",
                  container,
                  "redis-cli",
                  "--json",
                  "EVAL",
                  script,
                  String(keys.length),
                  ...keys,
                  ...args,
                ],
                { timeout: 3000, maxBuffer: 2048 },
              );
              return JSON.parse(response.stdout);
            },
          };
          // Seed the disposable Redis via its fixture console. The runtime
          // path can then exercise the real loopback evaluator, which accepts
          // only the two runtime scripts and rejects the seed operations.
          const redis: NluAdmissionRedis = port
            ? createLoopbackNluRedisEvaluator(Number(port))
            : setupRedis;
          const namespace = randomUUID();
          const queue = createNluAdmissionExperiment(redis, namespace);
          const account = randomUUID();
          const registry = [`nlu-lab:{${namespace}}:seen`];
          const fillRegistry = `
            local clock = redis.call('TIME')
            local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
            for i = 1, 1000 do
              redis.call('ZADD', KEYS[1], now + tonumber(ARGV[1]), 'synthetic-' .. i)
            end
            return redis.call('ZCARD', KEYS[1])
          `;
          await expect(
            setupRedis.eval(fillRegistry, registry, ["60000"]),
          ).resolves.toBe(1000);
          await expect(queue.admit(randomUUID(), account)).resolves.toBe(
            "history-limit",
          );
          await expect(
            setupRedis.eval(fillRegistry, registry, ["-1"]),
          ).resolves.toBe(1000);
          const newJob = randomUUID();
          await expect(queue.admit(newJob, account)).resolves.toBe("admitted");
          await expect(
            setupRedis.eval(
              "return redis.call('ZCARD', KEYS[1])",
              registry,
              [],
            ),
          ).resolves.toBe(1);
          const syntheticGrant = randomUUID();
          await expect(queue.claim(syntheticGrant)).resolves.toMatchObject({
            status: "claimed",
            jobId: newJob,
          });
          await setupRedis.eval(
            "return redis.call('ZADD', KEYS[1], 0, ARGV[1])",
            registry,
            [newJob],
          );
          await expect(queue.admit(newJob, account)).resolves.toBe("duplicate");
          await expect(
            queue.confirmStopped(newJob, syntheticGrant),
          ).resolves.toBe("released");

          const freshInstruction =
            "Consulta válida después de perder la respuesta";
          const lostReplyWorker = vi.fn<TextInference>(async () => ({
            status: "unsupported",
            questions: [],
          }));
          let lostJob: string | undefined;
          let cancellationAttempts = 0;
          const cancellationReplies: string[] = [];
          const lostReplyHost = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async admit(id, accountId) {
                const status = await queue.admit(id, accountId);
                if (!lostJob) {
                  expect(status).toBe("admitted");
                  lostJob = id;
                  throw new Error("Synthetic Redis response loss");
                }
                return status;
              },
              async cancel(id, accountId) {
                if (id !== lostJob) return queue.cancel(id, accountId);
                cancellationAttempts++;
                if (cancellationAttempts === 1)
                  throw new Error(
                    "Synthetic Redis failure before cancellation",
                  );
                const status = await queue.cancel(id, accountId);
                cancellationReplies.push(status);
                if (cancellationAttempts === 2)
                  throw new Error("Synthetic Redis cancellation response loss");
                return status;
              },
            },
            opaqueAccount: (id) => id,
            infer: lostReplyWorker,
            clock,
          });
          try {
            await expect(
              lostReplyHost.submit(session.accessToken, {
                ownerId,
                text: "Consulta cuya respuesta Redis se pierde",
                controls: [],
              }),
            ).resolves.toEqual({ status: "unavailable" });
            expect(lostJob).toBeDefined();
            await expect(queue.claim(randomUUID())).resolves.toEqual({
              status: "empty",
            });
            expect(cancellationAttempts).toBe(3);
            expect(cancellationReplies).toEqual(["cancelled", "not-found"]);
            await expect(
              db.mlJob.count({ where: { id: lostJob } }),
            ).resolves.toBe(0);
            const next = await lostReplyHost.submit(session.accessToken, {
              ownerId,
              text: freshInstruction,
              controls: [],
            });
            if (next.status !== "admitted")
              throw new Error("Expected a fresh turn after failed admission");
            await vi.waitFor(
              async () => {
                await expect(
                  lostReplyHost.poll(session.accessToken, next.jobId),
                ).resolves.toMatchObject({ status: "SUCCEEDED" });
              },
              { timeout: 6000, interval: 100 },
            );
            expect(lostReplyWorker).toHaveBeenCalledExactlyOnceWith(
              freshInstruction,
              expect.anything(),
            );
          } finally {
            await lostReplyHost.close();
          }

          const interruptedInference = vi.fn<TextInference>(async () => ({
            status: "unsupported",
            questions: [],
          }));
          const interruptedHost = createMlTextRuntime({
            prisma: db,
            redis: queue,
            opaqueAccount: (id) => id,
            infer: interruptedInference,
            clock,
          });
          let droppedCommitReplies = 0;
          try {
            fault.afterPromotion = () => {
              fault.afterPromotion = undefined;
              droppedCommitReplies++;
              throw new Error(
                "Synthetic lost response after durable promotion",
              );
            };
            const interrupted = await interruptedHost.submit(
              session.accessToken,
              {
                ownerId,
                text: "Turno sin respuesta de confirmación",
                controls: [],
              },
            );
            if (interrupted.status !== "admitted")
              throw new Error("Expected a synthetic admission");
            await vi.waitFor(
              async () => {
                await expect(
                  interruptedHost.poll(session.accessToken, interrupted.jobId),
                ).resolves.toEqual({ status: "FAILED" });
              },
              { timeout: 5000 },
            );
            expect(droppedCommitReplies).toBe(1);
            expect(interruptedInference).not.toHaveBeenCalled();
            const followupText = "Turno después de reconciliar PostgreSQL";
            const next = await interruptedHost.submit(session.accessToken, {
              ownerId,
              text: followupText,
              controls: [],
            });
            if (next.status !== "admitted")
              throw new Error("Expected admission after reconciliation");
            await vi.waitFor(
              async () => {
                await expect(
                  interruptedHost.poll(session.accessToken, next.jobId),
                ).resolves.toMatchObject({ status: "SUCCEEDED" });
              },
              { timeout: 5000 },
            );
            expect(interruptedInference).toHaveBeenCalledExactlyOnceWith(
              followupText,
              expect.anything(),
            );
          } finally {
            fault.afterPromotion = undefined;
            await interruptedHost.close();
          }

          const promotionWorker = vi.fn<TextInference>(async () => ({
            status: "unsupported",
            questions: [],
          }));
          const recoveringPromotion = createMlTextRuntime({
            prisma: db,
            redis: queue,
            opaqueAccount: (id) => id,
            infer: promotionWorker,
            clock,
          });
          const promotionLockHeld = Promise.withResolvers<void>();
          const restoreWriteAuthority = Promise.withResolvers<void>();
          let promotionLock: Promise<void> | undefined;
          try {
            fault.afterPromotion = async () => {
              fault.afterPromotion = undefined;
              promotionLock = db.$transaction(async (tx) => {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(320009)`;
                promotionLockHeld.resolve();
                await restoreWriteAuthority.promise;
              });
              await Promise.race([promotionLockHeld.promise, promotionLock]);
              throw new Error("Synthetic lost promotion response");
            };
            const original = await recoveringPromotion.submit(
              session.accessToken,
              {
                ownerId,
                text: "Consulta con promoción incierta",
                controls: [],
              },
            );
            if (original.status !== "admitted")
              throw new Error("Expected admission before the synthetic outage");
            await promotionLockHeld.promise;
            // Keep the write authority occupied beyond the immediate retries.
            await new Promise((resolve) => setTimeout(resolve, 1350));
            expect(promotionWorker).not.toHaveBeenCalled();
            await expect(queue.claim(randomUUID())).resolves.toEqual({
              status: "busy",
            });
            await expect(
              recoveringPromotion.poll(session.accessToken, original.jobId),
            ).resolves.toEqual({ status: "RUNNING" });
            restoreWriteAuthority.resolve();
            await promotionLock;
            await vi.waitFor(
              async () => {
                await expect(
                  recoveringPromotion.poll(session.accessToken, original.jobId),
                ).resolves.toEqual({ status: "FAILED" });
                await expect(queue.claim(randomUUID())).resolves.toEqual({
                  status: "empty",
                });
              },
              { timeout: 6000, interval: 150 },
            );
            const nextText = "Consulta posterior a la promoción incierta";
            const next = await recoveringPromotion.submit(session.accessToken, {
              ownerId,
              text: nextText,
              controls: [],
            });
            if (next.status !== "admitted")
              throw new Error("Expected a new admission after recovery");
            await vi.waitFor(
              async () => {
                await expect(
                  recoveringPromotion.poll(session.accessToken, next.jobId),
                ).resolves.toMatchObject({ status: "SUCCEEDED" });
              },
              { timeout: 6000, interval: 150 },
            );
            expect(promotionWorker).toHaveBeenCalledExactlyOnceWith(
              nextText,
              expect.anything(),
            );
          } finally {
            fault.afterPromotion = undefined;
            restoreWriteAuthority.resolve();
            await promotionLock;
            await recoveringPromotion.close();
          }

          const infer = vi
            .fn<TextInference>(async () => ({
              status: "unsupported",
              questions: [],
            }))
            .mockResolvedValueOnce(nluStoppedBeforeInference);
          let lostClaim:
            { id: string; jobId: string; deadlineMs: number } | undefined;
          const claimAttempts: string[] = [];
          let firstClaimSentAt: number | undefined;
          let recoveredClaims = 0;
          const runtime = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async claim(...args) {
                firstClaimSentAt ??= clock().getTime();
                claimAttempts.push(args[0]);
                const result = await queue.claim(...args);
                if (!lostClaim && result.status === "claimed") {
                  lostClaim = {
                    id: args[0],
                    jobId: result.jobId,
                    deadlineMs: result.deadlineMs,
                  };
                  await expect(
                    queue.claim(args[0], [randomUUID()]),
                  ).resolves.toEqual({ status: "busy" });
                  await expect(
                    queue.claim(randomUUID(), [result.jobId]),
                  ).resolves.toEqual({
                    status: "busy",
                  });
                  throw new Error("Synthetic lost claim response");
                }
                if (claimAttempts.length <= 4)
                  throw new Error("Synthetic lost claim retry response");
                if (lostClaim?.id === args[0]) {
                  expect(result).toEqual({
                    status: "claimed",
                    jobId: lostClaim.jobId,
                    deadlineMs: lostClaim.deadlineMs,
                  });
                  recoveredClaims++;
                }
                return result.status === "claimed"
                  ? { ...result, deadlineMs: result.deadlineMs + 2000 }
                  : result;
              },
              async retryAfterStop(...args) {
                const result = await queue.retryAfterStop(...args);
                return result.status === "retried"
                  ? { ...result, deadlineMs: result.deadlineMs + 2000 }
                  : result;
              },
            },
            opaqueAccount: (syntheticId) => syntheticId,
            infer,
            clock,
            feedbackEnabled: true,
          });
          const submitted = await runtime.submit(session.accessToken, {
            ownerId,
            text: "Envía un correo ficticio",
            controls: [],
          });
          expect(submitted.status).toBe("admitted");
          if (submitted.status !== "admitted")
            throw new Error("Expected Redis admission");
          await vi.waitFor(() => expect(infer).toHaveBeenCalledTimes(2), {
            timeout: 4000,
          });
          await vi.waitFor(
            async () => {
              await expect(
                runtime.poll(session.accessToken, submitted.jobId),
              ).resolves.toEqual({
                status: "SUCCEEDED",
                result: { status: "unsupported", questions: [outsideAgenda] },
              });
            },
            { timeout: 8_000, interval: 200 },
          );
          expect(infer).toHaveBeenCalledTimes(2);
          expect(recoveredClaims).toBe(1);
          expect(claimAttempts.slice(0, 5)).toEqual(
            Array.from({ length: 5 }, () => lostClaim?.id),
          );
          if (firstClaimSentAt === undefined)
            throw new Error("Expected the original claim time");
          const latestDeadline = firstClaimSentAt + 60_000;
          for (const [, execution] of infer.mock.calls)
            expect(execution.deadline).toBeLessThanOrEqual(latestDeadline);
          const [
            [originalText, originalExecution],
            [retryText, retryExecution],
          ] = infer.mock.calls;
          expect(retryText).toBe(originalText);
          expect(retryExecution.deadline).toBe(originalExecution.deadline);
          await expect(originalExecution.isCurrent()).resolves.toBe(false);
          await expect(
            runtime.poll(generateOpaqueToken(), submitted.jobId),
          ).resolves.toEqual({ status: "unauthorized" });

          const origin = "https://agenda.example.invalid";
          type Identity = Parameters<
            typeof createApplicationHttpApp
          >[0]["identity"];
          const identity = { channel: { kind: "web", origin } } as Identity;
          const appointments = { prisma: db, clock };
          const app = createApplicationHttpApp({
            identity,
            appointments,
            mlTextRuntime: runtime,
          });
          const server = app.listen(0, "127.0.0.1");
          const writingHistory = Promise.withResolvers<void>();
          const releaseHistory = Promise.withResolvers<void>();
          try {
            await once(server, "listening");
            const address = server.address();
            if (!address || typeof address === "string")
              throw new Error("Synthetic listener unavailable");
            const endpoint = `http://127.0.0.1:${address.port}/api/v1/ml/`;
            const headers = {
              Origin: origin,
              Cookie: `__Host-agenda_access=${session.accessToken}`,
              "Content-Type": "application/json",
            };
            const body = JSON.stringify({
              ownerId,
              text: "Otra instrucción ficticia",
              controls: [],
              continuationId: null,
            });
            const denied = await fetch(endpoint, {
              method: "POST",
              headers,
              body,
            });
            expect(denied.status).toBe(403);
            fault.beforeHistory = () => {
              fault.beforeHistory = undefined;
              writingHistory.resolve();
              return releaseHistory.promise;
            };
            const accepted = await fetch(endpoint, {
              method: "POST",
              headers: { ...headers, "X-Agenda-CSRF": "1" },
              body,
            });
            expect(accepted.status).toBe(201);
            const receipt = await accepted.json();
            expect(receipt).toEqual({ id: expect.any(String) });
            await writingHistory.promise;
            const pendingResult = await fetch(endpoint + receipt.id, {
              headers,
            });
            expect(pendingResult.status).toBe(200);
            expect(await pendingResult.json()).toEqual({ status: "RUNNING" });
            const earlyRating = await fetch(
              endpoint + receipt.id + "/feedback",
              {
                method: "POST",
                headers: { ...headers, "X-Agenda-CSRF": "1" },
                body: JSON.stringify({ rating: "positive" }),
              },
            );
            expect(earlyRating.status).toBe(404);
            releaseHistory.resolve();
            await vi.waitFor(
              async () => {
                const result = await fetch(endpoint + receipt.id, { headers });
                expect(result.status).toBe(200);
                expect(result.headers.get("cache-control")).toContain(
                  "no-store",
                );
                expect(await result.json()).toEqual({
                  status: "SUCCEEDED",
                  result: { status: "unsupported", questions: [outsideAgenda] },
                });
              },
              { timeout: 8000, interval: 200 },
            );
            expect(infer).toHaveBeenCalledTimes(3);
            const feedbackPath = endpoint + receipt.id + "/feedback";
            const rate = (value: object, cookie = headers.Cookie, csrf = "1") =>
              fetch(feedbackPath, {
                method: "POST",
                headers: { ...headers, Cookie: cookie, "X-Agenda-CSRF": csrf },
                body: JSON.stringify(value),
              });
            expect(
              await db.nluFeedback.count({ where: { jobId: receipt.id } }),
            ).toBe(0);
            await expect(
              rate({ rating: "positive" }, headers.Cookie, "0"),
            ).resolves.toMatchObject({ status: 403 });
            await expect(
              rate({ rating: "positive", transcript: "texto ficticio" }),
            ).resolves.toMatchObject({ status: 400 });
            await expect(
              rate({ rating: "negative", reason: "motivo libre" }),
            ).resolves.toMatchObject({ status: 400 });
            const otherSession = await db.$transaction((tx) =>
              issueAuthenticatedSession(tx, ownerId, null, clock()),
            );
            if (otherSession.status !== "issued")
              throw new Error("Expected an independent synthetic session");
            await expect(
              rate(
                { rating: "positive" },
                `__Host-agenda_access=${otherSession.accessToken}`,
              ),
            ).resolves.toMatchObject({ status: 404 });
            const feedback = { rating: "negative", reason: "clarity" };
            await expect(rate(feedback)).resolves.toMatchObject({
              status: 204,
            });
            const storedFeedback = await db.nluFeedback.findUniqueOrThrow({
              where: { jobId: receipt.id },
            });
            await expect(
              fetch(feedbackPath, { headers }),
            ).resolves.toMatchObject({
              status: 404,
            });
            expect(storedFeedback).toEqual({
              ...feedback,
              jobId: receipt.id,
              actorId: ownerId,
              createdAt: expect.any(Date),
              expiresAt: new Date(
                storedFeedback.createdAt.getTime() + 30 * 24 * 60 * 60_000,
              ),
            });
            await expect(rate(feedback)).resolves.toMatchObject({
              status: 204,
            });
            await expect(rate({ rating: "positive" })).resolves.toMatchObject({
              status: 409,
            });
            await expect(
              db.nluFeedback.findUnique({ where: { jobId: receipt.id } }),
            ).resolves.toEqual(storedFeedback);
            await vi.waitFor(
              async () => {
                const index = await fetch(endpoint + "history/" + ownerId, {
                  headers,
                });
                expect(index.status).toBe(200);
                const { conversations } = await index.json();
                expect(conversations).toHaveLength(1);
                const history = await fetch(
                  endpoint + "history/" + ownerId + "/" + conversations[0].id,
                  { headers },
                );
                expect(history.status).toBe(200);
                expect(await history.json()).toMatchObject({
                  title: "Conversación de agenda",
                  messages: expect.arrayContaining([
                    {
                      id: expect.any(String),
                      role: "user",
                      content: "Otra instrucción ficticia",
                      createdAt: expect.any(String),
                    },
                    {
                      id: expect.any(String),
                      role: "assistant",
                      content:
                        "La instrucción quedó fuera del alcance de agenda.",
                      createdAt: expect.any(String),
                    },
                  ]),
                });
              },
              { timeout: 4000, interval: 200 },
            );

            // The browser transport resolves its own authorized agenda scope
            // and forwards the cookie and CSRF request to the real app.
            const agendaPath = "/api/v1/appointments/mine";
            const nluPath = "/api/v1/ml/";
            const base = new URL(endpoint).origin;
            const requests: Array<{ path: string; method: string }> = [];
            const responses: Array<{
              operation: string;
              status: number;
              jobState?: string;
            }> = [];
            const nativeFetch = globalThis.fetch;
            let interrupted = false;
            vi.stubGlobal(
              "fetch",
              async (path: string, options: RequestInit) => {
                const method = options.method ?? "GET";
                requests.push({ path, method });
                if (path !== agendaPath && !path.startsWith(nluPath))
                  throw new Error("Unexpected NLU browser fixture request");
                if (
                  path.startsWith(nluPath) &&
                  method === "GET" &&
                  !interrupted
                ) {
                  interrupted = true;
                  responses.push({ operation: "poll (injected)", status: 503 });
                  return new Response(null, { status: 503 });
                }
                if (method === "POST" && path === nluPath)
                  expect(JSON.parse(String(options.body))).toEqual({
                    ownerId,
                    text: "Consulta sintética desde el transporte web",
                    controls: [],
                    continuationId: null,
                  });
                const browserHeaders = new Headers(options.headers);
                browserHeaders.set("Origin", origin);
                browserHeaders.set("Cookie", headers.Cookie);
                const response = await nativeFetch(base + path, {
                  ...options,
                  headers: browserHeaders,
                });
                const operation =
                  path === agendaPath
                    ? "scope"
                    : method === "GET"
                      ? "poll"
                      : path === nluPath
                        ? "admission"
                        : "cancel";
                const sample: (typeof responses)[number] = {
                  operation,
                  status: response.status,
                };
                if (operation === "poll" && response.ok) {
                  const { status } = await response.clone().json();
                  if (typeof status === "string") sample.jobState = status;
                }
                responses.push(sample);
                return response;
              },
            );
            try {
              const transport = createHttpNluTransport({
                feedbackEnabled: true,
              });
              const result = await transport.prepare(
                {
                  text: "Consulta sintética desde el transporte web",
                  controls: [],
                },
                AbortSignal.timeout(10000),
              );
              expect(result, JSON.stringify(responses)).toEqual({
                status: "unsupported",
                questions: [outsideAgenda],
              });
              expect(requests.slice(0, 2)).toEqual([
                { path: agendaPath, method: "GET" },
                { path: nluPath, method: "POST" },
              ]);
              const reads = requests.slice(2);
              expect(reads.length).toBeGreaterThanOrEqual(2);
              expect(reads[0].path).toMatch(/^\/api\/v1\/ml\/[\da-f-]{36}$/);
              expect(reads).toEqual(
                reads.map(() => ({ path: reads[0].path, method: "GET" })),
              );
              expect(infer.mock.calls.at(-1)?.[0]).toBe(
                "Consulta sintética desde el transporte web",
              );
              await expect(
                transport.feedback?.({ rating: "positive" }),
              ).resolves.toBe("recorded");
              expect(requests.at(-1)).toEqual({
                path: reads[0].path + "/feedback",
                method: "POST",
              });
              await expect(
                db.nluFeedback.findUnique({
                  where: { jobId: reads[0].path.slice(nluPath.length) },
                  select: { rating: true, reason: true },
                }),
              ).resolves.toEqual({ rating: "positive", reason: null });
              await vi.waitFor(
                async () => {
                  await expect(
                    db.nluHistoryMessage.count({
                      where: {
                        content: "Consulta sintética desde el transporte web",
                      },
                    }),
                  ).resolves.toBe(1);
                },
                { timeout: 4000, interval: 100 },
              );
            } finally {
              vi.unstubAllGlobals();
            }
          } finally {
            fault.beforeHistory = undefined;
            releaseHistory.resolve();
            server.closeAllConnections();
            await new Promise<void>((resolve, reject) =>
              server.close((error) => (error ? reject(error) : resolve())),
            );
          }

          const revokedSession = await db.$transaction((tx) =>
            issueAuthenticatedSession(tx, ownerId, null, clock()),
          );
          if (revokedSession.status !== "issued")
            throw new Error("Expected a second synthetic session");
          let revokeOnClaim = true;
          let cancelProjectedJob: string | undefined;
          let projectedCancellation: string | undefined;
          const guardedWorker = vi.fn<TextInference>(async () => ({
            status: "unsupported",
            questions: [],
          }));
          const fenced = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async claim(...args) {
                const grant = await queue.claim(...args);
                if (grant.status === "claimed" && revokeOnClaim) {
                  revokeOnClaim = false;
                  await db.authSession.update({
                    where: { id: revokedSession.sessionId },
                    data: { revokedAt: clock() },
                  });
                }
                return grant;
              },
              async canPublish(jobId, grantId) {
                if (cancelProjectedJob === jobId) {
                  const [job] = await db.$queryRaw<Array<{ status: string }>>`
                    SELECT status FROM ml_jobs WHERE id = ${jobId}::uuid
                  `;
                  if (job?.status === "RUNNING") {
                    cancelProjectedJob = undefined;
                    projectedCancellation = await queue.cancel(jobId, ownerId);
                  }
                }
                return queue.canPublish(jobId, grantId);
              },
            },
            opaqueAccount: (syntheticId) => syntheticId,
            infer: guardedWorker,
            clock,
          });
          const rejected = await fenced.submit(revokedSession.accessToken, {
            ownerId,
            text: "Instrucción de la sesión revocada",
            controls: [],
          });
          expect(rejected.status).toBe("admitted");
          const next = await fenced.submit(session.accessToken, {
            ownerId,
            text: "Siguiente instrucción autorizada",
            controls: [],
          });
          if (next.status !== "admitted")
            throw new Error("Expected a second queued turn");
          await vi.waitFor(
            async () => {
              await expect(
                fenced.poll(session.accessToken, next.jobId),
              ).resolves.toMatchObject({ status: "SUCCEEDED" });
            },
            { timeout: 6000, interval: 200 },
          );
          expect(guardedWorker).toHaveBeenCalledExactlyOnceWith(
            "Siguiente instrucción autorizada",
            expect.anything(),
          );

          const projected = await fenced.submit(session.accessToken, {
            ownerId,
            text: "Turno cancelado antes del despacho",
            controls: [],
          });
          if (projected.status !== "admitted")
            throw new Error("Expected a turn to cancel after SQL promotion");
          cancelProjectedJob = projected.jobId;
          const afterCancellation = await fenced.submit(session.accessToken, {
            ownerId,
            text: "Instrucción después de cancelar",
            controls: [],
          });
          if (afterCancellation.status !== "admitted")
            throw new Error(
              "Expected a queued successor to the cancelled turn",
            );
          await vi.waitFor(
            async () => {
              await expect(
                fenced.poll(session.accessToken, projected.jobId),
              ).resolves.toMatchObject({ status: "FAILED" });
              await expect(
                fenced.poll(session.accessToken, afterCancellation.jobId),
              ).resolves.toMatchObject({ status: "SUCCEEDED" });
            },
            { timeout: 6000, interval: 200 },
          );
          expect(guardedWorker.mock.calls.map(([text]) => text)).toEqual([
            "Siguiente instrucción autorizada",
            "Instrucción después de cancelar",
          ]);
          expect(projectedCancellation).toBe("cancellation-pending");

          const repeatedFailure = "Instrucción con dos fallos transitorios";
          const waitingForClose = "Instrucción cancelada durante la inferencia";
          const started = Promise.withResolvers<void>();
          const closed = Promise.withResolvers<void>();
          guardedWorker.mockImplementation(async (text) => {
            if (text === waitingForClose) {
              started.resolve();
              await closed.promise;
            }
            return nluStoppedBeforeInference;
          });
          const failedRetry = await fenced.submit(session.accessToken, {
            ownerId,
            text: repeatedFailure,
            controls: [],
          });
          if (failedRetry.status !== "admitted")
            throw new Error("Expected a retry candidate");
          await vi.waitFor(
            async () => {
              await expect(
                fenced.poll(session.accessToken, failedRetry.jobId),
              ).resolves.toMatchObject({ status: "FAILED" });
            },
            { timeout: 6000, interval: 200 },
          );
          const cancelled = await fenced.submit(session.accessToken, {
            ownerId,
            text: waitingForClose,
            controls: [],
          });
          if (cancelled.status !== "admitted")
            throw new Error("Expected a cancellation candidate");
          try {
            await started.promise;
            await expect(
              fenced.cancel(session.accessToken, cancelled.jobId),
            ).resolves.toEqual({ status: "cancellation-pending" });
          } finally {
            closed.resolve();
          }
          await vi.waitFor(
            async () => {
              await expect(
                fenced.poll(session.accessToken, cancelled.jobId),
              ).resolves.toMatchObject({ status: "CANCELLED" });
            },
            { timeout: 6000, interval: 200 },
          );
          expect(
            guardedWorker.mock.calls.slice(2).map(([text]) => text),
          ).toEqual([repeatedFailure, repeatedFailure, waitingForClose]);

          const firstReady = Promise.withResolvers<void>();
          const releaseFirst = Promise.withResolvers<void>();
          const otherClaim = Promise.withResolvers<string>();
          const firstDevice = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async claim(...args) {
                firstReady.resolve();
                await releaseFirst.promise;
                return queue.claim(...args);
              },
            },
            opaqueAccount: (id) => id,
            infer,
            clock,
          });
          const otherDevice = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async claim(...args) {
                const grant = await queue.claim(...args);
                otherClaim.resolve(grant.status);
                return grant;
              },
            },
            opaqueAccount: (id) => id,
            infer,
            clock,
          });
          const firstDeviceTurn = await firstDevice.submit(
            session.accessToken,
            {
              ownerId,
              controls: [],
              text: "Primer turno en otro proceso",
            },
          );
          if (firstDeviceTurn.status !== "admitted")
            throw new Error("Expected the first process to admit a job");
          const secondDeviceTurn = await otherDevice.submit(
            session.accessToken,
            {
              ownerId,
              controls: [],
              text: "Segundo turno desde esta instancia",
            },
          );
          if (secondDeviceTurn.status !== "admitted")
            throw new Error("Expected the second process to admit a job");
          try {
            await firstReady.promise;
            await expect(otherClaim.promise).resolves.toBe("deferred");
          } finally {
            releaseFirst.resolve();
          }
          await vi.waitFor(
            async () => {
              await expect(
                firstDevice.poll(session.accessToken, firstDeviceTurn.jobId),
              ).resolves.toMatchObject({ status: "SUCCEEDED" });
              await expect(
                otherDevice.poll(session.accessToken, secondDeviceTurn.jobId),
              ).resolves.toMatchObject({ status: "SUCCEEDED" });
            },
            { timeout: 8000, interval: 200 },
          );
          expect(infer.mock.calls.slice(-2).map(([text]) => text)).toEqual([
            "Primer turno en otro proceso",
            "Segundo turno desde esta instancia",
          ]);

          const lateText = "Turno ficticio completado fuera de plazo";
          let expireAt: number | undefined;
          const expiringHost = createMlTextRuntime({
            prisma: db,
            redis: queue,
            opaqueAccount: (id) => id,
            infer: async (text, execution) => {
              if (text === lateText) expireAt = execution.deadline;
              return { status: "unsupported", questions: [] };
            },
            // Let the worker finish but advance the durable finalization
            // clock to the inclusive cutoff without sleeping for a minute.
            clock: () => new Date(expireAt ?? Date.now()),
          });
          try {
            const late = await expiringHost.submit(session.accessToken, {
              ownerId,
              text: lateText,
              controls: [],
              continuationId: null,
            });
            if (late.status !== "admitted")
              throw new Error("Expected a turn near expiry");
            await vi.waitFor(
              async () => {
                const [job] = await db.$queryRaw<Array<{ status: string }>>`
                  SELECT status FROM ml_jobs WHERE id = ${late.jobId}::uuid
                `;
                expect(job?.status).toBe("EXPIRED");
              },
              { timeout: 6000, interval: 100 },
            );
            expireAt = undefined;
            const next = await expiringHost.submit(session.accessToken, {
              ownerId,
              text: "Turno de comprobación posterior al vencimiento",
              controls: [],
            });
            if (next.status !== "admitted")
              throw new Error("Expected a turn after expiry");
            await vi.waitFor(
              async () => {
                await expect(
                  expiringHost.poll(session.accessToken, next.jobId),
                ).resolves.toMatchObject({ status: "SUCCEEDED" });
              },
              { timeout: 6000, interval: 100 },
            );
            await expect(
              expiringHost.poll(session.accessToken, late.jobId),
            ).resolves.toEqual({ status: "EXPIRED" });
            await expect(
              db.nluHistoryMessage.count({ where: { content: lateText } }),
            ).resolves.toBe(0);
          } finally {
            await expiringHost.close();
          }

          const shutdownStarted = Promise.withResolvers<AbortSignal>();
          const workerStopped = Promise.withResolvers<void>();
          const shutdownInfer = vi.fn<TextInference>(async (_text, control) => {
            shutdownStarted.resolve(control.signal);
            await workerStopped.promise;
            return { status: "unsupported", questions: [] };
          });
          const stoppingHost = createMlTextRuntime({
            prisma: db,
            redis: queue,
            opaqueAccount: (id) => id,
            infer: shutdownInfer,
            clock,
          });
          const submitForShutdown = (text: string) =>
            stoppingHost.submit(session.accessToken, {
              ownerId,
              text,
              controls: [],
              continuationId: null,
            });
          const active = await submitForShutdown("Turno de apagado activo");
          if (active.status !== "admitted")
            throw new Error("Expected a synthetic active turn");
          try {
            const signal = await shutdownStarted.promise;
            const waiting = await submitForShutdown("Turno de apagado en cola");
            if (waiting.status !== "admitted")
              throw new Error("Expected a synthetic waiting turn");
            const shutdown = stoppingHost.close();
            expect(stoppingHost.close()).toBe(shutdown);
            expect(signal.aborted).toBe(true);
            await expect(
              submitForShutdown("Turno posterior al cierre"),
            ).resolves.toEqual({ status: "unavailable" });
            await vi.waitFor(async () => {
              await expect(
                stoppingHost.poll(session.accessToken, waiting.jobId),
              ).resolves.toEqual({ status: "CANCELLED" });
            });
            await expect(queue.claim(randomUUID())).resolves.toEqual({
              status: "busy",
            });
            await expect(
              stoppingHost.poll(session.accessToken, active.jobId),
            ).resolves.toEqual({ status: "RUNNING" });
            workerStopped.resolve();
            await shutdown;
            await expect(queue.claim(randomUUID())).resolves.toEqual({
              status: "empty",
            });
            await expect(
              stoppingHost.poll(session.accessToken, active.jobId),
            ).resolves.toEqual({ status: "FAILED" });
            expect(shutdownInfer).toHaveBeenCalledExactlyOnceWith(
              "Turno de apagado activo",
              expect.anything(),
            );
          } finally {
            workerStopped.resolve();
            await stoppingHost.close();
          }

          const hiddenGrant =
            Promise.withResolvers<Awaited<ReturnType<typeof queue.claim>>>();
          const noShutdownInference = vi.fn<TextInference>();
          const unconfirmedHost = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async claim(...args) {
                hiddenGrant.resolve(await queue.claim(...args));
                throw new Error(
                  "Synthetic claim response lost during shutdown",
                );
              },
            },
            opaqueAccount: (id) => id,
            infer: noShutdownInference,
            clock,
          });
          try {
            const waiting = await unconfirmedHost.submit(session.accessToken, {
              ownerId,
              text: "Turno sin concesión confirmada durante el cierre",
              controls: [],
            });
            if (waiting.status !== "admitted")
              throw new Error("Expected an unconfirmed shutdown candidate");
            await expect(hiddenGrant.promise).resolves.toMatchObject({
              status: "claimed",
              jobId: waiting.jobId,
            });
            await unconfirmedHost.close();
            await expect(queue.claim(randomUUID())).resolves.toEqual({
              status: "empty",
            });
            await expect(
              unconfirmedHost.poll(session.accessToken, waiting.jobId),
            ).resolves.toEqual({ status: "CANCELLED" });
            expect(noShutdownInference).not.toHaveBeenCalled();
          } finally {
            await unconfirmedHost.close();
          }

          const claimedBeforeCancel = Promise.withResolvers<void>();
          const returnClaim = Promise.withResolvers<void>();
          let stopConfirmations = 0;
          const cancelledBeforeInference = vi.fn<TextInference>();
          const cancelledClaimHost = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async claim(...args) {
                const grant = await queue.claim(...args);
                if (grant.status === "claimed") {
                  claimedBeforeCancel.resolve();
                  await returnClaim.promise;
                }
                return grant;
              },
              async confirmStopped(jobId, grantId) {
                if (++stopConfirmations <= 4)
                  throw new Error(
                    "Synthetic Redis outage while releasing an undispatched claim",
                  );
                return queue.confirmStopped(jobId, grantId);
              },
            },
            opaqueAccount: (id) => id,
            infer: cancelledBeforeInference,
            clock,
          });
          try {
            const waiting = await cancelledClaimHost.submit(
              session.accessToken,
              {
                ownerId,
                text: "Turno cancelado antes de recibir la concesión",
                controls: [],
              },
            );
            if (waiting.status !== "admitted")
              throw new Error("Expected synthetic admission");
            await claimedBeforeCancel.promise;
            await expect(
              cancelledClaimHost.cancel(session.accessToken, waiting.jobId),
            ).resolves.toEqual({ status: "cancelled" });
            returnClaim.resolve();
            await vi.waitFor(
              async () => {
                await expect(queue.claim(randomUUID())).resolves.toEqual({
                  status: "empty",
                });
              },
              { timeout: 5000, interval: 100 },
            );
            expect(stopConfirmations).toBe(5);
            expect(cancelledBeforeInference).not.toHaveBeenCalled();
            await expect(
              cancelledClaimHost.poll(session.accessToken, waiting.jobId),
            ).resolves.toEqual({ status: "CANCELLED" });
          } finally {
            returnClaim.resolve();
            await cancelledClaimHost.close();
          }

          const originReachedClaim = Promise.withResolvers<void>();
          const resumeOrigin = Promise.withResolvers<void>();
          const originInfer = vi.fn<TextInference>();
          const cancellationOrigin = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async claim(...args) {
                originReachedClaim.resolve();
                await resumeOrigin.promise;
                return queue.claim(...args);
              },
            },
            opaqueAccount: (id) => id,
            infer: originInfer,
            clock,
          });
          const nextInference = vi.fn<TextInference>(async () => ({
            status: "unsupported",
            questions: [],
          }));
          const peerRedisCancel = vi.fn(queue.cancel);
          const cancellationPeer = createMlTextRuntime({
            prisma: db,
            redis: { ...queue, cancel: peerRedisCancel },
            opaqueAccount: (id) => id,
            infer: nextInference,
            clock,
          });
          try {
            const otherSession = await db.$transaction((tx) =>
              issueAuthenticatedSession(tx, ownerId, null, clock()),
            );
            if (otherSession.status !== "issued")
              throw new Error("Expected a second synthetic session");
            const queued = await cancellationOrigin.submit(
              session.accessToken,
              {
                ownerId,
                text: "Turno en espera en otra instancia",
                controls: [],
              },
            );
            if (queued.status !== "admitted")
              throw new Error("Expected a waiting turn on the original host");
            await originReachedClaim.promise;
            await expect(
              cancellationPeer.cancel(otherSession.accessToken, queued.jobId),
            ).resolves.toEqual({ status: "not-found" });
            expect(peerRedisCancel).not.toHaveBeenCalled();
            await expect(
              cancellationPeer.poll(session.accessToken, queued.jobId),
            ).resolves.toEqual({ status: "WAITING" });
            await expect(
              cancellationPeer.cancel(session.accessToken, queued.jobId),
            ).resolves.toEqual({ status: "cancelled" });
            expect(peerRedisCancel).toHaveBeenCalledExactlyOnceWith(
              queued.jobId,
              ownerId,
            );
            await expect(
              cancellationPeer.poll(session.accessToken, queued.jobId),
            ).resolves.toEqual({ status: "CANCELLED" });
            const nextText = "Turno posterior a la cancelación remota";
            const next = await cancellationPeer.submit(session.accessToken, {
              ownerId,
              text: nextText,
              controls: [],
            });
            if (next.status !== "admitted")
              throw new Error("Expected admission on the responding host");
            await vi.waitFor(
              async () => {
                await expect(
                  cancellationPeer.poll(session.accessToken, next.jobId),
                ).resolves.toMatchObject({ status: "SUCCEEDED" });
              },
              { timeout: 5000, interval: 100 },
            );
            expect(nextInference).toHaveBeenCalledExactlyOnceWith(
              nextText,
              expect.anything(),
            );
            expect(originInfer).not.toHaveBeenCalled();
          } finally {
            resumeOrigin.resolve();
            await Promise.all([
              cancellationOrigin.close(),
              cancellationPeer.close(),
            ]);
          }

          const remoteWorkerStarted = Promise.withResolvers<AbortSignal>();
          const remoteWorkerStopped = Promise.withResolvers<void>();
          const remoteHost = createMlTextRuntime({
            prisma: db,
            redis: queue,
            opaqueAccount: (id) => id,
            clock,
            infer: async (_text, execution) => {
              remoteWorkerStarted.resolve(execution.signal);
              await remoteWorkerStopped.promise;
              return { status: "unsupported", questions: [] };
            },
          });
          try {
            const submitted = await remoteHost.submit(session.accessToken, {
              ownerId,
              text: "Turno cancelado desde otra instancia",
              controls: [],
              continuationId: null,
            });
            if (submitted.status !== "admitted")
              throw new Error("Expected a worker on another host");
            const signal = await remoteWorkerStarted.promise;
            await expect(
              runtime.cancel(session.accessToken, submitted.jobId),
            ).resolves.toEqual({ status: "cancellation-pending" });
            await vi.waitFor(() => expect(signal.aborted).toBe(true), {
              timeout: 5000,
            });
            await expect(
              runtime.poll(session.accessToken, submitted.jobId),
            ).resolves.toEqual({ status: "CANCEL_REQUESTED" });
            await expect(queue.claim(randomUUID())).resolves.toEqual({
              status: "busy",
            });
            remoteWorkerStopped.resolve();
            await vi.waitFor(
              async () => {
                await expect(
                  runtime.poll(session.accessToken, submitted.jobId),
                ).resolves.toEqual({ status: "CANCELLED" });
                await expect(queue.claim(randomUUID())).resolves.toEqual({
                  status: "empty",
                });
              },
              { timeout: 6000, interval: 200 },
            );
            await expect(
              db.nluHistoryMessage.count({
                where: { content: "Turno cancelado desde otra instancia" },
              }),
            ).resolves.toBe(0);
          } finally {
            remoteWorkerStopped.resolve();
            await remoteHost.close();
          }

          const finalizationStarted = Promise.withResolvers<void>();
          const allowWorkerStop = Promise.withResolvers<void>();
          const allowCommit = Promise.withResolvers<void>();
          const lockHeld = Promise.withResolvers<void>();
          const contendedInfer = vi.fn<TextInference>(async () => {
            finalizationStarted.resolve();
            await allowWorkerStop.promise;
            return { status: "unsupported", questions: [] };
          });
          const confirmations: Array<{ jobId: string; grantId: string }> = [];
          let finalConfirmation: "released" | "stale" | undefined;
          const contendedHost = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async confirmStopped(jobId, grantId) {
                confirmations.push({ jobId, grantId });
                if (confirmations.length === 1)
                  throw new Error(
                    "Synthetic failure before releasing the grant",
                  );
                const reply = await queue.confirmStopped(jobId, grantId);
                if (confirmations.length === 2) {
                  expect(reply).toBe("released");
                  throw new Error("Synthetic lost response after release");
                }
                finalConfirmation = reply;
                return reply;
              },
            },
            opaqueAccount: (id) => id,
            infer: contendedInfer,
            clock,
          });
          const text = "Turno con cierre en contención";
          const contended = await contendedHost.submit(session.accessToken, {
            ownerId,
            text,
            controls: [],
          });
          if (contended.status !== "admitted")
            throw new Error(
              "Expected a worker that can finish under contention",
            );
          await finalizationStarted.promise;
          const lock = db.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(320009)`;
            lockHeld.resolve();
            await allowCommit.promise;
          });
          try {
            await Promise.race([lockHeld.promise, lock]);
            allowWorkerStop.resolve();
            await new Promise((resolve) => setTimeout(resolve, 210));
            await expect(queue.claim(randomUUID())).resolves.toEqual({
              status: "busy",
            });
            await expect(
              contendedHost.poll(session.accessToken, contended.jobId),
            ).resolves.toEqual({ status: "RUNNING" });
          } finally {
            allowCommit.resolve();
            allowWorkerStop.resolve();
            await lock;
          }
          try {
            await vi.waitFor(
              async () => {
                expect(finalConfirmation).toBe("stale");
                await expect(
                  contendedHost.poll(session.accessToken, contended.jobId),
                ).resolves.toMatchObject({ status: "SUCCEEDED" });
                await expect(queue.claim(randomUUID())).resolves.toEqual({
                  status: "empty",
                });
              },
              { timeout: 4000, interval: 100 },
            );
            expect(contendedInfer).toHaveBeenCalledExactlyOnceWith(
              text,
              expect.anything(),
            );
            expect(confirmations).toHaveLength(3);
            expect(confirmations).toEqual(
              Array.from({ length: 3 }, () => ({
                jobId: contended.jobId,
                grantId: confirmations[0].grantId,
              })),
            );
            await expect(
              contendedHost.poll(session.accessToken, contended.jobId),
            ).resolves.toEqual({
              status: "SUCCEEDED",
              result: { status: "unsupported", questions: [outsideAgenda] },
            });
          } finally {
            await contendedHost.close();
          }

          const beforeLongStop = Promise.withResolvers<void>();
          const finishLongStop = Promise.withResolvers<void>();
          const allowReconciliation = Promise.withResolvers<void>();
          const reconciliationLockHeld = Promise.withResolvers<void>();
          const recoveryConfirmations: Array<[string, string]> = [];
          const recoveringInference = vi.fn<TextInference>(async () => {
            beforeLongStop.resolve();
            await finishLongStop.promise;
            return { status: "unsupported", questions: [] };
          });
          const recoveringHost = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async confirmStopped(jobId, grantId) {
                recoveryConfirmations.push([jobId, grantId]);
                if (recoveryConfirmations.length <= 4)
                  throw new Error("Synthetic Redis outage during settlement");
                return queue.confirmStopped(jobId, grantId);
              },
            },
            opaqueAccount: (id) => id,
            infer: recoveringInference,
            clock,
          });
          try {
            const original = await recoveringHost.submit(session.accessToken, {
              ownerId,
              text: "Turno con un corte durante su finalización",
              controls: [],
            });
            if (original.status !== "admitted")
              throw new Error("Expected a synthetic reconciliation candidate");
            await beforeLongStop.promise;
            const lock = db.$transaction(async (tx) => {
              await tx.$executeRaw`SELECT pg_advisory_xact_lock(320009)`;
              reconciliationLockHeld.resolve();
              await allowReconciliation.promise;
            });
            try {
              await Promise.race([reconciliationLockHeld.promise, lock]);
              finishLongStop.resolve();
              // Exceed all four immediate retries while keeping the slot held.
              await new Promise((resolve) => setTimeout(resolve, 1350));
              await expect(queue.claim(randomUUID())).resolves.toEqual({
                status: "busy",
              });
              await expect(
                recoveringHost.poll(session.accessToken, original.jobId),
              ).resolves.toEqual({ status: "RUNNING" });
            } finally {
              allowReconciliation.resolve();
              await lock;
            }
            await vi.waitFor(
              async () => {
                await expect(queue.claim(randomUUID())).resolves.toEqual({
                  status: "empty",
                });
              },
              { timeout: 5000, interval: 150 },
            );
            await expect(
              recoveringHost.poll(session.accessToken, original.jobId),
            ).resolves.toEqual({ status: "FAILED" });
            expect(recoveryConfirmations).toHaveLength(5);
            expect(new Set(recoveryConfirmations.map(([id]) => id))).toEqual(
              new Set([original.jobId]),
            );
            expect(
              new Set(recoveryConfirmations.map(([, grant]) => grant)).size,
            ).toBe(1);
            expect(recoveringInference).toHaveBeenCalledTimes(1);
            const nextText = "Turno posterior al corte de PostgreSQL";
            const next = await recoveringHost.submit(session.accessToken, {
              ownerId,
              text: nextText,
              controls: [],
            });
            if (next.status !== "admitted")
              throw new Error("Expected a turn after PostgreSQL recovery");
            await vi.waitFor(
              async () => {
                await expect(
                  recoveringHost.poll(session.accessToken, next.jobId),
                ).resolves.toMatchObject({ status: "SUCCEEDED" });
              },
              { timeout: 5000, interval: 150 },
            );
            expect(
              recoveringInference.mock.calls.map(([text]) => text),
            ).toEqual(["Turno con un corte durante su finalización", nextText]);
          } finally {
            finishLongStop.resolve();
            allowReconciliation.resolve();
            await recoveringHost.close();
          }

          const firstAttemptOnly = vi
            .fn<TextInference>(async () => ({
              status: "unsupported",
              questions: [],
            }))
            .mockResolvedValueOnce(nluStoppedBeforeInference);
          const rotated = Promise.withResolvers<{
            jobId: string;
            original: string;
            replacement: string;
          }>();
          let loseRetryReply = true;
          const retryHost = createMlTextRuntime({
            prisma: db,
            redis: {
              ...queue,
              async retryAfterStop(...args) {
                const result = await queue.retryAfterStop(...args);
                if (loseRetryReply && result.status === "retried") {
                  loseRetryReply = false;
                  const [jobId, original, replacement] = args;
                  rotated.resolve({ jobId, original, replacement });
                  throw new Error("Synthetic lost rotation response");
                }
                return result;
              },
            },
            opaqueAccount: (id) => id,
            infer: firstAttemptOnly,
            clock,
          });
          const submitRetryTurn = (text: string) =>
            retryHost.submit(session.accessToken, {
              ownerId,
              text,
              controls: [],
              continuationId: null,
            });
          try {
            const text = "Turno con confirmación de reintento perdida";
            const first = await submitRetryTurn(text);
            if (first.status !== "admitted")
              throw new Error("Expected a retryable synthetic turn");
            // Synchronize with Redis rotation before checking the lost reply.
            const pair = await rotated.promise;
            await vi.waitFor(() => expect(loseRetryReply).toBe(false));
            expect(pair.jobId).toBe(first.jobId);
            expect(pair.original).not.toBe(pair.replacement);
            await vi.waitFor(
              async () => {
                await expect(
                  retryHost.poll(session.accessToken, first.jobId),
                ).resolves.toEqual({ status: "FAILED" });
                await expect(queue.claim(randomUUID())).resolves.toEqual({
                  status: "empty",
                });
              },
              { timeout: 6000, interval: 100 },
            );
            expect(firstAttemptOnly).toHaveBeenCalledExactlyOnceWith(
              text,
              expect.anything(),
            );
            await expect(
              db.nluHistoryMessage.count({ where: { content: text } }),
            ).resolves.toBe(0);
            const next = await submitRetryTurn(
              "Instrucción posterior al reintento incierto",
            );
            if (next.status !== "admitted")
              throw new Error("Expected admission after ambiguous rotation");
            await vi.waitFor(
              async () => {
                await expect(
                  retryHost.poll(session.accessToken, next.jobId),
                ).resolves.toMatchObject({ status: "SUCCEEDED" });
              },
              { timeout: 6000, interval: 100 },
            );
          } finally {
            await retryHost.close();
          }

          const missingDate = "Consulta mis citas";
          const completedText = "Envía un correo ficticio";
          const contextInference = vi.fn<TextInference>(async (text) => ({
            status:
              text === missingDate ? "clarification_required" : "unsupported",
            questions: text === missingDate ? ["Indica la fecha."] : [],
          }));
          const contextHost = createMlTextRuntime({
            prisma: db,
            redis: queue,
            opaqueAccount: (id) => id,
            infer: contextInference,
            clock,
          });
          try {
            const submit = async (
              text: string,
              continuationId: string | null,
            ) => {
              const admission = await contextHost.submit(session.accessToken, {
                ownerId,
                text,
                controls: [],
                continuationId,
              });
              if (admission.status !== "admitted")
                throw new Error("Expected synthetic history turn");
              return vi.waitFor(
                async () => {
                  const response = await contextHost.poll(
                    session.accessToken,
                    admission.jobId,
                  );
                  expect(response.status).toBe("SUCCEEDED");
                  if (!("result" in response))
                    throw new Error("Expected an authorized result");
                  return response.result;
                },
                { timeout: 6000, interval: 120 },
              );
            };
            const initial = await submit(missingDate, null);
            expect(initial.status).toBe("clarification_required");
            if (
              !("continuationId" in initial) ||
              typeof initial.continuationId !== "string"
            )
              throw new Error("Expected an active clarification");
            const conversation = await vi.waitFor(async () =>
              db.nluHistoryConversation.findFirstOrThrow({
                where: {
                  actorId: ownerId,
                  messages: { some: { content: missingDate } },
                },
                select: { id: true },
              }),
            );
            const unchanged = await submit(missingDate, initial.continuationId);
            expect(unchanged).toMatchObject({
              status: "clarification_required",
              continuationId: initial.continuationId,
            });
            expect(contextInference).toHaveBeenCalledTimes(1);
            expect(
              await submit(completedText, initial.continuationId),
            ).toMatchObject({
              status: "unsupported",
            });
            await vi.waitFor(
              async () => {
                const rows = await db.nluHistoryMessage.findMany({
                  where: { conversationId: conversation.id },
                  select: { role: true, content: true },
                });
                expect(rows).toHaveLength(4);
                expect(rows).toEqual(
                  expect.arrayContaining([
                    { role: "user", content: missingDate },
                    { role: "user", content: completedText },
                  ]),
                );
              },
              { timeout: 6000, interval: 120 },
            );
            expect(contextInference.mock.calls.map(([text]) => text)).toEqual([
              missingDate,
              completedText,
            ]);
          } finally {
            await contextHost.close();
          }

          const python = process.env.AGENDA_SYNTHETIC_COORDINATOR_PYTHON;
          if (python) {
            const temporaryRoot = await realpath(tmpdir());
            const modelRoot = await mkdtemp(
              join(temporaryRoot, "agenda-nlu-fixture-"),
            );
            const inferPython = vi.fn(
              pythonTextInference(
                python,
                resolve("packages/agenda_nlu/src"),
                modelRoot,
              ),
            );
            const pythonHost = createMlTextRuntime({
              prisma: db,
              redis: queue,
              opaqueAccount: (id) => id,
              infer: inferPython,
              clock,
            });
            const app = createApplicationHttpApp({
              identity,
              appointments,
              mlTextRuntime: pythonHost,
            });
            const listener = app.listen(0, "127.0.0.1");
            let appointmentId: string | undefined;
            try {
              await once(listener, "listening");
              const address = listener.address();
              if (!address || typeof address === "string")
                throw new Error("Synthetic Python host address unavailable");
              const endpoint = `http://127.0.0.1:${address.port}/api/v1/ml/`;
              const headers = {
                Origin: origin,
                Cookie: `__Host-agenda_access=${session.accessToken}`,
              };
              const missingModelText = "Consulta mi agenda para mañana";
              const refusedText = "Envía un correo ficticio";
              const scenarios = [
                [missingModelText, { status: "FAILED" }],
                [
                  refusedText,
                  {
                    status: "SUCCEEDED",
                    result: {
                      status: "unsupported",
                      questions: [outsideAgenda],
                    },
                  },
                ],
              ] as const;
              const runTurn = async (
                text: string,
                expected: object,
                controls: { timeZone: string }[] = [],
                workerResult?: object,
              ) => {
                const callIndex = inferPython.mock.calls.length;
                const submitted = await fetch(endpoint, {
                  method: "POST",
                  headers: {
                    ...headers,
                    "Content-Type": "application/json",
                    "X-Agenda-CSRF": "1",
                  },
                  body: JSON.stringify({ ownerId, text, controls }),
                });
                expect(submitted.status).toBe(201);
                const { id } = await submitted.json();
                if (workerResult) {
                  await vi.waitFor(() =>
                    expect(inferPython.mock.results[callIndex]).toBeDefined(),
                  );
                  await expect(
                    inferPython.mock.results[callIndex].value,
                  ).resolves.toMatchObject(workerResult);
                }
                await vi.waitFor(
                  async () => {
                    const response = await fetch(endpoint + id, { headers });
                    expect(response.status).toBe(200);
                    expect(await response.json()).toEqual(expected);
                    await expect(queue.claim(randomUUID())).resolves.toEqual({
                      status: "empty",
                    });
                  },
                  { timeout: 8000, interval: 100 },
                );
              };
              for (const [text, expected] of scenarios)
                await runTurn(text, expected);
              expect(inferPython.mock.calls.map(([text]) => text)).toEqual([
                missingModelText,
                refusedText,
              ]);
              await expect(
                inferPython.mock.results[0].value,
              ).resolves.toMatchObject({
                status: "unavailable",
              });
              await expect(
                inferPython.mock.results[1].value,
              ).resolves.toMatchObject({
                status: "unsupported",
              });

              if (process.env.AGENDA_SYNTHETIC_COORDINATOR_WEIGHTS === "1") {
                await promisify(execFile)(
                  python,
                  ["-P", "-s", "-B", "-c", writeQueryFixture, modelRoot],
                  {
                    env: {
                      SYSTEMROOT: process.env.SYSTEMROOT,
                      TEMP: process.env.TEMP,
                      TMP: process.env.TMP,
                      PYTHONPATH: resolve("packages/agenda_nlu/src"),
                    },
                    timeout: 15_000,
                  },
                );
                appointmentId = randomUUID();
                const title = "Cita ficticia del ensayo del coordinador";
                const startsAt = new Date("2028-04-01T16:00:00Z");
                await db.timedAppointment.create({
                  data: {
                    id: appointmentId,
                    ownerId,
                    calendarId,
                    title,
                    startsAt,
                    createdAt: clock(),
                    timeZone: "UTC",
                    reason: "Ensayo sintético",
                    place: "Local",
                    modality: "VIRTUAL",
                    priority: "NORMAL",
                    visibility: "PRIVATE",
                  },
                });
                const query = "Consulta mis citas del 2028-04-01";
                await runTurn(
                  query,
                  {
                    status: "SUCCEEDED",
                    result: {
                      status: "review",
                      views: [],
                      answers: [
                        {
                          step: 0,
                          date: "2028-04-01",
                          timeZone: "UTC",
                          partial: true,
                          items: [
                            {
                              kind: "TIMED",
                              title,
                              startsAt: startsAt.toISOString(),
                            },
                          ],
                        },
                      ],
                    },
                  },
                  [{ timeZone: "UTC" }],
                  {
                    status: "candidate",
                    candidate: {
                      intent: "QUERY_EVENTS",
                      dateText: "2028-04-01",
                    },
                  },
                );
                expect(inferPython.mock.calls.map(([text]) => text)).toEqual([
                  missingModelText,
                  refusedText,
                  query,
                ]);
                await expect(
                  db.timedAppointment.findUnique({
                    where: { id: appointmentId },
                  }),
                ).resolves.toMatchObject({ title, version: 1 });
              }
            } finally {
              listener.closeAllConnections();
              await new Promise<void>((done) => listener.close(() => done()));
              await pythonHost.close();
              if (appointmentId)
                await db.timedAppointment.deleteMany({
                  where: { id: appointmentId },
                });
              if (process.env.AGENDA_SYNTHETIC_COORDINATOR_WEIGHTS === "1") {
                if (dirname(await realpath(modelRoot)) !== temporaryRoot)
                  throw new Error(
                    "Synthetic model directory escaped its temporary root",
                  );
                await rm(modelRoot, { recursive: true, force: true });
              } else await rmdir(modelRoot);
            }
          }
        }
      } finally {
        await db.$transaction([
          db.nluHistoryConversation.deleteMany({ where: { actorId: ownerId } }),
          db.refreshToken.deleteMany({
            where: { session: { userId: ownerId } },
          }),
          db.authSession.deleteMany({ where: { userId: ownerId } }),
          db.calendar.deleteMany({ where: { id: calendarId } }),
          db.user.deleteMany({ where: { id: ownerId } }),
        ]);
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_jobs`;
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_coordinator`;
      }
    });
  },
);
