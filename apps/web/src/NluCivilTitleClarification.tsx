import { useState } from "react";
import type { Locale } from "./messages";
import { futureDayPattern } from "../../../packages/shared/src/relative-day";

export const CIVIL_TITLE_QUESTION =
  "¿Puedes escribir el título exacto de la cita entre comillas?";
const months = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
const absolute = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s+de\s+(?:${months.join("|")})\s+de\s+\d{4})`;
const blocked = String.raw`(?:hoy|ayer|anteayer|pasado|ma[ñn]ana|dentro|hace|d[ií]as?|semanas?|durante|para|en|modalidad|direcci[oó]n|motivo|lugar|crea|agenda|ag[eé]ndame|programa|reserva|cancela|elimina|cambia|mueve|consulta|env[ií]a|compra|asigna|completa|marca|aprueba|confirma|privad[ao]|compartid[ao]|titular|propietario|contacto|cada|repite|no|nunca|jam[aá]s|sin|con|entre|pero|quiz[aá]s?|tal|vez|duda|o|y|luego|despu[eé]s|hasta|desde|mejor|corrige|borra|reprograma)`;
const word = String.raw`(?!(?:${blocked})(?![\p{L}\p{N}_]))[\p{L}\p{M}\p{N}]+`;
const field = String.raw`${word}(?:\s+${word}){0,11}`;
const grammar = new RegExp(
  String.raw`^(?<before>\s*(?:por\s+favor,?\s+)?(?:crea|agenda|ag[eé]ndame|programa|reserva)\s+(?:una\s+cita\s+titulada\s+)?)(?<title>[\p{L}\p{M}]+)(?<after>\s+(?:(?:(?<relative>${futureDayPattern})|el\s+(?<date>${absolute}))\s+sin\s+hora|(?:el\s+(?<single>${absolute})|del\s+(?<first>${absolute})\s+al\s+(?<last>${absolute})\s+inclusive)\s+todo\s+el\s+d[ií]a(?:\s+(?:ocupado|libre))?)\s+para\s+${field}\s+en\s+${field}\s+modalidad\s+(?<mode>virtual|telef[oó]nica|presencial)(?:\s+direcci[oó]n\s+${field})?(?:\s+con\s+prioridad\s+(?:baja|normal|alta|urgente))?\.?\s*)$`,
  "iu",
);

function dateISO(value: string) {
  const match =
    /^(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\s+de\s+([a-záéíóúñ]+)\s+de\s+(\d{4}))$/iu.exec(
      value,
    );
  if (!match) return null;
  const year = Number(match[1] ?? match[6]),
    month = match[2]
      ? Number(match[2])
      : months.indexOf(match[5].toLowerCase()) + 1;
  const day = Number(match[3] ?? match[4]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  if (
    year < 1 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day >
      [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  )
    return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function civilTitleText(text: string) {
  if (
    typeof text !== "string" ||
    Array.from(text).length > 512 ||
    /[\r\n;]/u.test(text)
  )
    return null;
  const match = grammar.exec(text)?.groups;
  if (
    !match ||
    /^(?:cita|reuni[oó]n|evento|actividad|turno|espacio)$/iu.test(
      match.title,
    ) ||
    new RegExp(`^(?:${blocked})$`, "iu").test(match.title)
  )
    return null;
  for (const value of [match.date, match.single, match.first, match.last])
    if (value && !dateISO(value)) return null;
  if (
    match.first &&
    match.last &&
    (dateISO(match.first)! > dateISO(match.last)! ||
      dateISO(match.last) === "9999-12-31")
  )
    return null;
  if (match.single && dateISO(match.single) === "9999-12-31") return null;
  const inPerson = match.mode.toLowerCase() === "presencial";
  const address = /\bdirecci[oó]n\s+/iu.test(match.after);
  if (inPerson !== address) return null;
  return { before: match.before, title: match.title, after: match.after };
}

export function NluCivilTitleClarification({
  text,
  locale,
  onApply,
}: {
  text: string;
  locale: Locale;
  onApply: (command: string) => void;
}) {
  const parsed = civilTitleText(text);
  const [title, setTitle] = useState(parsed?.title ?? "");
  if (!parsed) return null;
  const spanish = locale === "es-MX";
  const safe =
    !!title.trim() &&
    title === title.trim() &&
    !/["'«»“”‘’;\r\n\x00-\x1f\x7f]/u.test(title);
  const preview = parsed.before + "«" + title + "»" + parsed.after;
  const ready = safe && Array.from(preview).length <= 512;
  return (
    <fieldset>
      <legend>
        {spanish ? "Revisa el título exacto" : "Review the exact title"}
      </legend>
      <label>
        {spanish ? "Título exacto" : "Exact title"}
        <input
          value={title}
          maxLength={1024}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      {ready && <p>{preview}</p>}
      <button
        type="button"
        disabled={!ready}
        onClick={() => {
          if (ready) onApply(preview);
        }}
      >
        {spanish ? "Usar instrucción completa" : "Use complete instruction"}
      </button>
    </fieldset>
  );
}
