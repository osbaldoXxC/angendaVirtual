import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { readAvailability } from "../src/nlu-availability.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { MlLocalDispatch } from "../src/ml-local-dispatch.js";
import { createLocalNluSession } from "../src/nlu-local-session.js";
import { outsideAgenda } from "../src/nlu-text-turn.js";
import { pythonTextInference } from "../src/nlu-python-worker.js";
import { createLocalVoiceAdapter } from "../src/voice-local-adapter.js";
import { VoiceReviewSession } from "../src/voice-review-session.js";
import { NluReviewSession } from "../src/nlu-review-session.js";
import { pythonWavTranscription } from "../src/stt-python-worker.js";
import {
  voiceFixture as fixture,
  voiceOptions as options,
  voicePrivacy as privacy,
} from "./nlu-voice-fixture.js";

// Development artifacts are deliberately optional and never needed by CI.
const enabled = process.env.AGENDA_INTEGRAL_PYTHON_TEST === "1";
const clockEnabled = enabled && process.env.AGENDA_CLOCK_PYTHON_TEST === "1";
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
  if (clockEnabled) {
    const directory = "context-b15bcdcdbe398715-spanish-short-titles-v1";
    await cp(
      join(root, "ml/artifacts/frame-cycles", directory),
      join(modelRoot, "frame-cycles", directory),
      { recursive: true },
    );
  }
  infer = pythonTextInference(
    python,
    source,
    local,
    clockEnabled ? "experimental-clock-int8" : "experimental-integral-int8",
  );
}, 60000);
afterAll(async () => {
  if (local) await rm(local, { recursive: true, force: true });
});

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

it.runIf(enabled)(
  "uses a single scoped day reply with real INT8 and cannot replay it",
  async () => {
    const f = fixture();
    const session = createLocalNluSession({
      db: f.db,
      dispatcher: f.dispatcher,
      clock: f.clock,
      scope: f.ticket,
      token: f.token,
      expiresAt: f.clock().getTime() + 30_000,
      infer,
      transcribe: async () => ({ status: "unavailable" }),
    });
    const signal = new AbortController().signal;
    try {
      const prompt = await session.prepareText(
        "Consulta mis citas",
        [options],
        signal,
      );
      expect(prompt).toMatchObject({
        status: "clarification_required",
        contextRevision: expect.any(String),
      });
      if (!("contextRevision" in prompt)) throw Error("Missing context");
      const reply = () =>
        session.answerQueryDay(
          prompt.contextRevision,
          "mañana",
          [options],
          signal,
        );
      expect(await reply()).toMatchObject({
        status: "review",
        views: [],
        answers: [
          {
            date: "2028-04-01",
            items: [{ title: "📅 Revisión" }],
          },
        ],
      });
      expect(await reply()).toEqual({ status: "unavailable" });
      expect(f.state.writes).toBe(0);
    } finally {
      session.close();
    }
  },
  65000,
);

it.runIf(enabled)(
  "drops a real voice completion proposal when the NLU coordinator cannot finish its lease",
  async () => {
    const f = fixture();
    f.state.failFinish.add("NLU");
    let proposalId: string | undefined;
    let prematureClick: unknown;
    const original = NluReviewSession.prototype.prepare;
    const spy = vi
      .spyOn(NluReviewSession.prototype, "prepare")
      .mockImplementation(async function (this: NluReviewSession, run) {
        const result = await original.call(this, run);
        if (result.status === "review") {
          proposalId = result.views[0]?.proposalId;
          prematureClick = await session.clickVoice(
            { action: "discard", proposalId },
            signal,
          );
        }
        return result;
      });
    const session = createLocalNluSession({
      db: f.db,
      dispatcher: f.dispatcher,
      clock: f.clock,
      scope: f.ticket,
      token: f.token,
      expiresAt: f.clock().getTime() + 30_000,
      infer,
      transcribe: async () => ({
        status: "review_required",
        text: "transcripción ficticia",
      }),
    });
    const signal = new AbortController().signal;
    try {
      const consent = await session.configureVoice(privacy, signal);
      if (consent.status !== "configured") throw Error("Privacy unavailable");
      const transcript = await session.transcribeVoice(
        () => Readable.from([Buffer.from([1, 2])]),
        consent.revision,
        signal,
      );
      if (transcript.status !== "review_required")
        throw Error("STT unavailable");
      const text = "Completa la cita «📅 Revisión»";
      const delivered = await session.prepareVoice(
        {
          revision: transcript.revision,
          text,
          controls: [options],
        },
        signal,
      );
      expect(delivered).toEqual({ status: "unavailable" });
      expect(proposalId).toBeDefined();
      expect(prematureClick).toEqual({ status: "unavailable" });
      expect(
        await session.clickVoice({ action: "discard", proposalId }, signal),
      ).toEqual({ status: "unavailable" });
      expect(f.state.writes).toBe(0);
    } finally {
      spy.mockRestore();
      session.close();
    }
  },
  65000,
);

