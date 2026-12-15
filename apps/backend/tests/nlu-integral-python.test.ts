import { afterAll, beforeAll, expect, it } from "vitest";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { PrismaClient } from "@prisma/client";
import { pythonTextInference } from "../src/nlu-python-worker.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import {
  createLocalVoiceAdapter,
  type VoiceLease,
} from "../src/voice-local-adapter.js";
import { VoiceReviewSession } from "../src/voice-review-session.js";
import { pythonWavTranscription } from "../src/stt-python-worker.js";

// Development artifacts are deliberately optional and never needed by CI.
const enabled = process.env.AGENDA_INTEGRAL_PYTHON_TEST === "1";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const python = join(root, ".venv", "Scripts", "python.exe");
const source = join(root, "packages", "agenda_nlu", "src");
let local: string;
let infer: ReturnType<typeof pythonTextInference>;

beforeAll(async () => {
  if (!enabled) return;
  local = await mkdtemp(join(tmpdir(), "agenda-integral-"));
  const modelRoot = join(local, "AgendaVirtual", "ML");
  const report = JSON.parse(
    await readFile(
      join(root, "docs/ml/EVIDENCIA-TITULOS-COLOQUIAL.json"),
      "utf8",
    ),
  );
  const components = report.results.specialist.components as Record<
    string,
    { directory: string; crf_directory: string }
  >;
  for (const [name, spec] of Object.entries(components)) {
    if (!/^subword-[a-f0-9]{16}$/.test(spec.directory))
      throw Error("Invalid component directory");
    const folder = name === "creation" ? "weak" : "frame-cycles";
    await mkdir(join(modelRoot, folder), { recursive: true });
    await cp(
      join(root, "ml/artifacts", folder, spec.directory),
      join(modelRoot, folder, spec.directory),
      { recursive: true },
    );
    if (!/^context-[a-f0-9]{16}-[a-z0-9-]+$/.test(spec.crf_directory))
      throw Error("Invalid CRF directory");
    await cp(
      join(root, "ml/artifacts", folder, spec.crf_directory),
      join(modelRoot, folder, spec.crf_directory),
      { recursive: true },
    );
  }
  infer = pythonTextInference(
    python,
    source,
    local,
    "experimental-integral-int8",
  );
}, 60000);
afterAll(async () => {
  if (local) await rm(local, { recursive: true, force: true });
});

function fixture() {
  const token = generateOpaqueToken(),
    actorId = randomUUID(),
    sessionId = randomUUID(),
    calendar = randomUUID();
  const controller = new AbortController(),
    clock = () => new Date("2028-01-01T00:00:00Z");
  const ticket = {
    actorId,
    sessionId,
    ownerId: actorId,
    linkRevision: null,
    deadline: Date.now() + 60000,
    signal: controller.signal,
    isCurrent: async () => true,
    jobId: randomUUID(),
    generation: 3n,
    executionToken: generateOpaqueToken(),
  };
  const state = { kind: "STT", writes: 0 };
  const tx = {
    calendar: { findUnique: async () => ({ id: calendar }) },
    async $queryRaw(strings: TemplateStringsArray) {
      const sql = strings.join("?");
      if (sql.includes("FROM auth_sessions")) return [{ id: sessionId }];
      if (sql.includes("UPDATE auth_sessions"))
        return [{ id: sessionId, user_id: actorId }];
      if (sql.includes("FROM calendars")) return [{ id: calendar }];
      if (sql.includes("FROM civil_appointments")) return [];
      if (
        sql.includes("FROM appointment_assignments") &&
        sql.includes("UNION ALL")
      )
        return [];
      if (sql.includes("FROM timed_appointments"))
        return [
          {
            id: randomUUID(),
            title: "📅 Revisión",
            version: 3,
            completion_revision: 0,
            starts_at: new Date("2028-04-01T16:00:00Z"),
            time_zone: "America/Guatemala",
          },
        ];
      throw Error("Unexpected fixture query");
    },
    async $executeRaw() {
      state.writes++;
      return 1;
    },
  };
  const db = {
    $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      for (const guard of [
        "j.id=c.active_job_id",
        "j.generation=c.generation",
        "j.status='RUNNING'",
        "j.kind=?",
        "s.revoked_at IS NULL",
        "j.execution_until>clock_timestamp()",
      ])
        expect(sql).toContain(guard);
      const expected = [
        ticket.jobId,
        3n,
        state.kind,
        digestOpaqueToken(ticket.executionToken),
        actorId,
        sessionId,
        actorId,
      ];
      return expected.every((v, i) => values[i] === v)
        ? [{ execution_until: new Date(ticket.deadline) }]
        : [];
    },
  } as unknown as PrismaClient;
  const lease: VoiceLease = async (kind, signal, execute) => {
    state.kind = kind;
    return signal.aborted ? { status: "unavailable" } : execute(ticket);
  };
  return { token, ticket, state, controller, lease, db, clock };
}
const options = { timeZone: "America/Guatemala", visibility: "PRIVATE" };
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

