import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { Readable } from "node:stream";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { createMobileSttSession } from "../../mobile/src/stt/mobile-stt-session.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import {
  authenticateAccessToken,
  issueAuthenticatedSession,
  revokeOwnedSession,
} from "../src/session-tokens.js";
import { VoiceReviewSession } from "../src/voice-review-session.js";
import {
  pythonWavTranscription,
  type WavTranscription,
} from "../src/stt-python-worker.js";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test"
) {
  throw new Error(
    "Requires disposable local agenda_test and synthetic database consent",
  );
}
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url, options: "-c timezone=UTC" }),
});
const clock = () => new Date();
const privacy = {
  microphone: true,
  notices: false,
  name: false,
  case: false,
  address: false,
  time: false,
  reason: false,
  rate: 1,
};
const result = {
  status: "review_required",
  text: "Consulta mis citas",
} as const;
const origin = "https://agenda.example.invalid";
let actorId: string,
  sessionId: string,
  token: string,
  jobId: string,
  generation: bigint,
  executionToken: string;
let mobile: ReturnType<typeof createMobileSttSession>,
  voice: VoiceReviewSession;
let revision: number;
let reportedSession: string;
const stored = vi.fn(async (_value: string) => {});
beforeEach(async () => {
  actorId = randomUUID();
  jobId = randomUUID();
  executionToken = generateOpaqueToken();
  await db.user.create({ data: { id: actorId } });
  const session = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, actorId, null, clock()),
  );
  if (session.status !== "issued")
    throw new Error("Synthetic session required");
  token = session.accessToken;
  reportedSession = sessionId = session.sessionId;
  // Synthetic already-admitted job. Never replace another coordinator slot.
  generation = await db.$transaction(async (tx) => {
    const row = await tx.mlCoordinator.findUniqueOrThrow({
      where: { singleton: true },
    });
    const next = row.generation + 1n;
    const now = Date.now() - 1000;
    await tx.mlJob.create({
      data: {
        id: jobId,
        userId: actorId,
        sessionId,
        ownerId: actorId,
        kind: "STT",
        status: "RUNNING",
        admittedAt: new Date(now),
        waitUntil: new Date(now + 60000),
        startedAt: new Date(now),
        executionUntil: new Date(now + 60000),
        generation: next,
        executionDigest: digestOpaqueToken(executionToken),
      },
    });
    const claim = await tx.mlCoordinator.updateMany({
      where: { singleton: true, activeJobId: null, generation: row.generation },
      data: { activeJobId: jobId, generation: next },
    });
    if (claim.count !== 1) throw new Error("Synthetic coordinator occupied");
    return next;
  });
  // Only the mobile HTTP transport and device store are stand-ins. Validate
  // the bearer and the worker session against the same PostgreSQL database.
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url === origin + "/api/v1/auth/login/verify")
      return Response.json({
        accessToken: token,
        refreshToken: session.refreshToken,
      });
    if (url === origin + "/api/v1/auth/sessions") {
      const auth = new Headers(options.headers).get("Authorization");
      const current = await db.$transaction((tx) =>
        authenticateAccessToken(tx, auth?.slice(7), clock),
      );
      if (current?.sessionId === sessionId)
        return Response.json({ currentSessionId: reportedSession });
    }
    return new Response(null, { status: 401 });
  });
  stored.mockClear();
  mobile = createMobileSttSession(origin, {
    read: async () => null,
    write: stored,
    remove: async () => {},
  });
  await mobile.verify({
    challengeId: randomUUID(),
    attemptToken: generateOpaqueToken(),
    code: "000000",
  });
  voice = new VoiceReviewSession(
    db,
    { actorId, sessionId, ownerId: actorId, linkRevision: null },
    clock,
  );
  const consent = await voice.configure(token, privacy);
  if (consent.status !== "configured")
    throw new Error("Expected synthetic consent");
  revision = consent.revision;
  expect(await mobile.loadCurrentSession()).toEqual({
    status: "active",
    id: sessionId,
  });
});

afterEach(async () => {
  mobile?.lock();
  voice?.close();
  vi.unstubAllGlobals();
  await db.mlCoordinator.updateMany({
    where: { singleton: true, activeJobId: jobId, generation },
    data: { activeJobId: null },
  });
  await db.mlJob.deleteMany({ where: { id: jobId, userId: actorId } });
  await db.refreshToken.deleteMany({ where: { session: { userId: actorId } } });
  await db.authSession.deleteMany({ where: { userId: actorId } });
  await db.user.deleteMany({ where: { id: actorId } });
});
afterAll(async () => {
  await db.$disconnect();
});

function transcribe(open: () => Readable, worker: WavTranscription) {
  return mobile.transcribe(sessionId, (signal) => {
    signal.addEventListener("abort", () => voice.close(), { once: true });
    return voice.transcribe(
      {
        actorId,
        sessionId,
        ownerId: actorId,
        linkRevision: null,
        jobId,
        generation,
        executionToken,
        signal,
      },
      token,
      revision,
      open,
      worker,
    );
  });
}

it.each(["lock", "cancelSpeech", "purge", "signOut"] as const)(
  "closes audio immediately on %s before a delayed worker replies",
  async (action) => {
    const audio = Readable.from([Buffer.alloc(64)]);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const pending = transcribe(
      () => audio,
      async (_audio, job) => {
        started.resolve();
        await release.promise;
        return job.signal.aborted ? result : { status: "invalid" };
      },
    );
    await Promise.race([
      started.promise,
      pending.then(() => {
        throw new Error("STT stopped before opening the stream");
      }),
    ]);
    const closing = mobile[action]();
    try {
      expect(audio.destroyed).toBe(true);
    } finally {
      release.resolve();
    }
    await closing;
    expect(await pending).toEqual({ status: "unavailable" });
    expect(voice.edit(1, result.text)).toEqual({ status: "stale" });
    expect(stored).toHaveBeenCalledTimes(1);
  },
);

