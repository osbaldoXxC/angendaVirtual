import { useEffect, useRef, useState } from "react";
import { VisitVoiceTurn, type VisitVoice } from "./VisitVoiceTurn";
import type { Locale } from "./messages";
import { spokenCreationDay } from "./NluCreationDraft";

// Only offer corrections to a single visit after the interpreter has asked
// for one. No original appointment, identity or authorization is inferred.
const visit = new RegExp(
  String.raw`^${spokenCreationDay}(?<bridge>(?:\s+[\p{L}\d:,]+){0,16}?)\s+(?:al|a\s+la|en(?:\s+(?:el|la))?)\s+(?<place>[\p{L}\d]+(?:\s+[\p{L}\d]+){0,11}?)\s+(?:a\s+por|para|por|a)\s+(?<purpose>[\p{L}\d]+(?:\s+[\p{L}\d]+){0,11})[.?!]?$`,
  "iu",
);
const simpleVisit = new RegExp(
  String.raw`^${spokenCreationDay}(?<bridge>(?:\s+a\s*las?\s+[\p{L}\d:]+(?:\s+y\s+(?:cuarto|media))?(?:\s+de\s+la\s+(?:ma[ñn]ana|tarde|noche))?)?)(?:\s+(?:al|a\s+la|en(?:\s+(?:el|la|un|una))?)\s+(?<place>[\p{L}\d]+(?:\s+[\p{L}\d]+){0,11}))?[.?!]?$`,
  "iu",
);
const hours = [
  "una",
  "dos",
  "tres",
  "cuatro",
  "cinco",
  "seis",
  "siete",
  "ocho",
  "nueve",
  "diez",
  "once",
  "doce",
];
const format = (hour: number, minutes = "00") =>
  String(hour).padStart(2, "0") + ":" + minutes;
const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);
const safe = (value: string) => !!value.trim() && !/[,;"«»“”\r\n]/u.test(value);

export function visitDraft(text: string, questions: readonly string[]) {
  const preferred = /^¿A las (\d{1,2}) de la (mañana|tarde)\?$/u.exec(
    questions[0] ?? "",
  );
  if (
    questions.length !== 1 ||
    (!preferred &&
      ![
        "¿A qué hora quieres ir?",
        "¿Cómo será la cita?",
        "¿Cuál es el motivo de la cita?",
        "¿Dónde será la cita?",
      ].includes(questions[0])) ||
    !text ||
    Array.from(text).length > 512 ||
    /[\r\n]/.test(text)
  )
    return null;
  // Preserve only an explicitly spoken reference; it does not resolve a contact.
  // Remove the suffix before parsing the place so it cannot become part of it.
  const trimmed = text.trim();
  const referenceMatch =
    /\s+((?:con\s+[\p{L}][\p{L}\p{M}'’-]*(?:\s+[\p{L}][\p{L}\p{M}'’-]*){0,4}|para\s+(?:este|esta)\s+cliente))[.?!]?$/iu.exec(
      trimmed,
    );
  const reference = referenceMatch?.[1] ?? "";
  const appointmentText = referenceMatch
    ? trimmed.slice(0, referenceMatch.index).trim()
    : trimmed;
  const match =
    visit.exec(appointmentText)?.groups ??
    simpleVisit.exec(appointmentText)?.groups;
  if (!match) return null;
  const { day, place, purpose, bridge } = match;
  const reason = (purpose ?? "").replace(/^(?:un|una|el|la)\s+/iu, "");
  const fragment = bridge
    .trim()
    .replace(/^a\s*las?\s+/iu, "")
    .replace(/(?:^|,?\s+)(?:para\s+ir|voy\s+a(?:\s+ir)?|ir)$/iu, "");
  const numeric = /^([01]\d|2[0-3]):[0-5]\d$/u.test(fragment);
  const mentioned = fragment
    .toLowerCase()
    .split(/\s+/u)
    .map((s) =>
      /^(?:[1-9]|1[0-2])$/u.test(s) ? Number(s) : hours.indexOf(s) + 1,
    )
    .filter((n) => n > 0);
  const minutes = /\by\s+media\b/iu.test(fragment)
    ? "30"
    : /\by\s+cuarto\b/iu.test(fragment)
      ? "15"
      : "00";
  const first = mentioned[0];
  let time = "";
  if (preferred && (mentioned.length !== 1 || Number(preferred[1]) !== first))
    return null;
  if (!preferred && questions[0] !== "¿A qué hora quieres ir?") {
    if (numeric) time = fragment;
    else if (
      first &&
      mentioned.length === 1 &&
      /de\s+la\s+(?:ma[ñn]ana|tarde|noche)$/iu.test(fragment)
    )
      time = format(
        (first % 12) +
          (/(?:tarde|noche)$/iu.test(fragment) &&
          !(first === 12 && /noche$/iu.test(fragment))
            ? 12
            : 0),
        minutes,
      );
    else return null;
  }
  const choices =
    mentioned.length === 1
      ? [format(first % 12, minutes), format((first % 12) + 12, minutes)]
      : [...new Set(mentioned.slice(0, 2).map((h) => format(h)))];
  return {
    day,
    place: capitalize(place ?? ""),
    reason,
    reference,
    title: capitalize(reason),
    time,
    choices,
    fragment,
    ...(preferred
      ? {
          preferredPeriod: (preferred[2] === "mañana" ? "am" : "pm") as
            "am" | "pm",
          preferredQuestion: questions[0],
        }
      : {}),
  };
}

