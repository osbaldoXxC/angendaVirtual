import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import {
  currentExecution,
  type NluExecution,
  type TextInference,
} from "./nlu-python-worker.js";
import { readAvailability } from "./nlu-availability.js";
import { ownQueryCandidate, readOwnedDay } from "./nlu-owned-day.js";
import { NluProposalTurn } from "./nlu-proposal-turn.js";
import { priorityConflict } from "./nlu-creation-priority.js";

export const outsideAgenda =
  "No tengo autorización para realizar esa acción y no fui desarrollado para esa función";
const message = z.strictObject({
  status: z.enum([
    "unsupported",
    "split_required",
    "clarification_required",
    "unavailable",
  ]),
  questions: z.array(z.string().trim().min(1).max(512)).max(16),
});
const candidate = z.strictObject({
  status: z.literal("candidate"),
  candidate: z.union([
    z.strictObject({
      intent: z.literal("CREATE_EVENT"),
      entities: z.array(z.unknown()).max(38),
    }),
    z.strictObject({
      intent: z.literal("CHECK_AVAILABILITY"),
      dateText: z.string().min(1).max(40),
    }),
    ownQueryCandidate,
    z.strictObject({
      intent: z.literal("CANCEL_EVENT"),
      title: z.string().min(1).max(512),
    }),
    z.strictObject({
      intent: z.literal("COMPLETE_EVENT"),
      title: z.string().min(1).max(512),
    }),
  ]),
});
const item = z.union([message, candidate]);
const prediction = z.union([
  item,
  z.strictObject({
    status: z.literal("multiple"),
    steps: z
      .array(
        z.strictObject({
          start: z.int().nonnegative(),
          end: z.int().positive(),
          result: item,
        }),
      )
      .min(2)
      .max(5),
  }),
]);
// Match the connector text consumed by Python's _BOUNDARY, without the next command.
const separator =
  /^(?:;\s*(?:(?:y(?:\s+(?:luego|después|también|a\s+continuaci[oó]n))?|luego|después|a\s+continuaci[oó]n)\s*,?\s+)?|,?\s*(?:y(?:\s+(?:luego|después|también|a\s+continuaci[oó]n))?\s*,?\s+|(?:luego|después)(?:\s+de\s+eso)?\s*,?\s+|a\s+continuaci[oó]n\s*,?\s+))$/iu;
const unavailable = { status: "unavailable" } as const;
type IncompleteStep = {
  step: number;
  start: number;
  end: number;
  questions: string[];
};
const question = (questions: string[], steps?: IncompleteStep[]) =>
  ({
    status: "clarification_required",
    questions,
    ...(steps ? { steps } : {}),
  }) as const;

/** Only the coordinator supplies this context, never the model or HTTP body. */
export interface AdmittedTextJob extends NluExecution {
  readonly actorId: string;
  readonly sessionId: string;
  readonly ownerId: string;
  readonly linkRevision: number | null;
}

export async function authorizedScope(
  db: PrismaClient,
  token: unknown,
  job: Pick<
    AdmittedTextJob,
    "actorId" | "sessionId" | "ownerId" | "linkRevision"
  >,
  clock: () => Date,
) {
  return db.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (
      !actor ||
      actor.userId !== job.actorId ||
      actor.sessionId !== job.sessionId
    )
      return false;
    if (actor.userId === job.ownerId) return job.linkRevision === null;
    const [link] = await tx.$queryRaw<
      Array<{ revision: number; status: string }>
    >`
      SELECT revision, status::text AS status FROM owner_assistant_links
        WHERE assistant_id = ${actor.userId}::uuid AND owner_id = ${job.ownerId}::uuid FOR SHARE
    `;
    return link?.status === "ACTIVE" && link.revision === job.linkRevision;
  });
}

export async function stillAuthorized(
  db: PrismaClient,
  token: unknown,
  job: AdmittedTextJob,
  clock: () => Date,
) {
  return (
    (await currentExecution(job)) &&
    (await authorizedScope(db, token, job, clock)) &&
    (await currentExecution(job))
  );
}

function segments(text: string, result: z.infer<typeof prediction>) {
  const chars = Array.from(text);
  if (result.status !== "multiple")
    return [{ text, result, start: 0, end: chars.length }];
  let cursor = 0;
  const ordered = [];
  for (const step of result.steps) {
    if (
      step.start < cursor ||
      step.end > chars.length ||
      step.end <= step.start
    )
      return null;
    const gap = chars.slice(cursor, step.start).join("");
    if (cursor === 0 ? !!gap.trim() : !separator.test(gap.trimStart()))
      return null;
    const part = chars.slice(step.start, step.end).join("");
    if (
      !part.trim() ||
      /["«»“”;]/u.test(
        part.replace(/"[^"«»“”]*"|«[^"«»“”]*»|“[^"«»“”]*”/gu, ""),
      )
    )
      return null;
    ordered.push({
      text: part,
      result: step.result,
      start: step.start,
      end: step.end,
    });
    cursor = step.end;
  }
  return chars.slice(cursor).join("").trim() ? null : ordered;
}

