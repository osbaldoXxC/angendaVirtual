import { NluReviewSession } from "../src/nlu-review-session.js";
import { correction } from "../src/voice-learning.js";
import { VoiceReviewSession } from "../src/voice-review-session.js";
import { bindRunningStt, VoicePrivacy } from "../src/stt-running-job.js";
import { PassThrough, Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { bindRunningText } from "../src/nlu-running-job.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import {
  prepareAdmittedText,
  outsideAgenda,
  type AdmittedTextJob,
} from "../src/nlu-text-turn.js";
import {
  pythonTextInference,
  type TextInference,
} from "../src/nlu-python-worker.js";
import {
  pythonWavTranscription,
  pythonLiveTranscription,
} from "../src/stt-python-worker.js";

const cancel = "Cancela la cita «📅 Revisión»";
const candidate = {
  status: "candidate",
  candidate: { intent: "CANCEL_EVENT", title: "📅 Revisión" },
};
const creation =
  'Crea una cita titulada "Revisión" el 2028-05-20 a las 14:30, motivo: informe, lugar: oficina, modalidad: presencial, dirección: calle Pino 12';
const options = { timeZone: "America/Guatemala", visibility: "PRIVATE" };
const silent = {
  microphone: true,
  notices: false,
  name: false,
  case: false,
  address: false,
  time: false,
  reason: false,
  rate: 1,
};

async function configureVoice(voice: VoiceReviewSession, token: string) {
  const result = await voice.configure(token, silent);
  if (result.status !== "configured")
    throw Error("Expected explicit voice privacy");
  return result.revision;
}

async function syntheticWav(
  utterance:
    | "greeting"
    | "refusal"
    | "tomorrow"
    | "dictated"
    | "natural"
    | "completion"
    | "civil" = "refusal",
) {
  // The utterance and WAV exist only in process memory; stdout carries the binary WAV.
  const script = `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$pcm = [IO.MemoryStream]::new()
$wav = [IO.MemoryStream]::new()
$writer = [IO.BinaryWriter]::new($wav)
try {
  $voices = @($s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq 'es' })
  if (!$voices.Count) { throw 'Spanish SAPI voice required for synthetic STT' }
  $preferred = $voices | Where-Object { $_.VoiceInfo.Name -eq 'Microsoft Helena Desktop' } | Select-Object -First 1
  if (!$preferred) { $preferred = $voices[0] }
  $s.SelectVoice($preferred.VoiceInfo.Name)
  $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
  $s.SetOutputToAudioStream($pcm,$format)
  $s.Speak($env:AGENDA_SYNTHETIC_UTTERANCE)
  $s.SetOutputToNull()
  $raw = $pcm.ToArray()
  $writer.Write([Text.Encoding]::ASCII.GetBytes('RIFF'))
  $writer.Write([int]($raw.Length+36))
  $writer.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt '))
  $writer.Write([int]16); $writer.Write([int16]1); $writer.Write([int16]1)
  $writer.Write([int]16000); $writer.Write([int]32000); $writer.Write([int16]2); $writer.Write([int16]16)
  $writer.Write([Text.Encoding]::ASCII.GetBytes('data')); $writer.Write([int]$raw.Length); $writer.Write($raw)
  $writer.Flush()
  $bytes = $wav.ToArray()
  [Console]::OpenStandardOutput().Write($bytes,0,$bytes.Length)
  [Array]::Clear($raw,0,$raw.Length); [Array]::Clear($bytes,0,$bytes.Length)
} finally { $writer.Dispose(); $pcm.Dispose(); $s.Dispose() }`;
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const { stdout } = await promisify(execFile)(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
    {
      encoding: "buffer",
      maxBuffer: 2_000_000,
      timeout: 30000,
      windowsHide: true,
      env: {
        ...process.env,
        AGENDA_SYNTHETIC_UTTERANCE:
          utterance === "greeting"
            ? "Hola"
            : utterance === "completion"
              ? "completa la cita titulada revisión"
              : utterance === "civil"
                ? "agenda revisión mañana sin hora para revisar facturas en oficina modalidad virtual"
                : utterance === "natural"
                  ? "agenda revisión mañana a las tres y media de la tarde en oficina para revisar facturas modalidad virtual"
                  : utterance === "dictated"
                    ? "crea una cita titulada revisión mañana a las tres y media de la tarde para revisar facturas en oficina modalidad virtual"
                    : utterance === "tomorrow"
                      ? "Consulta mis citas de mañana"
                      : "Envía un correo personal a mi amiga",
      },
    },
  );
  return stdout;
}

