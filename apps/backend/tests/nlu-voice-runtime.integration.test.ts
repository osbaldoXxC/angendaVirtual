import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { createHttpNluTransport } from "../../web/src/NluConversation.js";
import { createApplicationHttpApp } from "../src/application-http.js";
import { createMlTextRuntime } from "../src/ml-coordinator.js";
import {
  createLoopbackNluRedisEvaluator,
  createNluAdmissionExperiment,
} from "../src/nlu-redis-coordinator.js";
import { outsideAgenda } from "../src/nlu-text-turn.js";
import type { TextInference } from "../src/nlu-python-worker.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import type { WavTranscription } from "../src/stt-python-worker.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

const redisPort = process.env.AGENDA_SYNTHETIC_NLU_REDIS_PORT;
it.runIf(process.env.AGENDA_TEST_PREPARED === "1" && redisPort === "55187")(
  "opens WAV only after the shared text grant stops and reviews the ephemeral transcript",
  async () => {
    await withSyntheticCustody(async (db) => {
      const ownerId = randomUUID();
      const textStarted = Promise.withResolvers<void>();
      const finishText = Promise.withResolvers<void>();
      const clock = () => new Date();
      const origin = "https://agenda.example.invalid";
      const transcript = "Consulta ficticia desde voz";
      const wav = Buffer.from(
        "524946462800000057415645666d74201000000001000100803e0000007d000002001000646174610400000001000100",
        "hex",
      );
      const output = { status: "unsupported", questions: [outsideAgenda] };
      const infer = vi
        .fn<TextInference>(async () => output)
        .mockImplementationOnce(async () => {
          textStarted.resolve();
          await finishText.promise;
          return output;
        });
      const transcribe = vi.fn<WavTranscription>(async (audio, execution) => {
        expect(await execution.isCurrent()).toBe(true);
        const chunks: Buffer[] = [];
        for await (const chunk of audio) chunks.push(chunk);
        expect(Buffer.concat(chunks)).toEqual(wav);
        return { status: "review_required", text: transcript };
      });
      let close: (() => Promise<void>) | undefined;
      try {
        const session = await db.$transaction(async (tx) => {
          await tx.user.create({ data: { id: ownerId } });
          await tx.calendar.create({ data: { id: randomUUID(), ownerId } });
          return issueAuthenticatedSession(tx, ownerId, null, clock());
        });
        if (session.status !== "issued")
          throw new Error("Expected synthetic session");
        const runtime = createMlTextRuntime({
          prisma: db,
          redis: createNluAdmissionExperiment(
            createLoopbackNluRedisEvaluator(Number(redisPort)),
            randomUUID(),
          ),
          opaqueAccount: (actor) => actor,
          clock,
          infer,
          transcribe,
        });
        type Identity = Parameters<
          typeof createApplicationHttpApp
        >[0]["identity"];
        const app = createApplicationHttpApp({
          identity: { channel: { kind: "web", origin } } as Identity,
          appointments: { prisma: db, clock },
          mlTextRuntime: runtime,
        });
        const listener = app.listen(0, "127.0.0.1");
        close = async () => {
          await runtime.close();
          listener.closeAllConnections();
          await new Promise<void>((resolve, reject) =>
            listener.close((error) => (error ? reject(error) : resolve())),
          );
        };
        await once(listener, "listening");
        const address = listener.address();
        if (!address || typeof address === "string")
          throw new Error("Expected loopback listener");
        const fetchLoopback = fetch;
        vi.stubGlobal("fetch", (path: string, options: RequestInit) => {
          const headers = new Headers(options.headers);
          headers.set("Origin", origin);
          headers.set("Cookie", `__Host-agenda_access=${session.accessToken}`);
          return fetchLoopback(`http://127.0.0.1:${address.port}${path}`, {
            ...options,
            headers,
          });
        });
        const transport = createHttpNluTransport({ voiceEnabled: true });
        const voice = transport.voice!;
        const signal = new AbortController().signal;
        const configured = await voice.configure(
          {
            microphone: true,
            notices: false,
            name: false,
            case: false,
            address: false,
            time: false,
            reason: false,
            rate: 1,
          },
          signal,
        );
        expect(configured.status).toBe("configured");
        if (configured.status !== "configured")
          throw new Error("Expected voice consent");

        const text = await runtime.submit(session.accessToken, {
          ownerId,
          text: "Turno de texto previo",
          controls: [],
        });
        expect(text.status).toBe("admitted");
        await textStarted.promise;
        const pending = voice.transcribe(
          new Blob([Uint8Array.from(wav)], { type: "audio/wav" }),
          signal,
          configured.revision,
        );
        await vi.waitFor(
          async () => {
            expect(
              await db.mlJob.count({
                where: { ownerId, kind: "STT", status: "WAITING" },
              }),
            ).toBe(1);
          },
          { timeout: 5000 },
        );
        expect(transcribe).not.toHaveBeenCalled();
        finishText.resolve();
        const utterance = await pending;
        expect(utterance).toMatchObject({
          status: "review_required",
          text: transcript,
        });
        if (utterance.status !== "review_required")
          throw new Error("Expected reviewed transcript");
        expect(transcribe).toHaveBeenCalledTimes(1);
        const edited = "Consulta ficticia corregida";
        await expect(
          voice.prepare(
            { revision: utterance.revision, text: edited, controls: [] },
            signal,
          ),
        ).resolves.toEqual(output);
        expect(infer.mock.calls.map(([text]) => text)).toEqual([
          "Turno de texto previo",
          edited,
        ]);
        await expect(
          db.nluHistoryConversation.count({ where: { actorId: ownerId } }),
        ).resolves.toBe(0);
        transport.close();
        const followup = await voice.prepare(
          { revision: utterance.revision, text: edited, controls: [] },
          signal,
        );
        expect(followup).toEqual({ status: "unavailable" });
      } finally {
        finishText.resolve();
        await close?.();
        vi.unstubAllGlobals();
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
);
