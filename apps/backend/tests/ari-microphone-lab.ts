import { randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
import { isAbsolute, join, resolve } from "node:path";
import { once } from "node:events";
import express from "express";
import { createApplicationHttpApp } from "../src/application-http.js";
import { ACCESS_COOKIE_NAME } from "../src/auth-http-boundary.js";
import { createMlTextRuntime } from "../src/ml-coordinator.js";
import { shiftCivilDay } from "../src/nlu-explicit-date.js";
import { pythonTextInference } from "../src/nlu-python-worker.js";
import {
  createLoopbackNluRedisEvaluator,
  createNluAdmissionExperiment,
} from "../src/nlu-redis-coordinator.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import {
  pythonLiveTranscription,
  pythonWavTranscription,
} from "../src/stt-python-worker.js";
import { createOwnedTimedAppointment } from "../src/timed-appointment-service.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

const origin = "https://localhost:5174";
const zone = "America/Mexico_City";
const demoLifetime = 540_000;
const source = resolve(__dirname, "../../../packages/agenda_nlu/src");
const clock = () => new Date();

async function run() {
  const lab = process.env.AGENDA_ARI_MIC_LAB;
  if (
    !lab ||
    !isAbsolute(lab) ||
    process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
    process.env.AGENDA_TEST_PREPARED !== "1" ||
    !process.env.AGENDA_SYNTHETIC_CLUSTER_ID ||
    new URL(process.env.DATABASE_URL ?? "http://localhost").port !== "55624"
  )
    throw new Error("Requires the isolated Ari microphone laboratory");
  const key = await readFile(join(lab, "localhost.key"));
  const cert = await readFile(join(lab, "localhost.crt"));
  const python = join(lab, "venv", "Scripts", "python.exe");
  const model = join(lab, "vosk-model-small-es-0.42");
  await withSyntheticCustody(async (db) => {
    const [cluster] = await db.$queryRaw<Array<{ id: string }>>`
      SELECT system_identifier::text AS id FROM pg_control_system()
    `;
    if (cluster?.id !== process.env.AGENDA_SYNTHETIC_CLUSTER_ID)
      throw new Error("Unexpected laboratory database");
    const ownerId = randomUUID();
    const calendarId = randomUUID();
    const session = await db.$transaction(async (tx) => {
      await tx.user.create({
        data: { id: ownerId, calendar: { create: { id: calendarId } } },
      });
      return issueAuthenticatedSession(tx, ownerId, null, clock());
    });
    if (session.status !== "issued")
      throw new Error("Could not create the test session");
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(clock());
    const tomorrow = shiftCivilDay(today, 1);
    if (!tomorrow) throw new Error("Could not resolve tomorrow");
    const occupied = await createOwnedTimedAppointment(
      db,
      session.accessToken,
      {
        calendarId,
        title: "Cita de ejemplo",
        reason: "Probar las alternativas de Ari",
        place: "Oficina",
        modality: "VIRTUAL",
        startsAt: tomorrow + "T10:00:00-06:00",
        endsAt: tomorrow + "T10:30:00-06:00",
        timeZone: zone,
        visibility: "PRIVATE",
        priority: "NORMAL",
        requestKey: randomUUID(),
      },
      clock,
    );
    if (occupied.status !== "created")
      throw new Error("Could not seed the synthetic calendar");

    const runtime = createMlTextRuntime({
      prisma: db,
      redis: createNluAdmissionExperiment(
        createLoopbackNluRedisEvaluator(55625),
        randomUUID(),
      ),
      opaqueAccount: (actorId) => actorId,
      clock,
      infer: pythonTextInference(python, source, lab),
      transcribe: pythonWavTranscription(python, source, model),
      transcribeLive: pythonLiveTranscription(python, source, model),
    });
    const app = express();
    app.disable("x-powered-by");
    const nonce = randomBytes(24).toString("base64url");
    const probe = randomBytes(24).toString("base64url");
    const pendingEntries = new Set([nonce, probe]);
    app.get("/api/ari-mic/:entry", (request, response) => {
      if (!pendingEntries.delete(request.params.entry)) {
        response.status(410).end();
        return;
      }
      for (const [name, value] of [
        [ACCESS_COOKIE_NAME, session.accessToken],
        ["__Host-agenda_refresh", session.refreshToken],
      ])
        response.cookie(name, value, {
          httpOnly: true,
          secure: true,
          sameSite: "strict",
          path: "/",
        });
      response.setHeader("Cache-Control", "no-store");
      response.redirect("/?seccion=asistente");
    });
    const channel = { kind: "web" as const, origin };
    type Identity = Parameters<typeof createApplicationHttpApp>[0]["identity"];
    app.use(
      createApplicationHttpApp({
        identity: {
          channel,
          sessions: { prisma: db, clock },
        } as Identity,
        appointments: { prisma: db, clock },
        mlTextRuntime: runtime,
      }),
    );
    const server = createServer({ key, cert }, app);
    try {
      server.listen(8444, "127.0.0.1");
      await once(server, "listening");
      await writeFile(
        join(lab, "open-url.txt"),
        origin + "/api/ari-mic/" + nonce,
        "utf8",
      );
      await writeFile(
        join(lab, "probe-url.txt"),
        origin + "/api/ari-mic/" + probe,
        "utf8",
      );
      console.log("Ari microphone laboratory ready");
      await new Promise<void>((done) => {
        const stop = () => {
          clearTimeout(timer);
          process.off("SIGINT", stop);
          process.off("SIGTERM", stop);
          done();
        };
        const timer = setTimeout(stop, demoLifetime - 10_000);
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
      });
    } finally {
      await runtime.close();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  }, demoLifetime);
}

void run().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Ari laboratory failed",
  );
  process.exitCode = 1;
});