it.runIf(enabled)(
  "uses the real integral worker for text and enforces input and cancellation bounds",
  async () => {
    const controller = new AbortController();
    const execution = {
      deadline: Date.now() + 60000,
      signal: controller.signal,
      isCurrent: async () => true,
    };
    expect(
      await infer("Completa la cita «📅 Revisión»", execution),
    ).toMatchObject({
      status: "candidate",
      candidate: { intent: "COMPLETE_EVENT", title: "📅 Revisión" },
    });
    expect(await infer("x".repeat(513), execution)).toBeNull();
    expect(
      await infer("Completa la cita «📅 Revisión»", {
        ...execution,
        deadline: Date.now() - 1,
      }),
    ).toBeNull();
    controller.abort();
    expect(await infer("Completa la cita «📅 Revisión»", execution)).toBeNull();
    const active = new AbortController();
    const pending = infer("Completa la cita «📅 Revisión»", {
      ...execution,
      deadline: Date.now() + 60000,
      signal: active.signal,
    });
    setTimeout(() => active.abort(), 25);
    expect(await pending).toBeNull();
  },
  65000,
);

// The host must supply an isolated lab already constructed from the exact
// verified model and packages in EVIDENCIA-STT-SINTETICO.json. Audio is piped
// from Windows Speech directly into memory; no WAV file is created.
it
  .runIf(enabled && process.env.AGENDA_INTEGRAL_REAL_STT === "1")
  .each(["Microsoft Sabina Desktop", "Microsoft Raul"])(
  "reviews real synthetic STT from %s with the integral model",
  async (voice) => {
    const lab = process.env.AGENDA_STT_LAB;
    if (!lab || !resolve(lab).startsWith(resolve(tmpdir()) + "\\"))
      throw Error("An isolated temporary STT lab is required");
    const script = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$s=[System.Speech.Synthesis.SpeechSynthesizer]::new(); $pcm=[IO.MemoryStream]::new(); $wav=[IO.MemoryStream]::new(); $w=[IO.BinaryWriter]::new($wav)
try {
 $s.SelectVoice($env:AGENDA_SYNTH_VOICE)
 $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
 $s.SetOutputToAudioStream($pcm,$format); $s.Speak('completa la cita titulada revisión'); $s.SetOutputToNull(); $raw=$pcm.ToArray()
 $w.Write([Text.Encoding]::ASCII.GetBytes('RIFF')); $w.Write([int]($raw.Length+36)); $w.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt '))
 $w.Write([int]16); $w.Write([int16]1); $w.Write([int16]1); $w.Write([int]16000); $w.Write([int]32000); $w.Write([int16]2); $w.Write([int16]16)
 $w.Write([Text.Encoding]::ASCII.GetBytes('data')); $w.Write([int]$raw.Length); $w.Write($raw); $w.Flush(); $bytes=$wav.ToArray()
 [Console]::OpenStandardOutput().Write($bytes,0,$bytes.Length); [Array]::Clear($raw); [Array]::Clear($bytes)
} finally { $w.Dispose(); $pcm.Dispose(); $s.Dispose() }`;
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    const { stdout: wav } = await promisify(execFile)(
      "pwsh.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      {
        encoding: "buffer",
        maxBuffer: 2_000_000,
        timeout: 30000,
        windowsHide: true,
        env: { ...process.env, AGENDA_SYNTH_VOICE: voice },
      },
    );
    const { db, clock, ticket, token, state, lease } = fixture();
    const worker = pythonWavTranscription(
      join(lab, "venv/Scripts/python.exe"),
      source,
      join(lab, "vosk-model-small-es-0.42"),
    );
    const adapter = createLocalVoiceAdapter(
      new VoiceReviewSession(db, ticket, clock),
      token,
      lease,
      worker,
      infer,
    );
    const signal = new AbortController().signal;
    try {
      const configured = await adapter.configure(privacy, signal);
      if (configured.status !== "configured")
        throw Error("Privacy unavailable");
      const chunks = Array.from(
        { length: Math.ceil(wav.length / 65536) },
        (_, index) => wav.subarray(index * 65536, (index + 1) * 65536),
      );
      const transcript = await adapter.transcribe(
        () => Readable.from(chunks),
        signal,
        configured.revision,
      );
      if (transcript.status !== "review_required")
        throw Error("STT unavailable");
      expect(transcript.text.length).toBeGreaterThan(0);
      const review = await adapter.prepare(
        {
          revision: transcript.revision,
          text: "Completa la cita «📅 Revisión»",
          controls: [options],
        },
        signal,
      );
      expect(review).toMatchObject({
        status: "review",
        views: [{ action: "COMPLETE_EVENT", title: "📅 Revisión" }],
      });
      if (review.status !== "review") throw Error("Review unavailable");
      expect(
        await adapter.click(
          { action: "discard", proposalId: review.views[0].proposalId },
          signal,
        ),
      ).toEqual({ status: "discarded" });
      expect(state.writes).toBe(0);
    } finally {
      adapter.close();
      wav.fill(0);
    }
  },
  65000,
);

it.runIf(enabled)(
  "reviews an edited fake STT transcript with real NLU and discards without mutation",
  async () => {
    const { db, clock, ticket, token, state, lease } = fixture();
    const adapter = createLocalVoiceAdapter(
      new VoiceReviewSession(db, ticket, clock),
      token,
      lease,
      async () => ({
        status: "review_required",
        text: "completa la cita titulada revisión",
      }),
      infer,
    );
    const signal = new AbortController().signal;
    try {
      const configured = await adapter.configure(privacy, signal);
      if (configured.status !== "configured")
        throw Error("Privacy unavailable");
      const media = Readable.from([Buffer.from([1, 2])]);
      const transcript = await adapter.transcribe(
        () => media,
        signal,
        configured.revision,
      );
      if (transcript.status !== "review_required")
        throw Error("Transcript unavailable");
      expect(media.destroyed).toBe(true);
      const review = await adapter.prepare(
        {
          revision: transcript.revision,
          text: "Completa la cita «📅 Revisión»",
          controls: [options],
        },
        signal,
      );
      expect(review).toMatchObject({
        status: "review",
        views: [{ action: "COMPLETE_EVENT", title: "📅 Revisión" }],
      });
      if (review.status !== "review") throw Error("Review unavailable");
      expect(
        await adapter.click(
          { action: "discard", proposalId: review.views[0].proposalId },
          signal,
        ),
      ).toEqual({ status: "discarded" });
      expect(state.writes).toBe(0);
    } finally {
      adapter.close();
    }
  },
  65000,
);