export function visitReason(reason: string, reference: string) {
  return [reason.trim(), reference].filter(Boolean).join(" ");
}

type Visit = NonNullable<ReturnType<typeof visitDraft>>;
type Step = "time" | "place" | "reason" | "mode" | "address" | "review";
type Mode = "presencial" | "virtual" | "telefónica";

export function NluVisitClarification({
  draft,
  voice,
  locale,
  onEdit,
  onReview,
}: {
  draft: Visit;
  voice?: VisitVoice;
  locale: Locale;
  onEdit: () => void;
  onReview: (command: string) => void;
}) {
  const es = locale === "es-MX";
  const [time, setTime] = useState(draft.time);
  const [mode, setMode] = useState<Mode>();
  const [address, setAddress] = useState("");
  const [title, setTitle] = useState(draft.title);
  const [reason, setReason] = useState(draft.reason);
  const [place, setPlace] = useState(draft.place);
  const [step, setStep] = useState<Step>(
    time ? (!place ? "place" : reason ? "mode" : "reason") : "time",
  );
  const [custom, setCustom] = useState(!draft.choices.length);
  const chooseTime = (value: string) => {
    setTime(value);
    setStep(!place ? "place" : draft.reason ? "mode" : "reason");
  };
  const paired =
    draft.choices.length === 2 &&
    Number(draft.choices[1].slice(0, 2)) -
      Number(draft.choices[0].slice(0, 2)) ===
      12;
  const afternoon = paired && Number(draft.choices[1].slice(0, 2)) < 19;
  const spokenAnswer = (value: string) => {
    const word = value
      .toLowerCase()
      .trim()
      .replace(/[.!?]$/u, "")
      .replace(/\s+/gu, " ");
    if (
      step === "time" &&
      paired &&
      draft.preferredPeriod &&
      /^s[ií]$/u.test(word)
    ) {
      chooseTime(draft.choices[draft.preferredPeriod === "am" ? 0 : 1]);
      return true;
    }
    if (
      !safe(word) ||
      word.length > 150 ||
      /\b(?:confirmo|confirmar|confirma|no|nunca|quiz[aá]|cancelar|cancela|s[ií]|acepto|aprueba|rechaza|mejor|borra|cambia|crea|agenda|mueve)\b/iu.test(
        word,
      )
    )
      return false;
    if (step === "time") {
      const period = word.replace(/^(?:por|de) la /u, "");
      if (paired && /^(mañana|manana|tarde|noche)$/u.test(period)) {
        if (
          (period === "tarde" && !afternoon) ||
          (period === "noche" && afternoon)
        )
          return false;
        chooseTime(draft.choices[/^ma[ñn]ana$/u.test(period) ? 0 : 1]);
        return true;
      }
      const clock = word.replace(/^(?:a )?las? /u, "");
      if (/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(clock)) {
        chooseTime(clock);
        return true;
      }
      const parts =
        /^(\w+)(?: y (media|cuarto))?(?: (?:de|por) la (ma[ñn]ana|tarde|noche))?$/iu.exec(
          clock,
        );
      if (!parts) return false;
      const hour = hours.indexOf(parts[1]) + 1 || Number(parts[1]);
      if (!Number.isInteger(hour) || hour < 1 || hour > 12) return false;
      const minute =
        parts[2] === "media" ? "30" : parts[2] === "cuarto" ? "15" : "00";
      const choices = draft.choices.filter(
        (t) =>
          Number(t.slice(0, 2)) % 12 === hour % 12 && t.slice(3) === minute,
      );
      if (!parts[3] && choices.length !== 1) return false;
      if (hour === 12 && parts[3] && /^ma[ñn]ana$/u.test(parts[3]))
        return false;
      chooseTime(
        parts[3]
          ? format(
              (hour % 12) +
                (parts[3] === "tarde" || (parts[3] === "noche" && hour !== 12)
                  ? 12
                  : 0),
              minute,
            )
          : choices[0],
      );
      return true;
    }
    if (step === "place") {
      const next = word.replace(/^en (?:un |una |el |la )?/u, "");
      if (!safe(next)) return false;
      setPlace(capitalize(next));
      setStep(reason ? "mode" : "reason");
      return true;
    }
    if (step === "reason") {
      const next = word.replace(/^(?:es )?para /u, "");
      if (!safe(next)) return false;
      if (!title || title === capitalize(reason)) setTitle(capitalize(next));
      setReason(next);
      setStep("mode");
      return true;
    }
    if (step === "mode") {
      const mode = word
        .replace(/^(?:es|ser[aá]) /u, "")
        .replace("telefonica", "telefónica");
      if (mode !== "virtual" && mode !== "presencial" && mode !== "telefónica")
        return false;
      setMode(mode);
      setStep(mode === "presencial" ? "address" : "review");
      return true;
    }
    if (step === "address") {
      setAddress(capitalize(word));
      setStep("review");
      return true;
    }
    return false;
  };
  const modes = {
    presencial: es ? "Presencial" : "In person",
    virtual: "Virtual",
    telefónica: es ? "Telefónica" : "Phone",
  };
  const prompt = {
    time: es
      ? (draft.preferredQuestion ??
        (paired
          ? afternoon
            ? "¿Por la mañana o por la tarde?"
            : "¿Por la mañana o por la noche?"
          : "¿A qué hora quieres ir?"))
      : "What time would you like to go?",
    place: es ? "¿Dónde será la cita?" : "Where will you meet?",
    reason: es ? "¿Para qué es la cita?" : "What is the appointment for?",
    mode: es ? "¿Cómo será la cita?" : "How will you meet?",
    address: es ? "¿En qué dirección será?" : "What is the address?",
    review: es ? "¿Así está bien?" : "Does this look right?",
  };
  const command =
    "Crea una cita titulada «" +
    title.trim() +
    "» " +
    draft.day +
    " a las " +
    time +
    ", motivo: " +
    visitReason(reason, draft.reference) +
    ", lugar: " +
    place.trim() +
    ", modalidad: " +
    mode +
    (mode === "presencial" ? ", dirección: " + address.trim() : "");
  const valid = [title, reason, place].every(safe);
  const ready =
    valid &&
    time &&
    mode &&
    (mode !== "presencial" || safe(address)) &&
    Array.from(command).length <= 512;
  const sent = useRef(false);
  useEffect(() => {
    if (!sent.current && voice?.call && step === "review" && ready) {
      sent.current = true;
      onReview(command);
    }
  }, [voice?.call, step, ready, command, onReview]);
  return (
    <section
      className="assistant-visit"
      aria-label={
        es ? "Completar cita con Ari" : "Complete appointment with Ari"
      }
    >
      <div className="visit-summary">
        <strong>{title || (es ? "Nueva cita" : "New appointment")}</strong>
        <span>
          {capitalize(draft.day)}
          {time && " · " + time}
          {place && " · " + place}
        </span>
      </div>
      <details>
        <summary>{es ? "Editar datos" : "Edit details"}</summary>
        <label>
          {es ? "Título" : "Title"}
          <input
            value={title}
            maxLength={150}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          {es ? "Motivo" : "Reason"}
          <input
            value={reason}
            maxLength={150}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <label>
          {es ? "Lugar" : "Place"}
          <input
            value={place}
            maxLength={150}
            onChange={(e) => setPlace(e.target.value)}
          />
        </label>
      </details>
      {!valid &&
        (draft.reason ||
          (step !== "reason" && step !== "time" && step !== "place")) && (
          <p role="alert">
            {es
              ? "Completa los datos sin comas ni comillas."
              : "Complete the details without commas or quotes."}
          </p>
        )}
      <div role="status">
        {step === "time" && !paired && draft.fragment && !draft.time && (
          <p>
            {es ? "No me quedó claro" : "I wasn’t sure about"} «{draft.fragment}
            ».
          </p>
        )}
        <h3>{prompt[step]}</h3>
      </div>
      {voice && !(step === "review" && voice.call && ready) && (
        <VisitVoiceTurn
          key={step}
          es={es}
          voice={voice}
          answer={spokenAnswer}
          question={prompt[step]}
          prompt={
            step === "time"
              ? paired
                ? afternoon
                  ? "askAfternoon"
                  : "askPeriod"
                : "askTime"
              : step === "place"
                ? "askPlace"
                : step === "reason"
                  ? "askPurpose"
                  : step === "mode"
                    ? "askMode"
                    : step === "address"
                      ? "askAddress"
                      : "reviewVisit"
          }
        />
      )}
      {step === "time" && (
        <>
          {!!draft.choices.length && (
            <div className="visit-choices">
              {draft.choices.map((t) => (
                <button type="button" key={t} onClick={() => chooseTime(t)}>
                  {t}
                </button>
              ))}
              <button
                type="button"
                aria-expanded={custom}
                onClick={() => setCustom(!custom)}
              >
                {es ? "Otra hora" : "Other time"}
              </button>
            </div>
          )}
          {custom && (
            <div className="visit-choices">
              <input
                type="time"
                aria-label={es ? "Hora de inicio" : "Start time"}
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
              <button
                type="button"
                disabled={!time}
                onClick={() => chooseTime(time)}
              >
                {es ? "Continuar" : "Continue"}
              </button>
            </div>
          )}
        </>
      )}
      {step === "place" && (
        <div className="visit-choices">
          <input
            aria-label={es ? "Lugar de la cita" : "Appointment location"}
            value={place}
            maxLength={150}
            onChange={(e) => setPlace(e.target.value)}
          />
          <button
            type="button"
            disabled={!safe(place)}
            onClick={() => setStep(reason ? "mode" : "reason")}
          >
            {es ? "Continuar" : "Continue"}
          </button>
        </div>
      )}
      {step === "reason" && (
        <div className="visit-choices">
          <input
            aria-label={es ? "Motivo de la cita" : "Appointment reason"}
            placeholder={
              es
                ? "Por ejemplo, desayuno de trabajo"
                : "For example, team breakfast"
            }
            value={reason}
            maxLength={150}
            onChange={(event) => {
              const next = event.target.value;
              setReason(next);
              if (!title || title === capitalize(reason))
                setTitle(capitalize(next));
            }}
          />
          <button
            type="button"
            disabled={!valid}
            onClick={() => setStep("mode")}
          >
            {es ? "Continuar" : "Continue"}
          </button>
        </div>
      )}
      {step === "mode" && (
        <div className="visit-choices">
          {(Object.keys(modes) as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setStep(m === "presencial" ? "address" : "review");
              }}
            >
              {modes[m]}
            </button>
          ))}
        </div>
      )}
      {step === "address" && (
        <div className="visit-choices">
          <input
            aria-label={es ? "Dirección" : "Address"}
            value={address}
            maxLength={150}
            onChange={(e) => setAddress(e.target.value)}
          />
          <button
            type="button"
            disabled={!safe(address)}
            onClick={() => setStep("review")}
          >
            {es ? "Continuar" : "Continue"}
          </button>
        </div>
      )}
      {step === "review" && (
        <>
          <p>
            {mode && modes[mode]}
            {mode === "presencial" && " · " + address.trim()}
          </p>
          {reason.trim().toLowerCase() !== title.trim().toLowerCase() && (
            <p>{reason}</p>
          )}
          <details>
            <summary>
              {es ? "Ver instrucción completa" : "View full instruction"}
            </summary>
            <p>{command}</p>
          </details>
          {!ready && (
            <p role="alert">
              {es
                ? "Revisa los datos o acorta el texto."
                : "Review the details or shorten the text."}
            </p>
          )}
          <button
            type="button"
            className="primary"
            disabled={!ready}
            onClick={() => {
              if (ready) onReview(command);
            }}
          >
            {es ? "Preparar propuesta" : "Prepare proposal"}
          </button>
        </>
      )}
      <div className="visit-links">
        {step !== "time" && (
          <button
            type="button"
            onClick={() =>
              setStep(
                step === "reason" && !draft.place
                  ? "place"
                  : step === "place" ||
                      step === "reason" ||
                      (step === "mode" && !!draft.reason)
                    ? "time"
                    : step === "mode"
                      ? "reason"
                      : step === "review" && mode === "presencial"
                        ? "address"
                        : "mode",
              )
            }
          >
            {es ? "Atrás" : "Back"}
          </button>
        )}
        <button type="button" onClick={onEdit}>
          {es ? "Editar mensaje" : "Edit message"}
        </button>
      </div>
    </section>
  );
}