function sttLab() {
  const lab = process.env.AGENDA_STT_LAB;
  if (!lab || !resolve(lab).startsWith(resolve(tmpdir()) + "\\"))
    throw Error("An isolated temporary STT lab is required");
  return lab;
}

async function syntheticWav(voice: string, text: string): Promise<Buffer> {
  const script = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$s=[System.Speech.Synthesis.SpeechSynthesizer]::new(); $pcm=[IO.MemoryStream]::new(); $wav=[IO.MemoryStream]::new(); $w=[IO.BinaryWriter]::new($wav)
try {
 $s.SelectVoice($env:AGENDA_SYNTH_VOICE)
 $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
 $s.SetOutputToAudioStream($pcm,$format); $s.Speak($env:AGENDA_SYNTH_TEXT); $s.SetOutputToNull(); $raw=$pcm.ToArray()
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
      env: {
        ...process.env,
        AGENDA_SYNTH_VOICE: voice,
        AGENDA_SYNTH_TEXT: text,
      },
    },
  );
  return wav;
}

// The host must supply an isolated lab already constructed from the exact
// verified model and packages in EVIDENCIA-STT-SINTETICO.json. Audio is piped
// from Windows Speech directly into memory; no WAV file is created.
it
  .runIf(enabled && process.env.AGENDA_INTEGRAL_REAL_STT === "1")
  .each(["Microsoft Sabina Desktop", "Microsoft Raul"])(
  "reviews real synthetic STT from %s with the integral model",
  async (voice) => {
    const lab = sttLab();
    const wav = await syntheticWav(voice, "completa la cita titulada revisión");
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

it.runIf(enabled && process.env.AGENDA_INTEGRAL_REAL_STT === "1").each([
  {
    speech: "consulta mis citas de mañana",
    transcript: "consulta mis citas de mañana",
    query: true,
  },
  {
    speech: "envía un correo personal a mi amiga",
    transcript: "envía un correo personal a mi amiga",
    query: false,
  },
])(
  "processes unedited synthetic voice: $speech",
  async ({ speech, transcript: expected, query }) => {
    const lab = sttLab();
    const wav = await syntheticWav("Microsoft Sabina Desktop", speech);
    const { db, clock, ticket, token, state } = fixture();
    const scope = {
      actorId: ticket.actorId,
      sessionId: ticket.sessionId,
      ownerId: ticket.ownerId,
      linkRevision: null,
    };
    const kinds: string[] = [];
    const dispatcher = new MlLocalDispatch(
      db,
      {
        acquire: async (kind, selected, signal) => {
          kinds.push(kind);
          state.kind = kind;
          return { ...ticket, ...selected, signal };
        },
        finish: async () => true,
      },
      clock,
    );
    const session = createLocalNluSession({
      db,
      clock,
      scope,
      token,
      dispatcher,
      expiresAt: clock().getTime() + 30000,
      infer,
      transcribe: pythonWavTranscription(
        join(lab, "venv/Scripts/python.exe"),
        source,
        join(lab, "vosk-model-small-es-0.42"),
      ),
    });
    const signal = new AbortController().signal;
    try {
      const configured = await session.configureVoice(privacy, signal);
      if (configured.status !== "configured")
        throw Error("Privacy unavailable");
      const chunks = Array.from(
        { length: Math.ceil(wav.length / 65536) },
        (_, i) => wav.subarray(i * 65536, (i + 1) * 65536),
      );
      const transcript = await session.transcribeVoice(
        () => Readable.from(chunks),
        configured.revision,
        signal,
      );
      if (transcript.status !== "review_required")
        throw Error("STT unavailable");
      expect(transcript.text).toBe(expected);
      const result = await session.prepareVoice(
        {
          revision: transcript.revision,
          text: transcript.text,
          controls: [options],
        },
        signal,
      );
      if (query)
        expect(result).toMatchObject({
          status: "review",
          views: [],
          answers: [
            {
              date: "2028-04-01",
              timeZone: "America/Guatemala",
              items: [{ title: "📅 Revisión" }],
            },
          ],
        });
      else
        expect(result).toEqual({
          status: "unsupported",
          questions: [outsideAgenda],
        });
      expect(kinds).toEqual(["STT", "NLU"]);
      expect(state.writes).toBe(0);
    } finally {
      session.close();
      wav.fill(0);
    }
  },
  65000,
);

it.runIf(enabled)(
  "rejects mixed own reads and delegated availability without partial disclosure",
  async () => {
    const input = "Consulta mis citas hoy; revisa si estoy libre mañana";
    const signal = new AbortController().signal;
    const prediction = await infer(input, {
      deadline: Date.now() + 60_000,
      signal,
      isCurrent: async () => true,
    });
    expect(prediction).toMatchObject({
      status: "multiple",
      steps: [
        {
          result: {
            status: "candidate",
            candidate: { intent: "QUERY_EVENTS", dateText: "hoy" },
          },
        },
        {
          result: {
            status: "candidate",
            candidate: { intent: "CHECK_AVAILABILITY", dateText: "mañana" },
          },
        },
      ],
    });
    const f = fixture();
    const session = createLocalNluSession({
      db: f.db,
      dispatcher: f.dispatcher,
      clock: f.clock,
      scope: f.ticket,
      token: f.token,
      expiresAt: f.clock().getTime() + 30_000,
      infer,
      transcribe: async () => ({ status: "unavailable" }),
    });
    try {
      const result = await session.prepareText(
        input,
        [options, options],
        signal,
      );
      expect(result).toMatchObject({
        status: "clarification_required",
        questions: [expect.stringContaining("tus propias citas")],
      });
      expect(result).not.toHaveProperty("answers");
      expect(result).not.toHaveProperty("views");
      expect(f.state.writes).toBe(0);
    } finally {
      session.close();
    }
    const transaction = vi.fn();
    const db = { $transaction: transaction } as unknown as PrismaClient;
    expect(
      await readAvailability(
        db,
        f.token,
        {
          actorId: randomUUID(),
          ownerId: randomUUID(),
          sessionId: randomUUID(),
          linkRevision: 1,
        },
        "revisa si estoy libre mañana",
        { intent: "CHECK_AVAILABILITY", dateText: "mañana" },
        options,
        f.clock,
        f.clock().getTime(),
      ),
    ).toEqual({ status: "invalid" });
    expect(transaction).not.toHaveBeenCalled();
  },
  65000,
);

it.runIf(clockEnabled)(
  "reviews a dictated creation at seven in the morning with real INT8 without writing",
  async () => {
    const f = fixture();
    const session = createLocalNluSession({
      db: f.db,
      dispatcher: f.dispatcher,
      clock: f.clock,
      scope: f.ticket,
      token: f.token,
      expiresAt: f.clock().getTime() + 30_000,
      infer,
      transcribe: async () => ({ status: "unavailable" }),
    });
    try {
      const result = await session.prepareText(
        "Agenda taller de acuarela mañana a las siete en punto de la mañana para pintar en estudio modalidad virtual",
        [options],
        new AbortController().signal,
      );
      expect(result).toMatchObject({
        status: "review",
        views: [
          {
            action: "CREATE_EVENT",
            fields: {
              title: "taller de acuarela",
              startsAt: "2028-04-01T07:00:00-06:00",
              timeZone: "America/Guatemala",
              reason: "pintar",
              place: "estudio",
              modality: "VIRTUAL",
            },
          },
        ],
      });
      expect(f.state.writes).toBe(0);
    } finally {
      session.close();
    }
  },
  65000,
);

it.runIf(clockEnabled)(
  "requires clarification for an imprecise morning clock without a proposal",
  async () => {
    const f = fixture();
    const session = createLocalNluSession({
      db: f.db,
      dispatcher: f.dispatcher,
      clock: f.clock,
      scope: f.ticket,
      token: f.token,
      expiresAt: f.clock().getTime() + 30_000,
      infer,
      transcribe: async () => ({ status: "unavailable" }),
    });
    try {
      const result = await session.prepareText(
        "Agenda una visita al planetario mañana a las 7 en punto de la mañana.",
        [options],
        new AbortController().signal,
      );
      expect(result).toMatchObject({ status: "clarification_required" });
      expect(result).not.toHaveProperty("views");
      expect(result).not.toHaveProperty("answers");
      expect(f.state.writes).toBe(0);
    } finally {
      session.close();
    }
  },
  65000,
);