it("does not open a stream when locked or when the mobile identity changes", async () => {
  const open = vi.fn(() => Readable.from([]));
  reportedSession = randomUUID();
  expect(await transcribe(open, async () => result)).toEqual({
    status: "unavailable",
  });
  reportedSession = sessionId;
  mobile.lock();
  expect(await transcribe(open, async () => result)).toEqual({
    status: "unavailable",
  });
  expect(open).not.toHaveBeenCalled();
});

it("invalidates a completed review on lock without saving any transcript", async () => {
  const response = await transcribe(
    () => Readable.from([]),
    async () => result,
  );
  if (response.status !== "review_required") throw new Error("Expected review");
  expect(response.text).toBe(result.text);
  mobile.lock();
  expect(voice.edit(response.revision, result.text)).toEqual({
    status: "stale",
  });
  expect(stored).toHaveBeenCalledTimes(1);
});

it.each(["session", "revocation", "worker", "consent"])(
  "rejects late text after a change to %s",
  async (change) => {
    const stream = Readable.from([]);
    const response = await transcribe(
      () => stream,
      async () => {
        if (change === "session") reportedSession = randomUUID();
        if (change === "revocation")
          await db.$transaction((tx) =>
            revokeOwnedSession(tx, actorId, sessionId, clock()),
          );
        if (change === "worker")
          await db.mlJob.update({
            where: { id: jobId },
            data: { status: "CANCEL_REQUESTED" },
          });
        if (change === "consent")
          await voice.configure(token, { ...privacy, microphone: false });
        return result;
      },
    );
    expect(response).toEqual({ status: "unavailable" });
    expect(stream.destroyed).toBe(true);
  },
);

it("clears a previously visible review when the refreshed mobile identity differs", async () => {
  const response = await transcribe(
    () => Readable.from([]),
    async () => result,
  );
  if (response.status !== "review_required") throw new Error("Expected review");
  reportedSession = randomUUID();
  await mobile.loadCurrentSession();
  expect(voice.edit(response.revision, result.text)).toEqual({
    status: "stale",
  });
});

it("drops a late session check if cancellation wins before opening audio", async () => {
  const open = vi.fn(() => Readable.from([]));
  const pending = transcribe(open, async () => result);
  mobile.cancelSpeech();
  expect(await pending).toEqual({ status: "unavailable" });
  expect(open).not.toHaveBeenCalled();
});

it("does not admit a second stream or reopen audio after a synchronous lock", async () => {
  const worker = vi.fn(async () => result);
  const first = transcribe(() => {
    mobile.lock();
    return Readable.from([]);
  }, worker);
  const second = await transcribe(() => Readable.from([]), worker);
  expect(second.status).toBe("unavailable");
  expect(await first).toEqual({ status: "unavailable" });
  expect(worker).not.toHaveBeenCalled();
});

const lab = process.env.AGENDA_STT_SYNTHETIC_LAB;
function localWorker() {
  if (!lab) throw new Error("Local STT laboratory required");
  return pythonWavTranscription(
    join(lab, "venv", "Scripts", "python.exe"),
    join(__dirname, "../../../packages/agenda_nlu/src"),
    join(lab, "vosk-model-small-es-0.42"),
  );
}
it.runIf(lab)(
  "stops the Python process on lock with an unfinished stream",
  async () => {
    let read = false;
    const audio = new Readable({
      read() {
        if (read) return;
        read = true;
        this.push(Buffer.alloc(16));
        queueMicrotask(() => mobile.lock());
      },
    });
    const response = await transcribe(() => audio, localWorker());
    expect(read).toBe(true);
    expect(audio.destroyed).toBe(true);
    expect(response).toEqual({ status: "unavailable" });
  },
  20000,
);
it.runIf(lab)(
  "transcribes synthetic Spanish through the real Python WAV worker for review only",
  async () => {
    const script = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$voice=[System.Speech.Synthesis.SpeechSynthesizer]::new()
$pcm=[IO.MemoryStream]::new()
try {
 $spanish=@($voice.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq 'es' })
 if ($spanish.Count -eq 0) { throw 'Spanish SAPI voice required for synthetic STT' }
 $voice.SelectVoice($spanish[0].VoiceInfo.Name)
 $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
 $voice.SetOutputToAudioStream($pcm,$format)
 $voice.Speak('Consulta mis citas de mañana')
 $voice.SetOutputToNull()
 $pcm.WriteTo([Console]::OpenStandardOutput())
} finally { $pcm.Dispose();$voice.Dispose() }`;
    const { stdout: pcm } = await promisify(execFile)(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      {
        encoding: "buffer",
        windowsHide: true,
        timeout: 20000,
        maxBuffer: 1920000,
      },
    );
    const header = Buffer.from(
      "524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000",
      "hex",
    );
    header.writeUInt32LE(pcm.length + 36, 4);
    header.writeUInt32LE(pcm.length, 40);
    try {
      const frames = [header];
      for (let i = 0; i < pcm.length; i += 65536)
        frames.push(pcm.subarray(i, i + 65536));
      const worker = localWorker();
      const response = await transcribe(() => Readable.from(frames), worker);
      if (response.status !== "review_required")
        throw new Error("Expected speech for review");
      expect(response.text.toLowerCase()).toContain("citas");
      expect(stored).toHaveBeenCalledTimes(1);
    } finally {
      pcm.fill(0);
    }
  },
  40000,
);