function validTurnInput(text: string, controls: readonly unknown[]) {
  return (
    typeof text === "string" &&
    text.length <= 1024 &&
    Array.from(text).length <= 512 &&
    !!text.trim() &&
    !/[\r\n]/.test(text) &&
    Array.isArray(controls) &&
    controls.length <= 5
  );
}

/** No dispatch or confirmation. Return the private turn only to the host.
 * It must drop the turn on invalidation and send only views to the client. */
async function interpretAdmittedText(
  db: PrismaClient,
  token: unknown,
  job: AdmittedTextJob,
  text: string,
  controls: readonly unknown[],
  infer: TextInference,
  clock: () => Date,
) {
  if (!validTurnInput(text, controls))
    return question(["¿Puedes precisar las instrucciones de agenda?"]);
  const turn = new NluProposalTurn(db, clock);
  let delivered = false;
  try {
    const options = structuredClone(controls);
    if (!(await stillAuthorized(db, token, job, clock))) return unavailable;
    // All relative mentions in one turn refer to the same local day, even
    // if the worker crosses midnight. Authorization and expiry use live time.
    const referenceMs = clock().getTime();
    if (!Number.isFinite(referenceMs)) return unavailable;
    const parsed = prediction.safeParse(await infer(text, job));
    if (!parsed.success || !(await stillAuthorized(db, token, job, clock)))
      return unavailable;
    const steps = segments(text, parsed.data);
    if (!steps)
      return question(["¿Puedes separar claramente las instrucciones?"]);
    if (steps.some((s) => s.result.status === "unsupported"))
      return { status: "unsupported", questions: [outsideAgenda] } as const;
    if (steps.some((s) => s.result.status === "unavailable"))
      return unavailable;
    if (steps.some((s) => s.result.status === "split_required")) {
      return {
        status: "split_required",
        questions: [
          "Divide el mensaje en grupos de hasta cinco instrucciones.",
        ],
      } as const;
    }
    const missing = steps.flatMap(
      ({ result, start, end, text: part }, step) => {
        if (result.status === "clarification_required") {
          return [
            {
              step,
              start,
              end,
              questions: result.questions.length
                ? result.questions
                : ["¿Puedes precisar tu solicitud?"],
            },
          ];
        }
        if (
          result.status === "candidate" &&
          result.candidate.intent === "CREATE_EVENT" &&
          priorityConflict(part, options[step])
        ) {
          return [
            {
              step,
              start,
              end,
              questions: [
                "La prioridad elegida y la indicada en la instrucción difieren. ¿Cuál quieres usar?",
              ],
            },
          ];
        }
        return [];
      },
    );
    if (missing.length) {
      // Only return spans of the original incomplete instructions. Never
      // expose partial reads, draft IDs or proposed operations during repair.
      return question(
        missing.flatMap((part) => part.questions),
        steps.length === 1 ? undefined : missing,
      );
    }
    // Two terminal state changes on one literal reference are not independent.
    // Ask before resolving appointments, so a conflict cannot expose a partial turn.
    const terminal = new Map<string, "CANCEL_EVENT" | "COMPLETE_EVENT">();
    for (const { result } of steps) {
      if (result.status !== "candidate") continue;
      const value = result.candidate;
      if (value.intent !== "CANCEL_EVENT" && value.intent !== "COMPLETE_EVENT")
        continue;
      const title = value.title.normalize("NFC");
      const prior = terminal.get(title);
      if (prior && prior !== value.intent) {
        return question([
          "¿Quieres cancelar la cita o marcarla como realizada? Indica una sola de las dos acciones para esa cita.",
        ]);
      }
      terminal.set(title, value.intent);
    }
    const views = [];
    const answers = [];
    for (const [index, step] of steps.entries()) {
      if (step.result.status !== "candidate" || !(await currentExecution(job)))
        return unavailable;
      const value = step.result.candidate;
      if (value.intent === "CHECK_AVAILABILITY") {
        if (job.actorId === job.ownerId) {
          return question([
            "Para ver tus propias citas, indica el día con una frase como «Consulta mis citas de mañana».",
          ]);
        }
        const { actorId, ownerId, sessionId, linkRevision } = job;
        const answer = await readAvailability(
          db,
          token,
          { actorId, ownerId, sessionId, linkRevision },
          step.text,
          value,
          options[index],
          clock,
          referenceMs,
        );
        if (answer.status === "unavailable") return unavailable;
        if (answer.status !== "ok")
          return question([
            "Indica una fecha válida y la zona horaria de la consulta.",
          ]);
        answers.push({
          step: index,
          date: answer.date,
          timeZone: answer.timeZone,
          partial: true as const,
          intervals: answer.intervals,
          allDayBusy: answer.allDayBusy,
        });
        continue;
      }
      if (value.intent === "QUERY_EVENTS") {
        if (job.actorId !== job.ownerId) {
          return question([
            "Selecciona tu propia agenda para consultar tus citas.",
          ]);
        }
        const answer = await readOwnedDay(
          db,
          token,
          job,
          step.text,
          value,
          options[index],
          clock,
          referenceMs,
        );
        if (answer.status === "unavailable") return unavailable;
        if (answer.status !== "ok") {
          return question([
            value.throughText
              ? "Indica el inicio y el fin en orden y la zona horaria de la consulta."
              : "Indica una fecha válida y la zona horaria para consultar tus citas.",
          ]);
        }
        answers.push({
          step: index,
          date: answer.date,
          ...(answer.throughDate ? { throughDate: answer.throughDate } : {}),
          ...(answer.titleText ? { titleText: answer.titleText } : {}),
          ...(answer.priority ? { priority: answer.priority } : {}),
          timeZone: answer.timeZone,
          items: answer.items,
          partial: answer.partial,
        });
        continue;
      }
      if (value.intent === "CANCEL_EVENT" && job.actorId !== job.ownerId) {
        return question([
          "Para cambiar una cita ajena utiliza la solicitud de cambio al propietario.",
        ]);
      }
      if (value.intent === "COMPLETE_EVENT" && job.actorId !== job.ownerId) {
        return question([
          "Solo puedes marcar como realizada una cita propia sin responsables asignados.",
        ]);
      }
      const view =
        value.intent === "CREATE_EVENT"
          ? await turn.creation(
              token,
              job.ownerId,
              step.text,
              value,
              options[index],
              referenceMs,
            )
          : value.intent === "COMPLETE_EVENT"
            ? await turn.completion(token, step.text, value)
            : await turn.cancellation(token, step.text, value);
      if (!view)
        return question([
          value.intent === "CREATE_EVENT"
            ? value.entities.some(
                (e) =>
                  e &&
                  typeof e === "object" &&
                  "label" in e &&
                  e.label === "EVENT_TYPE",
              )
              ? "Para una cita propia sin hora o de día completo, revisa la fecha y la visibilidad. Las fechas relativas necesitan zona horaria."
              : "Revisa los datos, la hora local y la visibilidad de la cita."
            : value.intent === "COMPLETE_EVENT"
              ? "¿Puedes indicar el título exacto de una sola cita propia vigente con hora y sin responsables asignados?"
              : "¿Puedes identificar una sola cita vigente de tu agenda?",
        ]);
      const { proposalId, expiresAt } = view;
      const scope =
        job.ownerId === job.actorId ? ("OWN" as const) : ("DELEGATED" as const);
      const common = { proposalId, expiresAt, scope, step: index };
      views.push(
        "fields" in view
          ? { ...common, action: "CREATE_EVENT" as const, fields: view.fields }
          : {
              ...common,
              action:
                value.intent === "COMPLETE_EVENT"
                  ? ("COMPLETE_EVENT" as const)
                  : ("CANCEL_EVENT" as const),
              title: view.title,
              startsAt: view.startsAt,
              timeZone: view.timeZone,
            },
      );
    }
    if (!(await stillAuthorized(db, token, job, clock))) return unavailable;
    delivered = true;
    return { status: "review", views, turn, answers } as const;
  } catch {
    return unavailable;
  } finally {
    if (!delivered) turn.close();
  }
}