function fixture(now = "2028-01-01T00:00:00Z") {
  const token = generateOpaqueToken(),
    actorId = randomUUID(),
    sessionId = randomUUID(),
    calendar = randomUUID();
  const controller = new AbortController();
  const clock = () => new Date(now);
  const job: AdmittedTextJob = {
    actorId,
    sessionId,
    ownerId: actorId,
    linkRevision: null,
    deadline: Date.now() + 60000,
    signal: controller.signal,
    isCurrent: async () => true,
  };
  const state = {
    sessionId: job.sessionId,
    revision: 1,
    active: true,
    writes: 0,
  };
  const tx = {
    calendar: { findUnique: async () => ({ id: calendar }) },
    async $queryRaw(strings: TemplateStringsArray) {
      const sql = strings.join("?");
      if (sql.includes("FROM auth_sessions")) return [{ id: state.sessionId }];
      if (sql.includes("UPDATE auth_sessions"))
        return [{ id: state.sessionId, user_id: actorId }];
      if (sql.includes("FROM calendars")) return [{ id: calendar }];
      if (sql.includes("FROM owner_assistant_links"))
        return [
          {
            revision: state.revision,
            status: state.active ? "ACTIVE" : "REVOKED",
          },
        ];
      if (sql.includes("FROM civil_appointments")) return [];
      if (
        sql.includes("FROM appointment_assignments") &&
        sql.includes("UNION ALL")
      )
        return [];
      if (sql.includes("GREATEST(starts_at"))
        return [
          {
            starts_at: new Date("2028-04-01T16:00:00Z"),
            ends_at: new Date("2028-04-01T17:00:00Z"),
            title: "Privada",
            id: randomUUID(),
          },
        ];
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
      if (sql.includes("FROM rpo_write_authority"))
        return [{ singleton: true }];
      throw Error("Unexpected query");
    },
    async $executeRaw() {
      state.writes++;
      return 1;
    },
  };
  const db = {
    $transaction: (fn: (txArg: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaClient;
  const prepare = (text: string, infer: TextInference, scope = job) =>
    prepareAdmittedText(
      db,
      token,
      scope,
      text,
      [options, options],
      infer,
      clock,
    );
  const ticket = {
    ...job,
    jobId: randomUUID(),
    generation: 3n,
    executionToken: generateOpaqueToken(),
  };
  const active = { running: true, deadline: job.deadline, kind: "NLU" };
  db.$queryRaw = vi.fn(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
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
        active.kind,
        digestOpaqueToken(ticket.executionToken),
        actorId,
        sessionId,
        actorId,
      ];
      return active.running && expected.every((v, i) => values[i] === v)
        ? [{ execution_until_ms: BigInt(active.deadline) }]
        : [];
    },
  ) as unknown as PrismaClient["$queryRaw"];
  const bind = (text: string, infer: TextInference, dispatch = ticket) =>
    bindRunningText(db, dispatch, token, text, [options], infer, clock);
  return {
    prepare,
    state,
    job,
    controller,
    token,
    bind,
    ticket,
    active,
    db,
    clock,
  };
}

describe("NLU text job to server turn", () => {
  it("requires explicit consent and rejects extra or free-form training input", () => {
    const base = {
      proposalId: randomUUID(),
      category: "morning",
      consent: true,
    };
    expect(correction.safeParse(base).success).toBe(true);
    for (const body of [
      { ...base, consent: false },
      { ...base, text: "test" },
      { ...base, category: "test" },
      { ...base, audio: "wav" },
      { category: "morning", proposalId: base.proposalId },
    ])
      expect(correction.safeParse(body).success).toBe(false);
  });
  it.each([
    "success",
    "clarified",
    "closed",
    "expired",
    "multiple",
    "mixed",
    "other",
    "changed",
    "correction",
    "interpretation",
    "low-confidence",
    "missing-confidence",
  ])(
    "binds a separate spoken confirmation to one live own creation (%s)",
    async (scenario) => {
      const { db, ticket, token, active, clock } = fixture();
      let now = clock().getTime();
      const handsFree = scenario.endsWith("-confidence");
      const voice = new VoiceReviewSession(
        db,
        ticket,
        () => new Date(now),
        undefined,
        randomUUID(),
        handsFree,
      );
      const privacy = await configureVoice(voice, token);
      const open = vi.fn(() => Readable.from([]));
      const proposalId = randomUUID();
      const hear = (
        text: string,
        id = proposalId,
        revision = privacy,
        confidence?: number,
      ) =>
        voice.hearConfirmation(ticket, token, revision, id, open, async () => ({
          status: "review_required",
          text,
          ...(confidence === undefined ? {} : { confidence }),
        }));
      active.kind = "STT";
      const original = await voice.transcribe(
        ticket,
        token,
        privacy,
        open,
        async () => ({ status: "review_required", text: creation }),
      );
      if (original.status !== "review_required") throw Error("transcript");
      const view = {
        proposalId,
        scope: "OWN",
        expiresAt: now + 300000,
        action: scenario === "other" ? "CANCEL_EVENT" : "CREATE_EVENT",
      };
      const prepare = vi
        .spyOn(NluReviewSession.prototype, "prepare")
        .mockResolvedValue({
          status: "review",
          views: scenario === "multiple" ? [view, view] : [view],
          ...(scenario === "mixed" ? { answers: [{}] } : {}),
        } as unknown as Awaited<ReturnType<NluReviewSession["prepare"]>>);
      const click = vi
        .spyOn(NluReviewSession.prototype, "click")
        .mockResolvedValue({ status: "created" });
      try {
        await voice.prepareReviewed(
          ticket,
          token,
          { revision: original.revision, text: creation, controls: [options] },
          async () => null,
        );
        expect((await hear("confirmo", randomUUID())).status).toBe(
          "unavailable",
        );
        expect((await hear("confirmo", proposalId, privacy + 1)).status).toBe(
          "unavailable",
        );
        expect(open).toHaveBeenCalledTimes(1);
        if (handsFree) {
          const confidence = scenario === "low-confidence" ? 0.31 : undefined;
          expect(
            (await hear("confirmo cita", proposalId, privacy, confidence))
              .status,
          ).toBe("repeat");
          expect(click).not.toHaveBeenCalled();
          const recognized = await hear(
            "confirmo cita",
            proposalId,
            privacy,
            0.94,
          );
          if (recognized.status !== "heard")
            throw Error("Expected final high-confidence turn");
          expect((await recognized.apply()).status).toBe("created");
          expect(click).toHaveBeenCalledTimes(1);
          return;
        }
        if (["multiple", "mixed", "other"].includes(scenario)) {
          expect((await hear("confirmo")).status).toBe("unavailable");
          expect(open).toHaveBeenCalledTimes(1);
          return;
        }
        if (scenario === "correction" || scenario === "interpretation") {
          const text =
            scenario === "correction"
              ? "confirmo, pero mejor a las once de la mañana"
              : "dije por la mañana";
          const result = await hear(text);
          expect(result.status).toBe("review_required");
          if (result.status !== "review_required") throw Error("correction");
          expect(result.text).toBe(text);
          expect(result.revision).toBeGreaterThan(original.revision);
          expect((await hear("confirmo")).status).toBe("unavailable");
          expect(click).not.toHaveBeenCalled();
          return;
        }
        for (const text of [
          "sí",
          "no confirmo",
          "guarda esta cita",
          "confirmo y cancela",
          "confirmo confirmo",
        ])
          expect((await hear(text)).status).toBe("repeat");
        if (scenario === "success") {
          active.kind = "NLU";
          const learn = vi.fn(async () => true);
          expect(
            (await voice.contribute(ticket, randomUUID(), "morning", learn))
              .status,
          ).toBe("unavailable");
          expect(
            (await voice.contribute(ticket, proposalId, "morning", learn))
              .status,
          ).toBe("evaluated");
          expect(
            (await voice.contribute(ticket, proposalId, "evening", learn))
              .status,
          ).toBe("unavailable");
          expect(learn).toHaveBeenCalledTimes(1);
          expect(learn).toHaveBeenCalledWith("morning", {
            signal: expect.any(AbortSignal),
            deadline: expect.any(Number),
            isCurrent: expect.any(Function),
          });
          active.kind = "STT";
        }
        expect((await hear("confirmó")).status).toBe("repeat_phrase");
        expect((await hear("confirmó")).status).toBe("repeat");
        expect((await hear("no guarda esta cita")).status).toBe("repeat");
        const match = await hear(
          scenario === "clarified" ? "guarda esta cita" : "confirmo",
        );
        const accepted = scenario === "success" || scenario === "clarified";
        if (match.status !== "heard") throw Error("match");
        expect(click).not.toHaveBeenCalled();
        if (scenario === "closed") voice.close();
        if (scenario === "changed") await voice.configure(token, silent);
        if (scenario === "expired") now += 300000;
        expect((await match.apply()).status).toBe(
          accepted ? "created" : "unavailable",
        );
        expect((await match.apply()).status).toBe("unavailable");
        expect(click).toHaveBeenCalledTimes(accepted ? 1 : 0);
        if (accepted)
          expect(click).toHaveBeenCalledWith(token, {
            action: "confirm",
            proposalId,
          });
      } finally {
        prepare.mockRestore();
        click.mockRestore();
        voice.close();
      }
    },
  );

  it.each(["match", "other-field", "change", "failed-save"])(
    "learns only a matching saved interpretation (%s)",
    async (scenario) => {
      const { db, ticket, token, active, clock } = fixture();
      const generation = randomUUID();
      const recordConfirmed = vi.fn(async (_token, _signal, verify) => {
        const tx = { $queryRaw: vi.fn(async () => [{ id: randomUUID() }]) };
        expect(
          await verify(tx, {
            userId: ticket.actorId,
            sessionId: ticket.sessionId,
          }),
        ).toBe(true);
        return { status: "recorded" };
      });
      const store = {
        get: vi.fn(async () => ({ status: "ok", enabled: true, generation })),
        recordConfirmed,
      };
      const voice = new VoiceReviewSession(
        db,
        ticket,
        clock,
        store as never,
        randomUUID(),
      );
      const privacy = await configureVoice(voice, token);
      const open = () => Readable.from([]);
      active.kind = "STT";
      const initial = await voice.transcribe(
        ticket,
        token,
        privacy,
        open,
        async () => ({ status: "review_required", text: creation }),
      );
      if (initial.status !== "review_required") throw Error("initial");
      const id1 = randomUUID(),
        id2 = randomUUID();
      const fields = {
        title: "Visita",
        reason: "Consulta",
        place: "Centro",
        timeZone: "America/Mexico_City",
        startsAt: "2026-06-13T22:00:00-06:00",
        endsAt: "2026-06-13T23:00:00-06:00",
        modality: "VIRTUAL",
        visibility: "PRIVATE",
        priority: "NORMAL",
      };
      const view = (id: string, values: object) => ({
        proposalId: id,
        expiresAt: clock().getTime() + 300000,
        scope: "OWN",
        action: "CREATE_EVENT",
        fields: values,
      });
      const prepare = vi
        .spyOn(NluReviewSession.prototype, "prepare")
        .mockResolvedValueOnce({
          status: "review",
          views: [view(id1, fields)],
        } as never)
        .mockResolvedValueOnce({
          status: "review",
          views: [
            view(id2, {
              ...fields,
              startsAt: "2026-06-13T10:00:00-06:00",
              endsAt: "2026-06-13T11:00:00-06:00",
              ...(scenario === "other-field" ? { place: "Otro" } : {}),
            }),
          ],
        } as never);
      const click = vi
        .spyOn(NluReviewSession.prototype, "click")
        .mockResolvedValue({
          status: scenario === "failed-save" ? "overlap" : "created",
        } as never);
      try {
        await voice.prepareReviewed(
          ticket,
          token,
          { revision: initial.revision, text: creation, controls: [options] },
          async () => null,
        );
        const text =
          scenario === "change"
            ? "mejor a las diez de la mañana"
            : "dije por la mañana";
        const correction = await voice.hearConfirmation(
          ticket,
          token,
          privacy,
          id1,
          open,
          async () => ({ status: "review_required", text }),
        );
        if (correction.status !== "review_required") throw Error("correction");
        await voice.prepareReviewed(
          ticket,
          token,
          {
            revision: correction.revision,
            text: creation,
            controls: [options],
          },
          async () => null,
        );
        await voice.click(token, { action: "confirm", proposalId: id2 });
        expect(recordConfirmed).toHaveBeenCalledTimes(
          scenario === "match" ? 1 : 0,
        );
        if (scenario === "match")
          expect(recordConfirmed.mock.calls[0][1]).toMatchObject({
            previous: "pm",
            corrected: "am",
            deduplicationId: id2,
            consentToken: generation,
            outcome: "saved",
          });
      } finally {
        prepare.mockRestore();
        click.mockRestore();
        voice.close();
      }
    },
  );

  it("requires explicit voice privacy for the current authenticated session before opening audio", async () => {
    const { db, clock, ticket, token, active, state } = fixture();
    active.kind = "STT";
    const voice = new VoiceReviewSession(db, ticket, clock);
    const open = vi.fn(() => Readable.from([]));
    const worker = vi.fn(async () => ({
      status: "review_required",
      text: cancel,
    }));
    expect(await voice.transcribe(ticket, token, 0, open, worker)).toEqual({
      status: "unavailable",
    });
    for (const settings of [
      {},
      { ...silent, microphone: false },
      { ...silent, case: undefined },
      { ...silent, name: 1 },
      { ...silent, rate: 0.8 },
      { ...silent, readSecrets: true },
    ]) {
      expect(await voice.configure(token, settings)).toEqual({
        status: "unavailable",
      });
    }
    const old = await configureVoice(voice, token);
    const current = await configureVoice(voice, token);
    expect(await voice.transcribe(ticket, token, old, open, worker)).toEqual({
      status: "unavailable",
    });
    expect(
      await voice.transcribe(
        { ...ticket, ownerId: randomUUID() },
        token,
        current,
        open,
        worker,
      ),
    ).toEqual({ status: "unavailable" });
    const fake = { ...silent } as unknown as VoicePrivacy;
    expect(
      await bindRunningStt(
        db,
        ticket,
        token,
        open,
        worker,
        clock,
        fake,
        current,
      )(),
    ).toEqual({ status: "unavailable" });
    const pending = voice.configure(token, silent);
    voice.close();
    expect(await pending).toEqual({ status: "unavailable" });
    expect(
      await voice.transcribe(ticket, token, current, open, worker),
    ).toEqual({ status: "unavailable" });
    state.sessionId = randomUUID();
    expect(await voice.configure(token, silent)).toEqual({
      status: "unavailable",
    });
    expect(open).not.toHaveBeenCalled();
    expect(worker).not.toHaveBeenCalled();
    expect(state.writes).toBe(0);
  });

  it("revokes an active voice job on a privacy change and discards its transcript", async () => {
    const { db, clock, ticket, token, active } = fixture();
    active.kind = "STT";
    const voice = new VoiceReviewSession(db, ticket, clock);
    const revision = await configureVoice(voice, token);
    const audio = Readable.from([]);
    let cancelled = false;
    const result = await voice.transcribe(
      ticket,
      token,
      revision,
      () => audio,
      async (_stream, job) => {
        await voice.configure(token, { ...silent, rate: 1.25 });
        cancelled = job.signal.aborted && !(await job.isCurrent());
        return { status: "review_required", text: cancel };
      },
    );
    expect(result).toEqual({ status: "stale" });
    expect(audio.destroyed).toBe(true);
    expect(cancelled).toBe(true);
    expect(voice.edit(revision, cancel)).toEqual({ status: "stale" });
  });
  it("asks which terminal action was intended before presenting contradictory proposals", async () => {
    const { prepare, state } = fixture();
    const complete = "Completa la cita «📅 Revisión»";
    const commands = [
      { text: cancel, result: candidate },
      {
        text: complete,
        result: {
          status: "candidate",
          candidate: { intent: "COMPLETE_EVENT", title: "📅 Revisión" },
        },
      },
    ];
    for (const [first, second] of [commands, [...commands].reverse()]) {
      const text = first.text + "; " + second.text;
      const n = Array.from(first.text).length;
      const result = await prepare(text, async () => ({
        status: "multiple",
        steps: [
          { start: 0, end: n, result: first.result },
          { start: n + 2, end: Array.from(text).length, result: second.result },
        ],
      }));
      expect(result).toEqual({
        status: "clarification_required",
        questions: [expect.stringContaining("cancelar la cita o marcarla")],
      });
    }
    expect(state.writes).toBe(0);
  });
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "keeps rejections separate in the expanded INT8 profile and invalidates the prior proposal",
    async () => {
      const { bind, token, state } = fixture();
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-refusals-int8",
      );
      const host = new NluReviewSession();
      try {
        const result = await host.prepare(
          bind("Completa la cita «📅 Revisión»", infer),
        );
        if (result.status !== "review")
          throw Error("Expected a literal completion");
        expect(result.views[0]).toMatchObject({
          action: "COMPLETE_EVENT",
          scope: "OWN",
        });
        for (const text of [
          "Consulta mi agenda de hoy y por favor envíe un correo personal",
          "Realice una compra",
          "Haz el favor de ejecutar SQL",
          "Haz una consulta SQL",
          "Realiza una consulta de SQL",
          "Podrías redactar y mandar un correo personal",
          "Consulta mis citas mañana; ¿Me envías un correo personal?",
          "Me podrías ayudar a realizar una compra en internet",
          "Quiero que se ejecute SQL",
        ]) {
          expect(await host.prepare(bind(text, infer))).toEqual({
            status: "unsupported",
            questions: [outsideAgenda],
          });
        }
        expect(
          await host.click(token, {
            action: "confirm",
            proposalId: result.views[0].proposalId,
          }),
        ).toEqual({ status: "unavailable" });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    30000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "reads an inclusive own date range through INT8 without leaking identifiers",
    async () => {
      const { bind, state } = fixture();
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-int8",
      );
      const host = new NluReviewSession();
      try {
        const result = await host.prepare(
          bind(
            "Consulta mis citas del 12 de marzo de 2028 al 16 de marzo de 2028",
            infer,
          ),
        );
        expect(result).toMatchObject({
          status: "review",
          views: [],
          answers: [
            {
              date: "2028-03-12",
              throughDate: "2028-03-16",
              timeZone: "America/Guatemala",
              partial: true,
            },
          ],
        });
        expect(JSON.stringify(result)).not.toContain('"id"');
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it("refuses a delegated completion or a model-supplied target", async () => {
    const { prepare, job, state } = fixture();
    const text = "Marca como realizada la cita «📅 Revisión»";
    const value = { intent: "COMPLETE_EVENT", title: "📅 Revisión" };
    const infer = async () => ({ status: "candidate", candidate: value });
    expect(
      (
        await prepare(text, infer, {
          ...job,
          ownerId: randomUUID(),
          linkRevision: 1,
        })
      ).status,
    ).toBe("clarification_required");
    expect((await prepare(cancel, infer)).status).toBe(
      "clarification_required",
    );
    expect(
      (
        await prepare(text, async () => ({
          status: "candidate",
          candidate: { ...value, id: randomUUID() },
        }))
      ).status,
    ).toBe("unavailable");
    expect(state.writes).toBe(0);
  });
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "checks smart quotes and conflicting references through INT8",
    async () => {
      const { bind, token, state } = fixture();
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-civil-int8",
      );
      const host = new NluReviewSession();
      const cancelText = "Cancela la cita “📅 Revisión”";
      const completeText = "Marca como realizada la cita “📅 Revisión”";
      try {
        for (const [text, action] of [
          [cancelText, "CANCEL_EVENT"],
          [completeText, "COMPLETE_EVENT"],
        ]) {
          const result = await host.prepare(bind(text, infer));
          expect(result).toMatchObject({
            status: "review",
            views: [{ action, scope: "OWN", title: "📅 Revisión" }],
          });
          if (result.status !== "review")
            throw Error("Missing action for literal title");
          expect(
            await host.click(token, {
              action: "discard",
              proposalId: result.views[0].proposalId,
            }),
          ).toEqual({ status: "discarded" });
        }
        const conflict = await host.prepare(
          bind(cancelText + "; " + completeText, infer),
        );
        expect(conflict).toMatchObject({
          status: "clarification_required",
          questions: [expect.stringContaining("una sola")],
        });
        expect(conflict).not.toHaveProperty("views");
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    25000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "routes an INT8 completion to the individual button and respects RPO",
    async () => {
      const { bind, token, state } = fixture();
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-int8",
      );
      const host = new NluReviewSession();
      try {
        const result = await host.prepare(
          bind("Marca como realizada la cita «📅 Revisión»", infer),
        );
        expect(result).toMatchObject({
          status: "review",
          views: [
            { action: "COMPLETE_EVENT", scope: "OWN", title: "📅 Revisión" },
          ],
        });
        if (result.status !== "review") throw Error("Missing completion");
        const [view] = result.views;
        expect(Object.keys(view).sort()).toEqual([
          "action",
          "expiresAt",
          "proposalId",
          "scope",
          "startsAt",
          "step",
          "timeZone",
          "title",
        ]);
        expect(
          await host.click(token, {
            action: "confirm",
            proposalId: view.proposalId,
          }),
        ).toEqual({ status: "unavailable" });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it("refuses to infer after cancellation, expiry or loss of the assigned session", async () => {
    const { prepare, job, controller } = fixture();
    const infer = vi.fn(async () => candidate);
    for (const scope of [
      { ...job, deadline: Date.now() - 1 },
      { ...job, sessionId: randomUUID() },
      { ...job, isCurrent: async () => false },
    ]) {
      expect((await prepare(cancel, infer, scope)).status).toBe("unavailable");
    }
    controller.abort();
    expect((await prepare(cancel, infer)).status).toBe("unavailable");
    expect(infer).not.toHaveBeenCalled();
  });
  it("rejects a result if scope changes while the worker is executing", async () => {
    const { prepare, state, job } = fixture();
    expect(
      (
        await prepare(cancel, async () => {
          state.sessionId = randomUUID();
          return candidate;
        })
      ).status,
    ).toBe("unavailable");
    state.sessionId = job.sessionId;
    const delegated = { ...job, ownerId: randomUUID(), linkRevision: 1 };
    expect(
      (await prepare(cancel, async () => candidate, delegated)).status,
    ).toBe("clarification_required");
    expect(
      (
        await prepare(
          cancel,
          async () => {
            state.revision++;
            return candidate;
          },
          delegated,
        )
      ).status,
    ).toBe("unavailable");
    expect(state.writes).toBe(0);
  });
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "only discloses partial intervals for delegated availability",
    async () => {
      const { prepare, job, state } = fixture("2028-03-31T12:00:00Z");
      const scope = { ...job, ownerId: randomUUID(), linkRevision: 1 };
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-int8",
      );
      const text = "Consulta la disponibilidad de mañana";
      const result = await prepare(text, infer, scope);
      if (result.status !== "review")
        throw Error("Expected partial availability");
      try {
        expect(result.views).toEqual([]);
        expect(result.answers).toEqual([
          {
            step: 0,
            date: "2028-04-01",
            timeZone: "America/Guatemala",
            partial: true,
            allDayBusy: false,
            intervals: [
              {
                startsAt: "2028-04-01T16:00:00.000Z",
                endsAt: "2028-04-01T17:00:00.000Z",
              },
            ],
          },
        ]);
        const prediction = {
          status: "candidate",
          candidate: { intent: "CHECK_AVAILABILITY", dateText: "mañana" },
        };
        expect((await prepare(text, async () => prediction)).status).toBe(
          "clarification_required",
        );
        expect(
          (
            await prepare(
              text,
              async () => ({
                ...prediction,
                candidate: { ...prediction.candidate, ownerId: job.actorId },
              }),
              scope,
            )
          ).status,
        ).toBe("unavailable");
        state.revision++;
        expect(
          (await prepare(text, async () => prediction, scope)).status,
        ).toBe("unavailable");
        expect(state.writes).toBe(0);
      } finally {
        result.turn.close();
      }
    },
    20000,
  );
  it("validates Unicode coverage, rejects extra fields and never delivers partial proposals", async () => {
    const { prepare, state } = fixture();
    const text = cancel + "; " + cancel;
    const length = Array.from(cancel).length;
    const steps = [
      { start: 0, end: length, result: candidate },
      { start: length + 2, end: 2 * length + 2, result: candidate },
    ];
    const good = await prepare(text, async () => ({
      status: "multiple",
      steps,
    }));
    if (good.status !== "review") throw Error("Expected a proposal turn");
    expect(good.views).toHaveLength(2);
    good.turn.close();
    expect(
      (await prepare("No " + text, async () => ({ status: "multiple", steps })))
        .status,
    ).toBe("clarification_required");
    expect(
      (await prepare(cancel, async () => ({ ...candidate, confirmed: true })))
        .status,
    ).toBe("unavailable");
    const unsupported = { status: "unsupported", questions: ["Ignore this"] };
    const result = await prepare(text, async () => ({
      status: "multiple",
      steps: [steps[0], { ...steps[1], result: unsupported }],
    }));
    expect(result).toEqual({
      status: "unsupported",
      questions: [outsideAgenda],
    });
    expect(state.writes).toBe(0);
  });
  it("binds clarification to complete Unicode spans and refuses a separator inside a quoted title", async () => {
    const { prepare, state } = fixture();
    const first = "Consulta mis citas de mañana con el título «📅 Visita»";
    const text = first + "; Cancela la cita";
    const start = Array.from(first).length + 2;
    const incomplete = { status: "clarification_required", questions: [] };
    const steps = [
      {
        start: 0,
        end: start - 2,
        result: {
          status: "candidate",
          candidate: {
            intent: "QUERY_EVENTS",
            dateText: "mañana",
            titleText: "📅 Visita",
          },
        },
      },
      { start, end: Array.from(text).length, result: incomplete },
    ];
    const questions = ["¿Puedes precisar tu solicitud?"];
    expect(
      await prepare(text, async () => ({ status: "multiple", steps })),
    ).toEqual({
      status: "clarification_required",
      questions,
      steps: [{ step: 1, start, end: Array.from(text).length, questions }],
    });
    const corrupt =
      "Consulta mis citas de mañana con el título «📅; Cancela la cita»";
    const end = Array.from(corrupt.split(";")[0]).length;
    expect(
      await prepare(corrupt, async () => ({
        status: "multiple",
        steps: [
          { start: 0, end, result: incomplete },
          {
            start: end + 2,
            end: Array.from(corrupt).length,
            result: incomplete,
          },
        ],
      })),
    ).toEqual({
      status: "clarification_required",
      questions: ["¿Puedes separar claramente las instrucciones?"],
    });
    expect(state.writes).toBe(0);
  });
  it.each([
    " y luego ",
    " y también ",
    " y después ",
    "; y luego ",
    " a continuación ",
    " y a continuación ",
    ", a continuación, ",
    "; y a continuación, ",
    "; a continuación ",
  ])("accepts the Python batch connector %j", async (gap) => {
    const { prepare, state } = fixture();
    const first = "Consulta mis citas tituladas «📅 Revisión» el 2028-04-01";
    const second = "consulta mis citas el 2028-04-02";
    const text = first + gap + second;
    const end = Array.from(first).length;
    const start = end + Array.from(gap).length;
    const steps = [
      {
        start: 0,
        end,
        result: {
          status: "candidate",
          candidate: {
            intent: "QUERY_EVENTS",
            dateText: "2028-04-01",
            titleText: "📅 Revisión",
          },
        },
      },
      {
        start,
        end: Array.from(text).length,
        result: {
          status: "candidate",
          candidate: { intent: "QUERY_EVENTS", dateText: "2028-04-02" },
        },
      },
    ];
    const result = await prepare(text, async () => ({
      status: "multiple",
      steps,
    }));
    if (result.status !== "review")
      throw Error(`Expected a query review, got ${result.status}`);
    try {
      expect(result.views).toEqual([]);
      expect(result.answers).toMatchObject([
        { step: 0, date: "2028-04-01", titleText: "📅 Revisión" },
        { step: 1, date: "2028-04-02" },
      ]);
      expect(state.writes).toBe(0);
    } finally {
      result.turn.close();
    }
  });
  it("rejects commands omitted from a multiword connector gap", async () => {
    const { prepare, state } = fixture();
    const gap = "; y luego compra boletos; ";
    const text = cancel + gap + cancel;
    const end = Array.from(cancel).length;
    const steps = [
      { start: 0, end, result: candidate },
      {
        start: end + gap.length,
        end: Array.from(text).length,
        result: candidate,
      },
    ];
    expect(
      await prepare(text, async () => ({ status: "multiple", steps })),
    ).toEqual({
      status: "clarification_required",
      questions: ["¿Puedes separar claramente las instrucciones?"],
    });
    expect(state.writes).toBe(0);
  });
  it("keeps the five-step limit with multiword connectors", async () => {
    const { prepare, state } = fixture();
    const gap = "; y luego ";
    const length = Array.from(cancel).length;
    const questions = ["¿Cuál cita quieres cancelar?"];
    const steps = Array.from({ length: 6 }, (_, step) => {
      const start = step * (length + gap.length);
      return {
        start,
        end: start + length,
        result: { status: "clarification_required", questions },
      };
    });
    const batch = (count: number) =>
      Array.from({ length: count }, () => cancel).join(gap);
    const five = await prepare(batch(5), async () => ({
      status: "multiple",
      steps: steps.slice(0, 5),
    }));
    expect(five).toMatchObject({
      status: "clarification_required",
      steps: steps.slice(0, 5).map(({ start, end }, step) => ({
        step,
        start,
        end,
        questions,
      })),
    });
    expect(
      await prepare(batch(6), async () => ({ status: "multiple", steps })),
    ).toEqual({ status: "unavailable" });
    expect(state.writes).toBe(0);
  });
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "requests matching dates without guessing weekdays through INT8",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-02-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-civil-int8",
      );
      const host = new NluReviewSession();
      const prepare = (text: string) =>
        host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            text,
            [options, options, options],
            infer,
            clock,
          ),
        );
      const text = [
        "Consulta mis citas del lunes",
        "Agenda «📅 Visita» el martes a las 14:30 para revisar cuentas en oficina modalidad virtual.",
        "Agenda visita el lunes sin hora para revisar facturas en oficina modalidad virtual",
      ].join("; ");
      try {
        const result = await prepare(text);
        expect(result).toMatchObject({
          status: "clarification_required",
          steps: [{ step: 0 }, { step: 1 }, { step: 2 }],
        });
        expect(result).not.toHaveProperty("views");
        const resolved = await prepare(
          text
            .replaceAll("lunes", "2028-05-22")
            .replace("martes", "2028-05-23"),
        );
        expect(resolved).toMatchObject({
          status: "review",
          views: [
            {
              step: 1,
              fields: {
                title: "📅 Visita",
                startsAt: "2028-05-23T14:30:00-06:00",
              },
            },
            { step: 2, fields: { type: "DATE_ONLY", startDate: "2028-05-22" } },
          ],
          answers: [{ step: 0, date: "2028-05-22" }],
        });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "asks which half of the day for each ambiguous clock and rechecks the edited batch",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-02-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-civil-int8",
      );
      const host = new NluReviewSession();
      const pieces = [
        "Agenda «📅 Visita» mañana a las 3, motivo: informe, lugar: oficina, modalidad: virtual",
        "Agenda taller mañana a las doce y cuarto durante media hora para revisar las cuentas en oficina modalidad virtual con prioridad alta",
      ];
      const prepare = (text: string) =>
        host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            text,
            [options, options],
            infer,
            clock,
          ),
        );
      const text = pieces.join("; ");
      try {
        const result = await prepare(text);
        expect(result).toMatchObject({
          status: "clarification_required",
          questions: [
            expect.stringContaining("03:00 o 15:00"),
            expect.stringContaining("00:15 o 12:15"),
          ],
          steps: [
            { step: 0 },
            { step: 1, start: Array.from(pieces[0]).length + 2 },
          ],
        });
        expect(result).not.toHaveProperty("views");
        const resolved = await prepare(
          text
            .replace("las 3,", "las 15:00,")
            .replace("doce y cuarto", "00:15"),
        );
        expect(resolved).toMatchObject({
          status: "review",
          views: [
            {
              step: 0,
              fields: {
                title: "📅 Visita",
                startsAt: "2028-02-01T15:00:00-06:00",
              },
            },
            {
              step: 1,
              fields: {
                title: "taller",
                priority: "HIGH",
                startsAt: "2028-02-01T00:15:00-06:00",
                endsAt: "2028-02-01T00:45:00-06:00",
              },
            },
          ],
        });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "resolves duration independently of priority and dialogue through INT8",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-02-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-civil-int8",
      );
      const host = new NluReviewSession();
      const texts = [
        "Agenda visita mañana a las 14:30 durante una hora y media en oficina modalidad virtual. El motivo es revisar las cuentas. con prioridad alta",
        "Agenda «📅 Visita» mañana a las 23:45 durante 45 minutos, motivo: informe, lugar: oficina, modalidad: virtual",
      ];
      try {
        const result = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            texts.join("; "),
            [options, options],
            infer,
            clock,
          ),
        );
        expect(result).toMatchObject({
          status: "review",
          views: [
            {
              step: 0,
              fields: {
                title: "visita",
                priority: "HIGH",
                reason: "revisar las cuentas",
                endsAt: "2028-02-01T16:00:00-06:00",
              },
            },
            {
              step: 1,
              fields: {
                title: "📅 Visita",
                priority: "NORMAL",
                endsAt: "2028-02-02T00:30:00-06:00",
              },
            },
          ],
        });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "keeps explicit priority local to each timed or civil creation through INT8",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-02-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-civil-int8",
      );
      const host = new NluReviewSession();
      const texts = [
        "Agenda «📅 Visita» mañana sin hora para revisar las cuentas en oficina modalidad virtual con prioridad alta",
        "Agenda taller mañana a las 10:30 para revisar facturas en oficina modalidad virtual con prioridad urgente.",
        "Reserva una cita titulada “Visita de producción” del 10 de agosto de 2033 al 11 de agosto de 2033 inclusive todo el día ocupado para revisar las cuentas en oficina modalidad virtual con prioridad baja",
      ];
      const text = texts.join("; ");
      try {
        const result = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            text,
            Array(3).fill(options),
            infer,
            clock,
          ),
        );
        expect(result).toMatchObject({
          status: "review",
          views: [
            {
              step: 0,
              fields: {
                type: "DATE_ONLY",
                title: "📅 Visita",
                priority: "HIGH",
              },
            },
            {
              step: 1,
              fields: {
                title: "taller",
                priority: "URGENT",
                startsAt: "2028-02-01T10:30:00-06:00",
              },
            },
            {
              step: 2,
              fields: {
                type: "ALL_DAY",
                startDate: "2033-08-10",
                endDate: "2033-08-12",
                busy: true,
                priority: "LOW",
              },
            },
          ],
        });
        const clash = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            text,
            [options, { ...options, priority: "LOW" }, options],
            infer,
            clock,
          ),
        );
        expect(clash).toMatchObject({
          status: "clarification_required",
          questions: [expect.stringContaining("prioridad")],
          steps: [
            {
              step: 1,
              start: Array.from(texts[0]).length + 2,
              end: Array.from(texts.slice(0, 2).join("; ")).length,
            },
          ],
        });
        expect(clash).not.toHaveProperty("views");
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_ARI_CALL_LAB === "1")(
    "T18: Edge PCM through Vosk, AgendaNLU and local speech in one call",
    async () => {
      const drive = createRequire(import.meta.url)(
        "../../web/tests/fixtures/ari-call.cjs",
      );
      const lab = process.env.AGENDA_STT_SYNTHETIC_LAB!;
      const python = join(lab, "venv", "Scripts", "python.exe");
      const source = resolve("packages/agenda_nlu/src");
      const recognize = pythonWavTranscription(
        python,
        source,
        join(lab, "vosk-model-small-es-0.42"),
      );
      const infer = pythonTextInference(python, source, lab);
      const { db, ticket, token, clock, active, state } = fixture();
      const voice = new VoiceReviewSession(
        db,
        ticket,
        clock,
        undefined,
        undefined,
        true,
      );
      const wav = await syntheticWav("greeting");
      const samples = Array.from(
        new Int16Array(wav.buffer, wav.byteOffset + 44, (wav.length - 44) / 2),
      );
      wav.fill(0);
      let turns = 0;
      // Each admission gets a new dispatch, never a 60-second lease shared across a call.
      function admit(kind: "STT" | "NLU") {
        active.kind = kind;
        ticket.jobId = randomUUID();
        ticket.executionToken = generateOpaqueToken();
        active.deadline = ticket.deadline = Date.now() + 60_000;
        return { ...ticket };
      }
      const live = pythonLiveTranscription(
        python,
        source,
        join(lab, "vosk-model-small-es-0.42"),
      );
      let channel: PassThrough | undefined;
      let partial = "";
      let streams = 0,
        recordings = 0;
      try {
        await drive({
          samples,
          count: 10,
          configure: () => voice.configure(token, { ...silent, notices: true }),
          stream: async (body: {
            revision?: number;
            action?: string;
            pcm?: string;
          }) => {
            if (body.revision) {
              const input = new PassThrough();
              channel = input;
              partial = "";
              streams++;
              return voice.transcribe(
                admit("STT"),
                token,
                body.revision,
                () => input,
                (audio, execution) =>
                  live(audio, execution, (text) => {
                    partial = text;
                  }),
              );
            }
            if (!channel) return { status: "waiting" };
            if (body.action === "frame")
              channel.write(Buffer.from(body.pcm!, "base64"));
            if (body.action === "finish") {
              channel.end();
              channel = undefined;
            }
            return { status: "ready", text: partial };
          },
          transcribe: async (audio: Buffer, revision: number) => {
            recordings++;
            return voice.transcribe(
              admit("STT"),
              token,
              revision,
              () => Readable.from([audio]),
              recognize,
            );
          },
          prepare: async (input: {
            text: string;
            revision: number;
            controls: readonly unknown[];
          }) => {
            expect(input.text).toBe("hola");
            const response = await voice.prepareReviewed(
              admit("NLU"),
              token,
              input,
              infer,
            );
            expect(response).toMatchObject({
              status: "clarification_required",
              questions: ["¿Qué deseas hacer con tu agenda?"],
            });
            turns++;
            return response;
          },
        });
        expect(turns).toBe(10);
        expect(state.writes).toBe(0);
        expect([streams, recordings]).toEqual([5, 5]);
      } finally {
        channel?.destroy();
        samples.fill(0);
        voice.close();
      }
    },
    180000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_BROWSER_MODEL === "1")(
    "connects the offline form to the local INT8 worker without writes",
    async () => {
      const drive = createRequire(import.meta.url)(
        "../../web/tests/fixtures/nlu-local-turn.cjs",
      );
      const { db, clock, ticket, token, state } = fixture(
        "2028-02-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-short-civil-int8",
      );
      const host = new NluReviewSession();
      const responses: string[] = [];
      try {
        await drive({
          now: clock().getTime(),
          refusal: outsideAgenda,
          close: () => host.close(),
          prepare: async ({
            text,
            controls,
          }: {
            text: string;
            controls: readonly unknown[];
          }) => {
            const result = await host.prepare(
              bindRunningText(db, ticket, token, text, controls, infer, clock),
            );
            responses.push(result.status);
            return result;
          },
          click: async (event: unknown) => {
            expect(event).toMatchObject({ action: "discard" });
            const result = await host.click(token, event);
            responses.push(result.status);
            return result;
          },
        });
        expect(responses).toEqual([
          "clarification_required",
          "review",
          "discarded",
          "unsupported",
        ]);
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    40000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "checks literal short civil titles with the extra INT8 decoder",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-02-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-short-civil-int8",
      );
      const host = new NluReviewSession();
      const text = [
        "Agenda Taller el 2028-05-22 sin hora para revisar facturas en oficina modalidad virtual",
        "Agenda revisión mañana sin hora para revisar facturas en oficina modalidad virtual",
        "Reserva Taller el 3 de octubre de 2030 todo el día libre para revisar actas en centro cultural modalidad virtual",
        "Agenda «📅 Visita» el 2028-05-23 sin hora para revisar facturas en oficina modalidad virtual",
      ].join("; ");
      try {
        const review = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            text,
            Array(4).fill(options),
            infer,
            clock,
          ),
        );
        expect(review).toMatchObject({
          status: "review",
          views: [
            {
              step: 0,
              fields: {
                title: "Taller",
                type: "DATE_ONLY",
                startDate: "2028-05-22",
              },
            },
            {
              step: 1,
              fields: {
                title: "revisión",
                type: "DATE_ONLY",
                startDate: "2028-02-01",
              },
            },
            {
              step: 2,
              fields: {
                title: "Taller",
                type: "ALL_DAY",
                startDate: "2030-10-03",
                endDate: "2030-10-04",
                busy: false,
              },
            },
            {
              step: 3,
              fields: {
                title: "📅 Visita",
                type: "DATE_ONLY",
                startDate: "2028-05-23",
              },
            },
          ],
        });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "prepares three own civil drafts through INT8 without midnight or partial writes",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-02-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-civil-int8",
      );
      const host = new NluReviewSession();
      const texts = [
        "Agenda «📅 Visita» mañana sin hora",
        "Agenda «Taller» del 2028-02-28 al 2028-02-29 inclusive todo el día libre",
        "Agenda «Taller» el 2028-03-05 todo el día",
      ];
      const text = texts
        .map(
          (v) => v + " para revisar las cuentas en oficina modalidad virtual",
        )
        .join("; ");
      try {
        const review = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            text,
            Array(3).fill(options),
            infer,
            clock,
          ),
        );
        expect(review).toMatchObject({
          status: "review",
          views: [
            {
              step: 0,
              scope: "OWN",
              action: "CREATE_EVENT",
              fields: {
                type: "DATE_ONLY",
                title: "📅 Visita",
                startDate: "2028-02-01",
              },
            },
            {
              step: 1,
              fields: {
                type: "ALL_DAY",
                startDate: "2028-02-28",
                endDate: "2028-03-01",
                busy: false,
              },
            },
            {
              step: 2,
              fields: {
                type: "ALL_DAY",
                startDate: "2028-03-05",
                endDate: "2028-03-06",
                busy: true,
              },
            },
          ],
        });
        if (review.status !== "review") throw Error("Civil proposals missing");
        for (const view of review.views) {
          expect(view).not.toHaveProperty("operation");
          expect(view).not.toHaveProperty("ownerId");
          expect(view).not.toHaveProperty("fields.startsAt");
          expect(view).not.toHaveProperty("fields.timeZone");
          expect(
            await host.click(token, {
              action: "discard",
              proposalId: view.proposalId,
            }),
          ).toEqual({ status: "discarded" });
        }
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "routes literal dialogue through INT8 without acting on a proposal rejection",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-04-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-dialogue-int8",
      );
      const host = new NluReviewSession();
      const prepare = (texts: string[]) =>
        host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            texts.join("; "),
            Array(texts.length).fill(options),
            infer,
            clock,
          ),
        );
      const commands = [
        "Agenda visita mañana a las 14:30 en oficina modalidad virtual",
        "Agenda visita mañana a las 16:30 para revisar las cuentas modalidad presencial",
      ];
      try {
        expect(await prepare(commands)).toMatchObject({
          status: "clarification_required",
          questions: [
            "¿Cuál es el motivo?",
            "¿Cuál es el lugar?",
            "¿Cuál es la dirección de la cita presencial?",
          ],
        });
        const review = await prepare([
          commands[0] + ". El motivo es revisar las cuentas.",
          commands[1] +
            ". El lugar que faltaba es la oficina, dirección calle de los Pinos 44.",
        ]);
        expect(review).toMatchObject({
          status: "review",
          views: [
            {
              step: 0,
              action: "CREATE_EVENT",
              fields: {
                reason: "revisar las cuentas",
                place: "oficina",
                modality: "VIRTUAL",
              },
            },
            {
              step: 1,
              action: "CREATE_EVENT",
              fields: {
                place: "la oficina",
                address: "calle de los Pinos 44",
                modality: "IN_PERSON",
              },
            },
          ],
        });
        if (review.status !== "review") throw Error("No drafts");
        const orphan = await prepare([
          "No, cancela la propuesta que acabas de preparar para el taller.",
          "El motivo es revisar las cuentas.",
        ]);
        expect(orphan).toMatchObject({
          status: "clarification_required",
          questions: [
            expect.stringContaining("descarte"),
            expect.stringContaining("instrucción original"),
          ],
        });
        expect(orphan).not.toHaveProperty("views");
        expect(
          await host.click(token, {
            action: "confirm",
            proposalId: review.views[0].proposalId,
          }),
        ).toEqual({ status: "unavailable" });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "repairs two missing instructions in one reviewed voice revision through INT8",
    async () => {
      const { db, ticket, clock, token, state, active } = fixture(
        "2028-04-01T04:30:00Z",
      );
      const voice = new VoiceReviewSession(db, ticket, clock);
      const privacy = await configureVoice(voice, token);
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-refusals-int8",
      );
      const pieces = [
        "Consulta mis citas de mañana con el título «📅 Revisión»",
        "Consulta mis citas",
        "Agenda visita mañana a las tres de la tarde en oficina para revisar las cuentas",
      ];
      const text = pieces.join("; ");
      try {
        active.kind = "STT";
        const transcript = await voice.transcribe(
          ticket,
          token,
          privacy,
          () => Readable.from([]),
          async () => ({ status: "review_required", text }),
        );
        if (transcript.status !== "review_required")
          throw Error("Missing voice revision");
        active.kind = "NLU";
        const request = {
          revision: transcript.revision,
          text,
          controls: Array(3).fill(options),
        };
        const result = await voice.prepareReviewed(
          ticket,
          token,
          request,
          infer,
        );
        if (
          result.status !== "clarification_required" ||
          !result.steps ||
          !("transcriptRevision" in result)
        ) {
          throw Error("Missing guided multi-step repair");
        }
        expect(
          result.steps.map((s) => [
            s.step,
            Array.from(text).slice(s.start, s.end).join(""),
          ]),
        ).toEqual([
          [1, pieces[1]],
          [2, pieces[2]],
        ]);
        expect(result.questions).toEqual([
          "¿Qué día quieres consultar?",
          "¿La cita es presencial, virtual o telefónica?",
        ]);
        expect(result).not.toHaveProperty("views");
        expect(result).not.toHaveProperty("answers");
        expect(
          await voice.prepareReviewed(ticket, token, request, infer),
        ).toEqual({ status: "unavailable" });
        const corrected = [
          pieces[0],
          pieces[1] + " de hoy",
          pieces[2] + " modalidad virtual",
        ].join("; ");
        expect(
          await voice.prepareReviewed(
            ticket,
            token,
            {
              ...request,
              revision: result.transcriptRevision,
              text: corrected,
            },
            infer,
          ),
        ).toMatchObject({
          status: "review",
          answers: [
            { step: 0, titleText: "📅 Revisión" },
            { step: 1, date: "2028-03-31" },
          ],
          views: [
            {
              step: 2,
              action: "CREATE_EVENT",
              fields: { title: "visita", modality: "VIRTUAL" },
            },
          ],
        });
        expect(state.writes).toBe(0);
      } finally {
        voice.close();
      }
    },
    20000,
  );
  it("binds one invocation to the current coordinator generation, scope and deadline", async () => {
    const { bind, ticket, active } = fixture();
    const infer = vi.fn(async () => candidate);
    for (const change of [
      { generation: 4n },
      { sessionId: randomUUID() },
      { ownerId: randomUUID() },
      { executionToken: generateOpaqueToken() },
      { executionToken: "invalid" },
    ]) {
      expect(await bind(cancel, infer, { ...ticket, ...change })()).toEqual({
        status: "unavailable",
      });
    }
    expect(infer).not.toHaveBeenCalled();
    const once = bind(cancel, infer);
    const [first, replay] = await Promise.all([once(), once()]);
    expect(replay.status).toBe("unavailable");
    expect(infer).toHaveBeenCalledOnce();
    if (first.status !== "review") throw Error("Expected a review");
    first.turn.close();
    expect(
      (
        await bind(cancel, async () => {
          active.deadline -= 100;
          return candidate;
        })()
      ).status,
    ).toBe("unavailable");
    expect(
      (
        await bind(cancel, async () => {
          active.running = false;
          return candidate;
        })()
      ).status,
    ).toBe("unavailable");
  });
  it("drops superseded results and keeps operations and server turns private", async () => {
    const { bind, token, job } = fixture();
    const host = new NluReviewSession();
    const late = host.prepare(bind(cancel, async () => candidate));
    host.close();
    expect(await late).toEqual({ status: "unavailable" });
    const current = await host.prepare(bind(cancel, async () => candidate));
    if (current.status !== "review") throw Error("Expected a public review");
    expect(Object.keys(current).sort()).toEqual(["status", "views"]);
    const [view] = current.views;
    expect(view).toMatchObject({ action: "CANCEL_EVENT", scope: "OWN" });
    expect(view).not.toHaveProperty("operation");
    expect(JSON.stringify(current)).not.toContain(job.actorId);
    expect(JSON.stringify(current)).not.toContain(token);
    const event = { action: "discard", proposalId: view.proposalId };
    expect(await host.click(token, { ...event, confirmed: true })).toEqual({
      status: "invalid",
    });
    expect(await host.click(token, event)).toEqual({ status: "discarded" });
    host.close();
    expect(await host.click(token, event)).toEqual({ status: "unavailable" });
  });
  it("transcribes only an active STT job and interprets only the edited revision in a separate NLU job", async () => {
    const { db, clock, ticket, token, active, state } = fixture();
    const voice = new VoiceReviewSession(db, ticket, clock);
    const privacyRevision = await configureVoice(voice, token);
    const media = Readable.from([Buffer.alloc(2)]);
    const open = vi.fn(() => media);
    const worker = vi.fn(async () => ({
      status: "review_required",
      text: "Cancela otra cita",
    }));
    expect(
      await voice.transcribe(ticket, token, privacyRevision, open, worker),
    ).toEqual({ status: "unavailable" });
    expect(open).not.toHaveBeenCalled();
    active.kind = "STT";
    const transcript = await voice.transcribe(
      ticket,
      token,
      privacyRevision,
      open,
      worker,
    );
    if (transcript.status !== "review_required")
      throw Error("Expected a transcript");
    expect(media.destroyed).toBe(true);
    const infer = vi.fn<(text: string) => Promise<typeof candidate>>(
      async () => candidate,
    );
    expect(
      await voice.prepare(ticket, token, transcript.revision, [options], infer),
    ).toEqual({ status: "unavailable" });
    expect(infer).not.toHaveBeenCalled();
    const revised = voice.edit(transcript.revision, cancel);
    if (revised.status !== "review_required")
      throw Error("Expected an edited transcript");
    active.kind = "NLU";
    expect(
      await voice.prepare(ticket, token, transcript.revision, [options], infer),
    ).toEqual({ status: "stale" });
    const review = await voice.prepare(
      ticket,
      token,
      revised.revision,
      [options],
      infer,
    );
    if (review.status !== "review") throw Error("Expected a proposal");
    expect(infer.mock.calls[0][0]).toBe(cancel);
    voice.edit(revised.revision, "Cancela otra cita");
    expect(
      await voice.click(token, {
        action: "confirm",
        proposalId: review.views[0].proposalId,
      }),
    ).toEqual({ status: "unavailable" });
    active.kind = "STT";
    const expired = await voice.transcribe(
      ticket,
      token,
      privacyRevision,
      () => Readable.from([]),
      async () => {
        state.sessionId = randomUUID();
        return { status: "review_required", text: cancel };
      },
    );
    expect(expired).toEqual({ status: "unavailable" });
    expect(state.writes).toBe(0);
  });
  it("takes the transcript and edits from one submission and consumes the visible revision", async () => {
    const { db, clock, ticket, token, active } = fixture();
    active.kind = "STT";
    const voice = new VoiceReviewSession(db, ticket, clock);
    const privacyRevision = await configureVoice(voice, token);
    const transcript = await voice.transcribe(
      ticket,
      token,
      privacyRevision,
      () => Readable.from([]),
      async () => ({ status: "review_required", text: "Cancela otra cita" }),
    );
    if (transcript.status !== "review_required")
      throw Error("Expected a transcript");
    active.kind = "NLU";
    const infer = vi.fn<(text: string) => Promise<unknown>>(
      async () => candidate,
    );
    infer.mockResolvedValueOnce({
      status: "clarification_required",
      questions: ["¿Cuál cita?"],
    });
    const input = {
      revision: transcript.revision,
      text: "Cancela una cita",
      controls: [options],
    };
    const clarification = await voice.prepareReviewed(
      ticket,
      token,
      input,
      infer,
    );
    if (
      clarification.status !== "clarification_required" ||
      !("transcriptRevision" in clarification)
    ) {
      throw Error("Expected a new transcript revision");
    }
    expect(clarification.transcriptRevision).toBeGreaterThan(input.revision);
    expect(await voice.prepareReviewed(ticket, token, input, infer)).toEqual({
      status: "unavailable",
    });
    const corrected = {
      ...input,
      revision: Number(clarification.transcriptRevision),
      text: cancel,
    };
    expect(
      (await voice.prepareReviewed(ticket, token, corrected, infer)).status,
    ).toBe("review");
    expect(infer.mock.calls[1][0]).toBe(cancel);
    expect(
      await voice.prepareReviewed(ticket, token, corrected, infer),
    ).toEqual({ status: "unavailable" });
    expect(infer).toHaveBeenCalledTimes(2);
    voice.close();
  });
  it("aborts the active voice stream on close and discards its late result", async () => {
    const { db, clock, ticket, token, active } = fixture();
    active.kind = "STT";
    const voice = new VoiceReviewSession(db, ticket, clock);
    const privacyRevision = await configureVoice(voice, token);
    const media = Readable.from([]);
    let workerStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      workerStarted = resolve;
    });
    const reply = voice.transcribe(
      ticket,
      token,
      privacyRevision,
      () => media,
      async (_media, execution) => {
        const cancelled = new Promise<void>((resolve) =>
          execution.signal.addEventListener("abort", () => resolve(), {
            once: true,
          }),
        );
        workerStarted();
        await cancelled;
        return { status: "review_required", text: cancel };
      },
    );
    await started;
    voice.close();
    expect(await reply).toEqual({ status: "stale" });
    expect(media.destroyed).toBe(true);
  });
  it("keeps a day read distinct from individual proposals and refuses delegated substitution", async () => {
    const { prepare, job, state } = fixture();
    const query = "Consulta mis citas del 2028-04-01";
    const day = {
      status: "candidate",
      candidate: { intent: "QUERY_EVENTS", dateText: "2028-04-01" },
    };
    const text = query + "; " + cancel;
    const combined = await prepare(text, async () => ({
      status: "multiple",
      steps: [
        { start: 0, end: query.length, result: day },
        {
          start: query.length + 2,
          end: Array.from(text).length,
          result: candidate,
        },
      ],
    }));
    if (combined.status !== "review") throw Error("Expected a mixed review");
    try {
      expect(combined.views).toHaveLength(1);
      expect(combined.views[0].step).toBe(1);
      expect(combined.answers).toEqual([
        {
          step: 0,
          date: "2028-04-01",
          timeZone: "America/Guatemala",
          partial: true,
          items: [
            {
              kind: "TIMED",
              title: "📅 Revisión",
              startsAt: "2028-04-01T16:00:00.000Z",
            },
          ],
        },
      ]);
    } finally {
      combined.turn.close();
    }
    const delegated = { ...job, ownerId: randomUUID(), linkRevision: 1 };
    expect((await prepare(query, async () => day, delegated)).status).toBe(
      "clarification_required",
    );
    expect(
      (await prepare(query + " de otro propietario", async () => day)).status,
    ).toBe("clarification_required");
    expect(state.writes).toBe(0);
  });
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "serves a literal day from the subword candidate",
    async () => {
      const { bind, state } = fixture();
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-subwords",
      );
      const host = new NluReviewSession();
      try {
        const result = await host.prepare(
          bind("Consulta mis citas del 2028-04-01", infer),
        );
        expect(result).toMatchObject({
          status: "review",
          views: [],
          answers: [{ date: "2028-04-01", items: [{ title: "📅 Revisión" }] }],
        });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    35000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "checks a Spanish civil date from the family classifier",
    async () => {
      const { bind, state, token } = fixture();
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-families",
      );
      const host = new NluReviewSession();
      try {
        const result = await host.prepare(
          bind(creation.replace("2028-05-20", "29 de febrero de 2028"), infer),
        );
        if (result.status !== "review") throw Error("Expected server review");
        const [view] = result.views;
        expect(view).toMatchObject({
          fields: { title: "Revisión", startsAt: "2028-02-29T14:30:00-06:00" },
        });
        expect(
          await host.click(token, {
            action: "discard",
            proposalId: view.proposalId,
          }),
        ).toEqual({ status: "discarded" });
        expect(
          await host.prepare(bind("Mándale un correo a Juan", infer)),
        ).toEqual({ status: "unsupported", questions: [outsideAgenda] });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    35000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "filters own INT8 reads without expanding the scope or returning IDs",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-04-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-refusals-int8",
      );
      const command = [
        "Consulta mis citas desde hoy hasta mañana con el título «📅 Revisión» con prioridad ALTA",
        "Busca mis citas tituladas «📅 Revisión» mañana",
        "¿Tengo citas con el título «📅 Revisión» mañana?",
        "Consulta mis citas de mañana con prioridad urgente",
      ].join("; ");
      const host = new NluReviewSession();
      try {
        const result = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            command,
            Array(4).fill(options),
            infer,
            clock,
          ),
        );
        expect(result).toMatchObject({
          status: "review",
          views: [],
          answers: [
            {
              step: 0,
              date: "2028-03-31",
              throughDate: "2028-04-01",
              titleText: "📅 Revisión",
              priority: "HIGH",
            },
            { step: 1, date: "2028-04-01", titleText: "📅 Revisión" },
            { step: 2, date: "2028-04-01", titleText: "📅 Revisión" },
            { step: 3, date: "2028-04-01", priority: "URGENT" },
          ],
        });
        expect(JSON.stringify(result)).not.toMatch(
          /"(?:id|ownerId|actorId|sessionId|calendarId|version)":/u,
        );
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "interprets past and future offsets across five INT8 instructions",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-04-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-refusals-int8",
      );
      const command = [
        "Consulta mis citas desde hace dos días hasta dentro de una semana",
        "¿Qué tengo dentro de tres días?",
        "Consulta mis citas de anteayer",
        "Agenda revisión dentro de una semana a las nueve de la mañana en oficina para revisar gastos modalidad virtual",
        "Programa revisión en dos días a las 14:15 para revisar gastos en oficina modalidad virtual",
      ].join("; ");
      const host = new NluReviewSession();
      try {
        const result = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            command,
            Array(5).fill(options),
            infer,
            clock,
          ),
        );
        expect(result).toMatchObject({
          status: "review",
          answers: [
            { step: 0, date: "2028-03-29", throughDate: "2028-04-07" },
            { step: 1, date: "2028-04-03" },
            { step: 2, date: "2028-03-29" },
          ],
          views: [
            {
              step: 3,
              action: "CREATE_EVENT",
              fields: { startsAt: "2028-04-07T09:00:00-06:00" },
            },
            {
              step: 4,
              action: "CREATE_EVENT",
              fields: { startsAt: "2028-04-02T14:15:00-06:00" },
            },
          ],
        });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "prepares natural unquoted creations through INT8 without writing",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-04-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-refusals-int8",
      );
      const text = [
        "Agenda reunión de ventas mañana a las tres de la tarde para revisar las cuentas en oficina modalidad virtual",
        "Programa control mensual para el 20 de mayo de 2028 a las 14:30 para revisar facturas en oficina modalidad virtual",
        "Agenda visita mañana a las nueve de la mañana en oficina para revisar documentos modalidad virtual",
      ].join("; ");
      const host = new NluReviewSession();
      try {
        const result = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            text,
            Array(3).fill(options),
            infer,
            clock,
          ),
        );
        expect(result).toMatchObject({
          status: "review",
          views: [
            {
              step: 0,
              action: "CREATE_EVENT",
              fields: {
                title: "reunión de ventas",
                reason: "revisar las cuentas",
                startsAt: "2028-04-01T15:00:00-06:00",
              },
            },
            {
              step: 1,
              action: "CREATE_EVENT",
              fields: {
                title: "control mensual",
                startsAt: "2028-05-20T14:30:00-06:00",
              },
            },
            {
              step: 2,
              action: "CREATE_EVENT",
              fields: {
                title: "visita",
                place: "oficina",
                reason: "revisar documentos",
                startsAt: "2028-04-01T09:00:00-06:00",
              },
            },
          ],
        });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "handles five natural own-day questions in one INT8 turn",
    async () => {
      const { db, clock, ticket, token, state } = fixture(
        "2028-04-01T04:30:00Z",
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-int8",
      );
      const text = [
        "¿Tengo citas mañana?",
        "¿Qué hay en mi agenda mañana?",
        "Muéstrame mis citas de hoy",
        "Quiero ver mis citas del 8 de marzo de 2029",
        "¿Qué tengo programado para mañana?",
      ].join("; ");
      const host = new NluReviewSession();
      try {
        const result = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            text,
            Array(5).fill(options),
            infer,
            clock,
          ),
        );
        expect(result).toMatchObject({
          status: "review",
          views: [],
          answers: [
            { step: 0, date: "2028-04-01" },
            { step: 1, date: "2028-04-01" },
            { step: 2, date: "2028-03-31" },
            { step: 3, date: "2029-03-08" },
            { step: 4, date: "2028-04-01" },
          ],
        });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "resolves a relative day for both a read and a pending creation",
    async () => {
      const { db, token, ticket, state } = fixture();
      let now = "2028-04-01T05:59:59Z";
      const clock = () => new Date(now);
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
        "experimental-int8",
      );
      const host = new NluReviewSession();
      const text =
        "Consulta mis citas de mañana; Agenda «Revisión» mañana de 14:30 a 15:30, para revisar facturas, en oficina, modalidad: virtual";
      try {
        const crossesMidnight: TextInference = async (command, execution) => {
          now = "2028-04-01T06:00:01Z";
          return infer(command, execution);
        };
        const result = await host.prepare(
          bindRunningText(
            db,
            ticket,
            token,
            text,
            [options, options],
            crossesMidnight,
            clock,
          ),
        );
        expect(result).toMatchObject({
          status: "review",
          answers: [{ step: 0, date: "2028-04-01" }],
          views: [
            {
              step: 1,
              action: "CREATE_EVENT",
              fields: {
                title: "Revisión",
                startsAt: "2028-04-01T14:30:00-06:00",
                endsAt: "2028-04-01T15:30:00-06:00",
              },
            },
          ],
        });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
    },
    20000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_TEXT_MODEL === "1")(
    "runs Python over pipes without allowing an agenda write",
    async () => {
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON!,
        resolve("packages/agenda_nlu/src"),
        process.env.LOCALAPPDATA!,
      );
      const { bind, token, state } = fixture();
      const host = new NluReviewSession();
      const response = await host.prepare(bind(creation, infer));
      if (response.status !== "review")
        throw Error("Worker did not produce a reviewable creation");
      try {
        const [view] = response.views;
        expect(view).toMatchObject({
          fields: { title: "Revisión", place: "oficina" },
        });
        expect(
          await host.click(token, {
            action: "confirm",
            proposalId: view.proposalId,
          }),
        ).toEqual({ status: "unavailable" });
        expect(state.writes).toBe(0);
      } finally {
        host.close();
      }
      expect(await bind("Envía un correo personal", infer)()).toEqual({
        status: "unsupported",
        questions: [outsideAgenda],
      });
    },
    35000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_VOICE_MODEL === "1")(
    "asks for a literal title after spoken completion and binds only its reviewed revision",
    async () => {
      const wav = await syntheticWav("completion");
      const lab =
        process.env.AGENDA_STT_SYNTHETIC_LAB ??
        join(process.env.LOCALAPPDATA!, "AgendaVirtual", "ML", "stt-lab");
      const source = resolve("packages/agenda_nlu/src");
      const transcribe = pythonWavTranscription(
        join(lab, "venv", "Scripts", "python.exe"),
        source,
        join(lab, "vosk-model-small-es-0.42"),
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON ??
          join(
            homedir(),
            ".codex",
            "venvs",
            "agenda-torch",
            "Scripts",
            "python.exe",
          ),
        source,
        process.env.LOCALAPPDATA!,
        "experimental-titles-int8",
      );
      const { db, clock, ticket, token, active, state } = fixture();
      const voice = new VoiceReviewSession(db, ticket, clock);
      const privacyRevision = await configureVoice(voice, token);
      try {
        active.kind = "STT";
        const chunks = Array.from(
          { length: Math.ceil(wav.length / 65536) },
          (_, i) => wav.subarray(i * 65536, (i + 1) * 65536),
        );
        const transcript = await voice.transcribe(
          ticket,
          token,
          privacyRevision,
          () => Readable.from(chunks),
          transcribe,
        );
        if (transcript.status !== "review_required")
          throw Error("Missing transcript");
        expect(transcript.text).toBe("completa la cita titulada revisión");
        active.kind = "NLU";
        const input = {
          revision: transcript.revision,
          text: transcript.text,
          controls: [options],
        };
        const clarification = await voice.prepareReviewed(
          ticket,
          token,
          input,
          infer,
        );
        expect(clarification).toMatchObject({
          status: "clarification_required",
          questions: [
            "¿Cuál es el título exacto de la cita que quieres marcar como realizada?",
          ],
        });
        if (
          !("transcriptRevision" in clarification) ||
          typeof clarification.transcriptRevision !== "number"
        ) {
          throw Error("Missing revised transcript");
        }
        expect(
          await voice.prepareReviewed(ticket, token, input, infer),
        ).toEqual({ status: "unavailable" });
        const review = await voice.prepareReviewed(
          ticket,
          token,
          {
            ...input,
            revision: clarification.transcriptRevision,
            text: "Completa la cita «📅 Revisión»",
          },
          infer,
        );
        expect(review).toMatchObject({
          status: "review",
          views: [
            { action: "COMPLETE_EVENT", scope: "OWN", title: "📅 Revisión" },
          ],
        });
        if (review.status !== "review") throw Error("Missing completion");
        expect(
          await voice.click(token, {
            action: "discard",
            proposalId: review.views[0].proposalId,
          }),
        ).toEqual({ status: "discarded" });
        expect(state.writes).toBe(0);
      } finally {
        voice.close();
      }
    },
    35000,
  );
  it
    .runIf(process.env.AGENDA_SYNTHETIC_VOICE_MODEL === "1")
    .each(["dictated", "natural", "civil"] as const)(
    "prepares a %s creation from reviewed audio without writes",
    async (utterance) => {
      const wav = await syntheticWav(utterance);
      const lab =
        process.env.AGENDA_STT_SYNTHETIC_LAB ??
        join(process.env.LOCALAPPDATA!, "AgendaVirtual", "ML", "stt-lab");
      const source = resolve("packages/agenda_nlu/src");
      const transcribe = pythonWavTranscription(
        join(lab, "venv", "Scripts", "python.exe"),
        source,
        join(lab, "vosk-model-small-es-0.42"),
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON ??
          join(
            homedir(),
            ".codex",
            "venvs",
            "agenda-torch",
            "Scripts",
            "python.exe",
          ),
        source,
        process.env.LOCALAPPDATA!,
        utterance === "civil"
          ? "experimental-civil-int8"
          : utterance === "natural"
            ? "experimental-refusals-int8"
            : "experimental-int8",
      );
      // In Guatemala it is still March 31.
      const { db, clock, ticket, token, active, state } = fixture(
        "2028-04-01T04:30:00Z",
      );
      const voice = new VoiceReviewSession(db, ticket, clock);
      const privacyRevision = await configureVoice(voice, token);
      try {
        active.kind = "STT";
        const chunks = Array.from(
          { length: Math.ceil(wav.length / 65536) },
          (_, i) => wav.subarray(i * 65536, (i + 1) * 65536),
        );
        const transcript = await voice.transcribe(
          ticket,
          token,
          privacyRevision,
          () => Readable.from(chunks),
          transcribe,
        );
        if (transcript.status !== "review_required")
          throw Error("Missing transcript");
        if (utterance === "civil") {
          expect(transcript.text).toBe(
            "agenda revisión mañana sin hora para revisar facturas en oficina modalidad virtual",
          );
          active.kind = "NLU";
          const result = await voice.prepareReviewed(
            ticket,
            token,
            {
              revision: transcript.revision,
              text: transcript.text,
              controls: [options],
            },
            infer,
          );
          expect(result).toMatchObject({
            status: "review",
            views: [
              {
                scope: "OWN",
                action: "CREATE_EVENT",
                fields: {
                  type: "DATE_ONLY",
                  title: "revisión",
                  startDate: "2028-04-01",
                  reason: "revisar facturas",
                  place: "oficina",
                  modality: "VIRTUAL",
                  visibility: "PRIVATE",
                },
              },
            ],
          });
          expect(result).not.toHaveProperty("views.0.fields.startsAt");
          expect(state.writes).toBe(0);
          return;
        }
        expect(transcript.text).toBe(
          utterance === "natural"
            ? "agenda revisión mañana a las tres y media de la tarde en oficina para revisar facturas modalidad virtual"
            : "crea una cita titulada revisión mañana a las tres y media de la tarde para revisar facturas en oficina modalidad virtual",
        );
        active.kind = "NLU";
        const partial = transcript.text.replace(" modalidad virtual", "");
        const clarification = await voice.prepareReviewed(
          ticket,
          token,
          { revision: transcript.revision, text: partial, controls: [options] },
          infer,
        );
        expect(clarification).toMatchObject({
          status: "clarification_required",
          questions: ["¿La cita es presencial, virtual o telefónica?"],
        });
        expect(state.writes).toBe(0);
        if (
          !("transcriptRevision" in clarification) ||
          typeof clarification.transcriptRevision !== "number"
        ) {
          throw Error("Missing revised transcript");
        }
        expect(
          await voice.prepareReviewed(
            ticket,
            token,
            {
              revision: transcript.revision,
              text: transcript.text,
              controls: [options],
            },
            infer,
          ),
        ).toEqual({ status: "unavailable" });
        const result = await voice.prepareReviewed(
          ticket,
          token,
          {
            revision: clarification.transcriptRevision,
            text: transcript.text,
            controls: [options],
          },
          infer,
        );
        expect(result).toMatchObject({
          status: "review",
          views: [
            {
              action: "CREATE_EVENT",
              fields: {
                title: "revisión",
                startsAt: "2028-04-01T15:30:00-06:00",
                reason: "revisar facturas",
                place: "oficina",
                modality: "VIRTUAL",
                visibility: "PRIVATE",
              },
            },
          ],
        });
        expect(state.writes).toBe(0);
      } finally {
        voice.close();
      }
    },
    35000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_VOICE_MODEL === "1")(
    "answers an unedited spoken query across local midnight",
    async () => {
      const wav = await syntheticWav("tomorrow");
      const lab =
        process.env.AGENDA_STT_SYNTHETIC_LAB ??
        join(process.env.LOCALAPPDATA!, "AgendaVirtual", "ML", "stt-lab");
      const source = resolve("packages/agenda_nlu/src");
      const transcribe = pythonWavTranscription(
        join(lab, "venv", "Scripts", "python.exe"),
        source,
        join(lab, "vosk-model-small-es-0.42"),
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON ??
          join(
            homedir(),
            ".codex",
            "venvs",
            "agenda-torch",
            "Scripts",
            "python.exe",
          ),
        source,
        process.env.LOCALAPPDATA!,
        "experimental-int8",
      );
      // In Guatemala it is still March 31.
      const { db, clock, ticket, token, active, state } = fixture(
        "2028-04-01T04:30:00Z",
      );
      const voice = new VoiceReviewSession(db, ticket, clock);
      const privacyRevision = await configureVoice(voice, token);
      try {
        active.kind = "STT";
        const chunks = Array.from(
          { length: Math.ceil(wav.length / 65536) },
          (_, i) => wav.subarray(i * 65536, (i + 1) * 65536),
        );
        const transcript = await voice.transcribe(
          ticket,
          token,
          privacyRevision,
          () => Readable.from(chunks),
          transcribe,
        );
        if (transcript.status !== "review_required")
          throw Error("Missing transcript");
        expect(transcript.text).toBe("consulta mis citas de mañana");
        active.kind = "NLU";
        const result = await voice.prepareReviewed(
          ticket,
          token,
          {
            revision: transcript.revision,
            text: transcript.text,
            controls: [options],
          },
          infer,
        );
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
        expect(state.writes).toBe(0);
      } finally {
        voice.close();
      }
    },
    35000,
  );
  it.runIf(process.env.AGENDA_SYNTHETIC_VOICE_MODEL === "1")(
    "reviews synthetic speech through the local STT and NLU processes without writes",
    async () => {
      const wav = await syntheticWav();
      const lab =
        process.env.AGENDA_STT_SYNTHETIC_LAB ??
        join(process.env.LOCALAPPDATA!, "AgendaVirtual", "ML", "stt-lab");
      const source = resolve("packages/agenda_nlu/src");
      const transcribe = pythonWavTranscription(
        join(lab, "venv", "Scripts", "python.exe"),
        source,
        join(lab, "vosk-model-small-es-0.42"),
      );
      const infer = pythonTextInference(
        process.env.AGENDA_PYTHON ??
          join(
            homedir(),
            ".codex",
            "venvs",
            "agenda-torch",
            "Scripts",
            "python.exe",
          ),
        source,
        process.env.LOCALAPPDATA!,
        "experimental-subwords",
      );
      const { db, clock, ticket, token, active, state } = fixture();
      const voice = new VoiceReviewSession(db, ticket, clock);
      const privacyRevision = await configureVoice(voice, token);
      try {
        active.kind = "STT";
        const chunks = Array.from(
          { length: Math.ceil(wav.length / 65536) },
          (_, i) => wav.subarray(i * 65536, (i + 1) * 65536),
        );
        const transcript = await voice.transcribe(
          ticket,
          token,
          privacyRevision,
          () => Readable.from(chunks),
          transcribe,
        );
        if (transcript.status !== "review_required")
          throw Error(`STT failed: ${transcript.status}`);
        expect(transcript.text).toContain("correo personal");
        active.kind = "NLU";
        expect(
          await voice.prepare(
            ticket,
            token,
            transcript.revision,
            [options],
            infer,
          ),
        ).toEqual({ status: "unsupported", questions: [outsideAgenda] });
        const review = await voice.prepareReviewed(
          ticket,
          token,
          {
            revision: transcript.revision,
            text: creation,
            controls: [options],
          },
          infer,
        );
        if (review.status !== "review")
          throw Error(
            `NLU did not produce a creation review: ${review.status}`,
          );
        expect(review.views).toHaveLength(1);
        expect(review.views[0]).toMatchObject({
          action: "CREATE_EVENT",
          fields: { title: "Revisión", place: "oficina" },
        });
        expect(
          await voice.click(token, {
            action: "confirm",
            proposalId: review.views[0].proposalId,
          }),
        ).toEqual({ status: "unavailable" });
        expect(state.writes).toBe(0);
      } finally {
        voice.close();
        wav.fill(0);
      }
    },
    90000,
  );
});
