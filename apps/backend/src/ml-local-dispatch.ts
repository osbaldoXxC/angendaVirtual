import type { PrismaClient } from "@prisma/client";
import { bindRunningExecution, type Dispatch } from "./nlu-running-job.js";
import { authorizedScope, stillAuthorized } from "./nlu-text-turn.js";
import {
  executeTextCandidate,
  type TextAttempt,
} from "./nlu-execution-candidate.js";
import type { VoiceLease } from "./voice-local-adapter.js";

type Scope = Pick<
  Dispatch,
  "actorId" | "sessionId" | "ownerId" | "linkRevision"
>;
type Kind = "NLU" | "STT";
const unavailable = { status: "unavailable" } as const;

/** Experimental adapter: acquire must return a separately fenced coordinator
 * lease; finish must confirm worker cessation and release that exact lease.
 * A failed/ambiguous finish permanently stops this local dispatcher. */
export interface LocalLeaseCoordinator {
  acquire(
    kind: Kind,
    scope: Scope,
    signal: AbortSignal,
  ): Promise<Dispatch | null>;
  finish(dispatch: Dispatch): Promise<boolean>;
}

type Waiting = {
  actorId: string;
  start: () => Promise<void>;
  cancel: () => void;
};

/** Candidate round-robin by account, FIFO within an account. This in-process
 * queue is solely for controlled local evaluation; it cannot enforce global
 * limits across processes or replace the selected distributed coordinator.
 * Queued callbacks must not capture audio bytes, streams or transcripts: the
 * voice host supplies only a deferred opener and retains ingress ownership. */
export class MlLocalDispatch {
  readonly #waiting: Waiting[] = [];
  #active = false;
  #stopped = false;
  #lastActor?: string;

  constructor(
    private readonly db: PrismaClient,
    private readonly coordinator: LocalLeaseCoordinator,
    private readonly clock: () => Date,
  ) {}

  voiceLease(scope: Scope, token: string): VoiceLease {
    const selected = { ...scope };
    return (kind, signal, execute, dispose = () => {}) =>
      this.submit(
        selected,
        token,
        kind,
        signal,
        async (dispatch) => ({ status: "ok", value: await execute(dispatch) }),
        () => false,
        dispose,
      );
  }

  submit<T>(
    scope: Scope,
    token: string,
    kind: Kind,
    signal: AbortSignal,
    attempt: (dispatch: Dispatch) => Promise<TextAttempt<T>>,
    retryAllowed: (reason: string) => boolean,
    dispose: (value: T) => void,
  ): Promise<T | typeof unavailable> {
    const selected = { ...scope };
    if (
      this.#stopped ||
      signal.aborted ||
      this.#waiting.length >= 20 ||
      this.#waiting.filter((item) => item.actorId === selected.actorId)
        .length >= 5
    ) {
      return Promise.resolve(unavailable);
    }
    return new Promise((resolve) => {
      let queued = true;
      const waitDeadline = performance.now() + 60_000;
      const controller = new AbortController();
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
      };
      const cancel = () => {
        controller.abort();
        if (!queued) return;
        const index = this.#waiting.indexOf(entry);
        if (index >= 0) this.#waiting.splice(index, 1);
        queued = false;
        cleanup();
        resolve(unavailable);
      };
      const expire = () => {
        if (queued) {
          cancel();
          return;
        }
        // A timed-out acquire may still hand back a lease. Only start()
        // settling after coordinator cleanup can release the active slot.
        controller.abort();
        cleanup();
        resolve(unavailable);
      };
      const entry: Waiting = {
        actorId: selected.actorId,
        cancel,
        start: async () => {
          queued = false;
          if (signal.aborted || performance.now() >= waitDeadline) {
            expire();
            return;
          }
          let dispatch: Dispatch | null = null;
          let acquisitionCertain = false;
          let executionDeadline = 0;
          let result: T | typeof unavailable = unavailable;
          try {
            dispatch = await this.coordinator.acquire(
              kind,
              selected,
              controller.signal,
            );
            acquisitionCertain = true;
            clearTimeout(timer);
            if (performance.now() >= waitDeadline) expire();
            if (
              !dispatch ||
              controller.signal.aborted ||
              dispatch.actorId !== selected.actorId ||
              dispatch.sessionId !== selected.sessionId ||
              dispatch.ownerId !== selected.ownerId ||
              dispatch.linkRevision !== selected.linkRevision
            )
              return;
            const bound = {
              ...dispatch,
              signal: AbortSignal.any([dispatch.signal, controller.signal]),
            };
            const execute = bindRunningExecution(
              this.db,
              bound,
              kind,
              async (job) => {
                executionDeadline = job.deadline;
                const execution = {
                  ...job,
                  isCurrent: () =>
                    stillAuthorized(this.db, token, job, this.clock),
                };
                return executeTextCandidate(
                  execution,
                  (scoped) => attempt({ ...bound, signal: scoped.signal }),
                  retryAllowed,
                  dispose,
                );
              },
            );
            const outcome = await execute();
            if (outcome.status === "ok") result = outcome.value;
          } catch {
            /* fail closed */
          } finally {
            clearTimeout(timer);
            let finished = dispatch === null && acquisitionCertain;
            if (dispatch) {
              try {
                finished = await this.coordinator.finish(dispatch);
              } catch {
                finished = false;
              }
            }
            if (!finished) this.#stopped = true;
            if (result !== unavailable) {
              const stillEligible = () =>
                Date.now() < executionDeadline &&
                !controller.signal.aborted &&
                !signal.aborted &&
                !dispatch?.signal.aborted;
              let valid = false;
              try {
                valid =
                  finished &&
                  stillEligible() &&
                  (await authorizedScope(
                    this.db,
                    token,
                    selected,
                    this.clock,
                  )) &&
                  stillEligible();
              } catch {
                /* fail closed */
              }
              if (!valid) {
                try {
                  dispose(result as T);
                } catch {
                  /* discard is best effort */
                }
                result = unavailable;
              }
            }
            signal.removeEventListener("abort", cancel);
            resolve(result);
          }
        },
      };
      const timer = setTimeout(expire, 60_000);
      timer.unref();
      signal.addEventListener("abort", cancel, { once: true });
      this.#waiting.push(entry);
      if (signal.aborted) cancel();
      this.#pump();
    });
  }

  #pump() {
    if (this.#active) return;
    if (this.#stopped) {
      for (const entry of [...this.#waiting]) entry.cancel();
      return;
    }
    if (!this.#waiting.length) return;
    // Move the last actor behind all others while preserving order within each group.
    this.#waiting.sort(
      (left, right) =>
        Number(left.actorId === this.#lastActor) -
        Number(right.actorId === this.#lastActor),
    );
    const entry = this.#waiting.shift()!;
    this.#lastActor = entry.actorId;
    this.#active = true;
    void entry.start().finally(() => {
      this.#active = false;
      this.#pump();
    });
  }
}
