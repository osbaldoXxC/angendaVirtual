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
  readonly #scope: Scope;

  constructor(scope: Scope) {
    const { actorId, sessionId, ownerId, linkRevision } = scope;
    this.#scope = { actorId, sessionId, ownerId, linkRevision };
  }

  revoke() {
    ++this.#revision;
    this.#settings = undefined;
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
    const audio = openAudio();
    try {
      const response = await transcribe(audio, {
        deadline: job.deadline,
        signal: job.signal,
        isCurrent: async () =>
          (await job.isCurrent()) && privacyCurrent() === true,
      });
      if (
        !(await stillAuthorized(db, accessToken, job, clock)) ||
        privacyCurrent() !== true
      )
        return unavailable;
      return parseSttOutput(response);
    } finally {
      audio.destroy();
    }
  });
}
