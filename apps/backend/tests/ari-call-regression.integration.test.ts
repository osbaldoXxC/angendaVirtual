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
import type { TextInference } from "../src/nlu-python-worker.js";
import type { WavTranscription } from "../src/stt-python-worker.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";
import { synthesizeSpanishWav } from "./ari-call-synthetic.fixture.js";

const redisPort = process.env.AGENDA_SYNTHETIC_NLU_REDIS_PORT;
const mentions = (text: string, labels: Readonly<Record<string, string>>) =>
  Object.entries(labels).map(([label, value]) => {
    const start = Array.from(text.slice(0, text.indexOf(value))).length;
    return { label, value, start, end: start + Array.from(value).length };
  });
it.runIf(process.env.AGENDA_TEST_PREPARED === "1" && redisPort === "55187")(
  "reviews synthetic Spanish speech through an authenticated runtime and confirms one civil and one timed appointment",
  async () => {
    await withSyntheticCustody(async (db) => {
      const ownerId = randomUUID();
      const clock = () => new Date();
      const origin = "https://agenda.example.invalid";
      const text =
        "Agenda «Reunión de prueba» el 2028-02-29 todo el día para revisar en oficina modalidad virtual";
      const timedText =
        "Crea una cita titulada «Visita» el 2028-02-29 a las 11:00, motivo: Revisión con Luis Pérez, lugar: Los Amparos, modalidad: presencial, dirección: Calle Roble 24";
      const heardTime = timedText.replace("11:00", "23:00");
      const correction = "Dije por la mañana";
      const affirmation = "Confirmo cita";
      const wav = await synthesizeSpanishWav(text);
      const timedWav = await synthesizeSpanishWav(heardTime);
      const correctionWav = await synthesizeSpanishWav(correction);
      const confirmationWav = await synthesizeSpanishWav(affirmation);
      const labels = {
        EVENT_TITLE: "Reunión de prueba",
        DATE: "2028-02-29",
        EVENT_TYPE: "todo el día",
        REASON: "revisar",
        LOCATION: "oficina",
        MODALITY: "virtual",
      } as const;
      const timedLabels = {
        EVENT_TITLE: "Visita",
        DATE: "2028-02-29",
        TIME: "11:00",
        REASON: "Revisión con Luis Pérez",
        LOCATION: "Los Amparos",
        MODALITY: "presencial",
        ADDRESS: "Calle Roble 24",
      } as const;
      const recordings = [
        wav,
        timedWav,
        correctionWav,
        confirmationWav,
        confirmationWav,
      ];
      const transcripts = [
        text,
        heardTime,
        correction,
        affirmation,
        affirmation,
      ];
      let transcriptionIndex = 0;
      const infer = vi.fn<TextInference>(async (input) => ({
        status: "candidate",
        candidate: {
          intent: "CREATE_EVENT",
          entities: mentions(
            input,
            input === timedText
              ? timedLabels
              : input === heardTime
                ? { ...timedLabels, TIME: "23:00" }
                : labels,
          ),
        },
      }));
      const transcribe = vi.fn<WavTranscription>(async (audio, execution) => {
        expect(await execution.isCurrent()).toBe(true);
        const chunks: Buffer[] = [];
        for await (const chunk of audio) chunks.push(Buffer.from(chunk));
        const index = transcriptionIndex++;
        expect(Buffer.concat(chunks)).toEqual(recordings[index]);
        return {
          status: "review_required",
          text: transcripts[index],
          confidence: index === 3 ? 0.31 : 0.98,
        };
      });
      let runtime: ReturnType<typeof createMlTextRuntime> | undefined;
      let closeListener: (() => Promise<void>) | undefined;
      let transport: ReturnType<typeof createHttpNluTransport> | undefined;
      try {
        const session = await db.$transaction(async (tx) => {
          await tx.user.create({
            data: {
              id: ownerId,
              calendar: { create: { id: randomUUID() } },
            },
          });
          return issueAuthenticatedSession(tx, ownerId, null, clock());
        });
        if (session.status !== "issued")
          throw new Error("Synthetic session required");

        runtime = createMlTextRuntime({
          prisma: db,
          redis: createNluAdmissionExperiment(
            createLoopbackNluRedisEvaluator(Number(redisPort)),
            randomUUID(),
          ),
          opaqueAccount: (actor) => actor,
          clock,
          infer,
          transcribe,
          ariPersonalizationEnabled: true,
        });
        expect(
          await runtime.learning.state(session.accessToken, {
            action: "enable",
          }),
        ).toMatchObject({ status: "ok", enabled: true });
        type Identity = Parameters<
          typeof createApplicationHttpApp
        >[0]["identity"];
        const app = createApplicationHttpApp({
          identity: { channel: { kind: "web", origin } } as Identity,
          appointments: { prisma: db, clock },
          mlTextRuntime: runtime,
        });
        const currentListener = app.listen(0, "127.0.0.1");
        closeListener = async () => {
          currentListener.closeAllConnections();
          await new Promise<void>((resolve, reject) =>
            currentListener.close((error) =>
              error ? reject(error) : resolve(),
            ),
          );
        };
        await once(currentListener, "listening");
        const address = currentListener.address();
        if (!address || typeof address === "string")
          throw new Error("Expected loopback listener");
        const fetchLoopback = fetch;
        vi.stubGlobal("fetch", (path: string, options: RequestInit = {}) => {
          const headers = new Headers(options.headers);
          headers.set("Origin", origin);
          headers.set("Cookie", `__Host-agenda_access=${session.accessToken}`);
          return fetchLoopback(`http://127.0.0.1:${address.port}${path}`, {
            ...options,
            headers,
          });
        });

        transport = createHttpNluTransport({ voiceEnabled: true });
        const voice = transport.voice;
        if (!voice) throw new Error("Voice transport required");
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
            handsFree: true,
          },
          signal,
        );
        expect(configured.status).toBe("configured");
        if (configured.status !== "configured")
          throw new Error("Synthetic voice consent required");

        const utterance = await voice.transcribe(
          new Blob([Uint8Array.from(wav)], { type: "audio/wav" }),
          signal,
          configured.revision,
        );
        expect(transcribe).toHaveBeenCalledTimes(1);
        expect(utterance).toMatchObject({ status: "review_required", text });
        if (utterance.status !== "review_required")
          throw new Error("Expected transcript review");

        const prepared = await voice.prepare(
          {
            revision: utterance.revision,
            text: utterance.text,
            controls: [
              { timeZone: "America/Guatemala", visibility: "PRIVATE" },
            ],
          },
          signal,
        );
        expect(prepared.status).toBe("review");
        if (prepared.status !== "review" || prepared.views.length !== 1)
          throw new Error("Expected one reviewed proposal");
        expect(prepared.views[0]).toMatchObject({
          action: "CREATE_EVENT",
          scope: "OWN",
          fields: {
            title: labels.EVENT_TITLE,
            startDate: labels.DATE,
            place: labels.LOCATION,
          },
        });
        expect(await db.civilAppointment.count({ where: { ownerId } })).toBe(0);

        const event = {
          action: "confirm" as const,
          proposalId: prepared.views[0].proposalId,
        };
        const results = await Promise.all([
          voice.click(event, signal),
          voice.click(event, signal),
        ]);
        expect(results.map(({ status }) => status).sort()).toEqual([
          "created",
          "invalid",
        ]);
        const rows = await db.civilAppointment.findMany({
          where: { ownerId },
          select: { title: true, startDate: true },
        });
        expect(rows).toEqual([
          {
            title: labels.EVENT_TITLE,
            startDate: new Date("2028-02-29T00:00:00.000Z"),
          },
        ]);

        const timedUtterance = await voice.transcribe(
          new Blob([Uint8Array.from(timedWav)], { type: "audio/wav" }),
          signal,
          configured.revision,
        );
        expect(timedUtterance).toMatchObject({
          status: "review_required",
          text: heardTime,
        });
        if (timedUtterance.status !== "review_required")
          throw new Error("Expected second transcript review");
        const preparedWithWrongPeriod = await voice.prepare(
          {
            revision: timedUtterance.revision,
            text: timedUtterance.text,
            controls: [
              { timeZone: "America/Guatemala", visibility: "PRIVATE" },
            ],
          },
          signal,
        );
        if (
          preparedWithWrongPeriod.status !== "review" ||
          preparedWithWrongPeriod.views.length !== 1 ||
          !voice.confirm
        )
          throw new Error("Expected initial proposal and voice confirmation");
        const initialId = preparedWithWrongPeriod.views[0].proposalId;
        const revise = await voice.confirm(
          new Blob([Uint8Array.from(correctionWav)], { type: "audio/wav" }),
          signal,
          configured.revision,
          initialId,
        );
        if (
          revise.status !== "review_required" ||
          revise.revision === undefined
        )
          throw new Error("Expected a fresh review after spoken correction");
        expect(await db.timedAppointment.count({ where: { ownerId } })).toBe(0);
        const timedPrepared = await voice.prepare(
          {
            revision: revise.revision,
            text: timedText,
            controls: [
              { timeZone: "America/Guatemala", visibility: "PRIVATE" },
            ],
          },
          signal,
        );
        expect(timedPrepared.status).toBe("review");
        if (
          timedPrepared.status !== "review" ||
          timedPrepared.views.length !== 1
        )
          throw new Error("Expected one timed proposal");
        expect(timedPrepared.views[0]).toMatchObject({
          action: "CREATE_EVENT",
          scope: "OWN",
          fields: {
            title: timedLabels.EVENT_TITLE,
            reason: timedLabels.REASON,
            place: timedLabels.LOCATION,
            address: timedLabels.ADDRESS,
            startsAt: "2028-02-29T11:00:00-06:00",
          },
        });
        const timedEvent = {
          action: "confirm" as const,
          proposalId: timedPrepared.views[0].proposalId,
        };
        const confirmAudio = new Blob([Uint8Array.from(confirmationWav)], {
          type: "audio/wav",
        });
        expect(
          await voice.confirm(
            confirmAudio,
            signal,
            configured.revision,
            timedEvent.proposalId,
          ),
        ).toMatchObject({ status: "repeat" });
        expect(await db.timedAppointment.count({ where: { ownerId } })).toBe(0);
        expect(
          await voice.confirm(
            confirmAudio,
            signal,
            configured.revision,
            timedEvent.proposalId,
          ),
        ).toMatchObject({ status: "created" });
        expect(await voice.click(timedEvent, signal)).toMatchObject({
          status: "replayed",
        });
        const timedRows = await db.timedAppointment.findMany({
          where: { ownerId },
          select: {
            title: true,
            reason: true,
            place: true,
            address: true,
            startsAt: true,
          },
        });
        expect(timedRows).toEqual([
          {
            title: timedLabels.EVENT_TITLE,
            reason: timedLabels.REASON,
            place: timedLabels.LOCATION,
            address: timedLabels.ADDRESS,
            startsAt: new Date("2028-02-29T17:00:00.000Z"),
          },
        ]);
        const signals = await db.$queryRaw<
          Array<{ hour: number; period: string }>
        >`
          SELECT hour, period FROM ari_learning_signals WHERE account_id = ${ownerId}::uuid
        `;
        expect(signals).toEqual([{ hour: 11, period: "am" }]);
        expect(transcribe).toHaveBeenCalledTimes(5);
        expect(infer).toHaveBeenCalledTimes(3);
      } finally {
        transport?.close();
        await runtime?.close();
        await closeListener?.();
        vi.unstubAllGlobals();
        wav.fill(0);
        timedWav.fill(0);
        correctionWav.fill(0);
        confirmationWav.fill(0);
        await db.$transaction([
          db.civilAppointmentRevision.deleteMany({ where: { ownerId } }),
          db.civilAppointmentRequest.deleteMany({ where: { ownerId } }),
          db.civilAppointmentCategorySet.deleteMany({ where: { ownerId } }),
          db.civilAppointment.deleteMany({ where: { ownerId } }),
          db.timedAppointmentMutationReceipt.deleteMany({ where: { ownerId } }),
          db.timedAppointmentRevision.deleteMany({ where: { ownerId } }),
          db.timedAppointmentRequest.deleteMany({ where: { ownerId } }),
          db.timedAppointmentAudit.deleteMany({ where: { ownerId } }),
          db.timedAppointmentCategorySet.deleteMany({ where: { ownerId } }),
          db.timedAppointment.deleteMany({ where: { ownerId } }),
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
  60_000,
);
