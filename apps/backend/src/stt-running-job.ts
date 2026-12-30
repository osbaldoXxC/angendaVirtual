import type { PrismaClient } from "@prisma/client";
import type { Readable } from "node:stream";
import { bindRunningExecution, type Dispatch } from "./nlu-running-job.js";
import { authorizedScope, stillAuthorized } from "./nlu-text-turn.js";
import { z } from "zod";
import { parseSttOutput, type WavTranscription } from "./stt-python-worker.js";

const unavailable = { status: "unavailable" } as const;
type Scope = Pick<
  Dispatch,
  "actorId" | "sessionId" | "ownerId" | "linkRevision"
>;

const preferences = z.strictObject({
  microphone: z.literal(true),
  notices: z.boolean(),
  name: z.boolean(),
  case: z.boolean(),
  address: z.boolean(),
  time: z.boolean(),
  reason: z.boolean(),
  rate: z.number().min(0.5).max(2).multipleOf(0.25),
});

/** Ephemeral and specific to one authenticated connection. No model controls
 * recording or receives privacy choices. Reconfiguration revokes prior grants. */
export class VoicePrivacy {
  #revision = 0;
  #settings?: z.infer<typeof preferences>;
  #lifetime = new AbortController();
  readonly #scope: Scope;

  constructor(scope: Scope) {
    const { actorId, sessionId, ownerId, linkRevision } = scope;
    this.#scope = { actorId, sessionId, ownerId, linkRevision };
  }

  revoke() {
    ++this.#revision;
    this.#settings = undefined;
    const previous = this.#lifetime;
    this.#lifetime = new AbortController();
    previous.abort();
  }

  get signal() {
    return this.#lifetime.signal;
  }

  async configure(
    db: PrismaClient,
    token: string,
    input: unknown,
    clock: () => Date,
  ) {
    this.revoke();
    const revision = this.#revision;
    try {
      const parsed = preferences.safeParse(input);
      if (
        !parsed.success ||
        !(await authorizedScope(db, token, this.#scope, clock)) ||
        revision !== this.#revision
      )
        return unavailable;
      this.#settings = parsed.data;
      return { status: "configured", revision } as const;
    } catch {
      return unavailable;
    }
  }

  static current(grant: VoicePrivacy, revision: number, job: Scope) {
    if (
      !(grant instanceof VoicePrivacy) ||
      !(#settings in grant) ||
      !grant.#settings ||
      grant.#revision !== revision
    )
      return false;
    const { actorId, sessionId, ownerId, linkRevision } = grant.#scope;
    return (
      job.actorId === actorId &&
      job.sessionId === sessionId &&
      job.ownerId === ownerId &&
      job.linkRevision === linkRevision
    );
  }
}

/** Open the RAM-backed stream only once the active STT lease and selected
 * account scope are verified. The caller owns any ingress before this point. */
export function bindRunningStt(
  db: PrismaClient,
  dispatch: Dispatch,
  accessToken: string,
  openAudio: () => Readable,
  transcribe: WavTranscription,
  clock: () => Date,
  grant: VoicePrivacy,
  revision: number,
) {
  return bindRunningExecution(db, dispatch, "STT", async (job) => {
    const privacyCurrent = () =>
      !job.signal.aborted && VoicePrivacy.current(grant, revision, job);
    if (
      !privacyCurrent() ||
      !(await stillAuthorized(db, accessToken, job, clock)) ||
      !privacyCurrent()
    )
      return unavailable;
    const remaining = job.deadline - Date.now();
    if (remaining <= 0 || remaining > 60_000) return unavailable;
    const expiry = new AbortController();
    const signal = AbortSignal.any([job.signal, grant.signal, expiry.signal]);
    const audio = openAudio();
    const stop = () => audio.destroy();
    const timer = setTimeout(() => expiry.abort(), remaining);
    timer.unref();
    signal.addEventListener("abort", stop, { once: true });
    try {
      // Opening the source can itself synchronously invalidate the grant.
      if (signal.aborted || !privacyCurrent()) return unavailable;
      const response = await transcribe(audio, {
        deadline: job.deadline,
        signal,
        isCurrent: async () =>
          !signal.aborted &&
          (await job.isCurrent()) &&
          !signal.aborted &&
          privacyCurrent(),
      });
      stop();
      if (
        signal.aborted ||
        !privacyCurrent() ||
        !(await stillAuthorized(db, accessToken, job, clock)) ||
        signal.aborted ||
        privacyCurrent() !== true
      )
        return unavailable;
      return parseSttOutput(response);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      stop();
    }
  });
}