const contextWindow = 30 * 60 * 1000;
type DialogScope = Pick<
  AdmittedTextJob,
  "actorId" | "sessionId" | "ownerId" | "linkRevision"
>;
type Clarification = DialogScope & {
  id: string;
  openedAt: number;
  deadline: number;
  inputDigest: string;
  timer: ReturnType<typeof setTimeout>;
};
type DialogSessions = {
  clarifications: Map<string, Clarification>;
  running: Set<string>;
};
const sessionsByHost = new WeakMap<PrismaClient, DialogSessions>();

function sessionsFor(db: PrismaClient) {
  let sessions = sessionsByHost.get(db);
  if (!sessions) {
    sessions = { clarifications: new Map(), running: new Set() };
    sessionsByHost.set(db, sessions);
  }
  return sessions;
}

function forget(sessions: DialogSessions, sessionId: string) {
  const current = sessions.clarifications.get(sessionId);
  if (!current) return;
  clearTimeout(current.timer);
  sessions.clarifications.delete(sessionId);
}

const restart = () =>
  question([
    "Vuelve a enviar la instrucción completa para iniciar una aclaración nueva.",
  ]);

/** The admitted host may explicitly continue a clarification using its opaque
 * ID and the full revised input. Pass null to start a new context. Omitting
 * the control keeps the one-shot transport. Never recover text from history.
 * The coordinator and SQL still authorize before and after inference. */
