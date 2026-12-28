import { randomUUID } from "node:crypto";
import {
  explicitDate,
  explicitDatePattern,
  queryDayPattern,
} from "./nlu-explicit-date.js";
import { relativeDayOffset } from "../../../packages/shared/src/relative-day.js";

// Deliberately restricted to the unfiltered, complete own-calendar grammar.
const own =
  /^¿?\s*(?:por\s+favor\s*,?\s*)?(?:qu[eé]\s+(?:tengo(?:\s+(?:en\s+mi\s+agenda|agendado|programado))?|citas\s+tengo|hay\s+en\s+mi\s+agenda|traigo\s+(?:agendado|programado))|tengo\s+citas|dime\s+qu[eé]\s+citas\s+tengo|cu[aá]les\s+son\s+mis\s+citas|c[oó]mo\s+(?:est[aá]\s+mi\s+agenda|tengo\s+la\s+agenda)|(?:mu[eé]strame|consulta|ens[eé][ñn]ame|ver|quiero\s+ver)\s+(?:mi\s+agenda|mis\s+citas))\s*[?.!]?\s*$/iu;
const availability = /^¿?\s*(?:revisa\s+si\s+)?estoy\s+libre\s*[?.!]?\s*$/iu;
const day = new RegExp(`^(?:${queryDayPattern}|${explicitDatePattern})$`, "iu");

export class QueryContext {
  #generation = 0;
  #pending?: {
    text: string;
    revision: string;
    expires: number;
    intent: "QUERY_EVENTS" | "CHECK_AVAILABILITY";
  };

  invalidate() {
    this.#pending = undefined;
    return ++this.#generation;
  }
  isCurrent(generation: number) {
    return generation === this.#generation;
  }
  remember(
    generation: number,
    text: string,
    now: number,
    sessionExpiry: number,
    result: unknown,
  ) {
    if (
      !this.isCurrent(generation) ||
      !Number.isSafeInteger(now) ||
      now >= sessionExpiry ||
      typeof text !== "string" ||
      text.length > 512 ||
      !(own.test(text) || availability.test(text)) ||
      !result ||
      typeof result !== "object" ||
      !("status" in result) ||
      result.status !== "clarification_required" ||
      !("questions" in result) ||
      !Array.isArray(result.questions) ||
      result.questions.length !== 1 ||
      result.questions[0] !==
        (availability.test(text)
          ? "¿De qué día quieres ver tus citas para revisar tu disponibilidad?"
          : "¿Qué día quieres consultar?")
    )
      return undefined;
    const revision = randomUUID();
    this.#pending = {
      text: text.trim(),
      intent: availability.test(text) ? "CHECK_AVAILABILITY" : "QUERY_EVENTS",
      revision,
      expires: Math.min(now + 30 * 60_000, sessionExpiry),
    };
    return revision;
  }
  consume(revision: unknown, answer: unknown, now: number) {
    const pending = this.#pending;
    if (
      !pending ||
      typeof revision !== "string" ||
      revision !== pending.revision
    )
      return undefined;
    const generation = this.invalidate();
    if (
      !Number.isSafeInteger(now) ||
      now >= pending.expires ||
      typeof answer !== "string" ||
      answer !== answer.trim() ||
      answer.length > 40 ||
      !day.test(answer) ||
      (relativeDayOffset(answer) === null && explicitDate(answer) === null)
    )
      return undefined;
    return {
      generation,
      intent: pending.intent,
      text:
        pending.intent === "CHECK_AVAILABILITY"
          ? `Consulta mis citas ${answer}`
          : `${pending.text.replace(/[?.!]\s*$/u, "")} ${answer}`,
    };
  }
}