/** Dispose of private output that lost its grant before delivery. */
export function discardAdmittedText(
  db: PrismaClient,
  sessionId: string,
  result: Awaited<ReturnType<typeof prepareAdmittedText>>,
): void {
  if (result.status === "review") result.turn.close();
  if ("continuationId" in result) {
    const sessions = sessionsFor(db);
    if (sessions.clarifications.get(sessionId)?.id === result.continuationId)
      forget(sessions, sessionId);
  }
}

export async function prepareAdmittedText(
  db: PrismaClient,
  token: unknown,
  job: AdmittedTextJob,
  text: string,
  controls: readonly unknown[],
  infer: TextInference,
  clock: () => Date,
  continuationId?: string | null,
) {
  if (continuationId === undefined)
    return interpretAdmittedText(db, token, job, text, controls, infer, clock);
  if (!(await stillAuthorized(db, token, job, clock).catch(() => false)))
    return unavailable;
  if (!validTurnInput(text, controls))
    return question(["¿Puedes precisar las instrucciones de agenda?"]);
  const { actorId, sessionId, ownerId, linkRevision } = job;
  const sessions = sessionsFor(db);
  if (sessions.running.has(sessionId)) return unavailable;
  const previous = sessions.clarifications.get(sessionId);
  const now = clock().getTime();
  if (!Number.isSafeInteger(now)) return unavailable;
  const live = (value: Clarification, at: number) =>
    sessions.clarifications.get(sessionId) === value &&
    Number.isSafeInteger(at) &&
    at >= value.openedAt &&
    at < value.deadline;
  const sameScope =
    previous?.actorId === actorId &&
    previous.ownerId === ownerId &&
    previous.linkRevision === linkRevision;
  if (previous && (!sameScope || !live(previous, now)))
    forget(sessions, sessionId);
  if (
    continuationId !== null &&
    (!previous ||
      !sameScope ||
      !live(previous, now) ||
      previous.id !== continuationId)
  )
    return restart();

  if (continuationId === null) forget(sessions, sessionId);
  sessions.running.add(sessionId);
  try {
    const inputDigest = createHash("sha256")
      .update(JSON.stringify([text, controls]))
      .digest("hex");
    if (continuationId !== null && previous?.inputDigest === inputDigest)
      return {
        ...question(["Indica qué dato quieres corregir antes de continuar."]),
        continuationId,
      };

    const result = await interpretAdmittedText(
      db,
      token,
      job,
      text,
      controls,
      infer,
      clock,
    );
    if (!(await stillAuthorized(db, token, job, clock))) {
      forget(sessions, sessionId);
      if (result.status === "review") result.turn.close();
      return unavailable;
    }
    const finishedAt = clock().getTime();
    if (continuationId !== null && previous && !live(previous, finishedAt)) {
      forget(sessions, sessionId);
      if (result.status === "review") result.turn.close();
      return restart();
    }
    if (result.status !== "clarification_required") {
      forget(sessions, sessionId);
      return result;
    }

    // A renewed clarification must come from the newly submitted instruction
    // and a live authorized result. Retrying unchanged input never renews it.
    if (!Number.isSafeInteger(finishedAt) || finishedAt < now) return result;
    const deadline = now + contextWindow;
    if (finishedAt >= deadline) return restart();
    forget(sessions, sessionId);
    const id = randomUUID();
    const timer = setTimeout(() => {
      if (sessions.clarifications.get(sessionId)?.id === id)
        forget(sessions, sessionId);
    }, deadline - finishedAt);
    timer.unref();
    sessions.clarifications.set(sessionId, {
      actorId,
      sessionId,
      ownerId,
      linkRevision,
      id,
      openedAt: now,
      deadline,
      inputDigest,
      timer,
    });
    return { ...result, continuationId: id };
  } catch {
    forget(sessions, sessionId);
    return unavailable;
  } finally {
    sessions.running.delete(sessionId);
  }
}
