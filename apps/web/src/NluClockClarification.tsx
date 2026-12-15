import { useId, useState } from "react";
import type { Locale } from "./messages";
import { futureDayPattern } from "../../../packages/shared/src/relative-day";
import { durationPattern } from "../../../packages/shared/src/spanish-duration";

const numbers: Record<string, number> = {
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
};
const number = String.raw`(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|[1-9]|1[0-2])`;
const banned = String.raw`(?:hoy|ayer|anteayer|pasado|ma[ñn]ana|dentro|hace|d[ií]as?|semanas?|durante|para|en|modalidad|direcci[oó]n|motivo|lugar|crea|agenda|ag[eé]ndame|programa|reserva|cancela|elimina|cambia|mueve|consulta|env[ií]a|compra|asigna|completa|marca|aprueba|confirma|privad[ao]|compartid[ao]|titular|propietario|contacto|cada|repite|no|nunca|jam[aá]s|sin|con|entre|pero|quiz[aá]s?|tal|vez|duda|o|y|luego|despu[eé]s|hasta|desde|mejor|corrige|borra|reprograma)`;
const word = String.raw`(?!(?:${banned})(?![\p{L}\p{N}_]))[\p{L}\p{M}\p{N}]+`;
const field = String.raw`${word}(?:\s+${word}){0,11}`;
const title = String.raw`(?:«[^«»"“”;\r\n]+»|"[^«»"“”;\r\n]+"|“[^«»"“”;\r\n]+”|${field})`;
const day = String.raw`(?:${futureDayPattern}|el\s+\d{4}-\d{2}-\d{2})`;
const mode = String.raw`(?:virtual|telef[oó]nica|presencial)`;
const dictated = String.raw`\s+para\s+${field}\s+en\s+${field}\s+modalidad\s+${mode}(?:\s+direcci[oó]n\s+${field})?`;
const quoted = String.raw`,\s*(?:motivo\s*:\s*|para\s+)${field},\s*(?:lugar\s*:\s*|en\s+)${field},\s*modalidad\s*:\s*${mode}(?:,\s*direcci[oó]n\s*:\s*${field})?`;
const pattern = new RegExp(
  String.raw`^(?<prefix>(?:por\s+favor,?\s+)?(?:crea|agenda|ag[eé]ndame|programa|reserva)\s+(?:una\s+cita\s+titulada\s+)?(?<title>${title})\s+(?:para\s+)?(?<day>${day})\s+a\s+las?\s+)(?<clock>${number}(?:\s+y\s+(?:media|cuarto))?)(?<suffix>(?:\s+durante\s+${durationPattern})?(?:${dictated}|${quoted})(?:\s+con\s+prioridad\s+(?:baja|normal|alta|urgente))?\.?)$`,
  "iu",
);

function validDate(value: string) {
  const date = /^el\s+(\d{4})-(\d{2})-(\d{2})$/iu.exec(value);
  if (!date) return !/^el\s/iu.test(value);
  const y = Number(date[1]),
    m = Number(date[2]),
    d = Number(date[3]);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  return (
    y >= 1 &&
    m >= 1 &&
    m <= 12 &&
    d >= 1 &&
    d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
  );
}

function parse(text: string) {
  if (
    typeof text !== "string" ||
    Array.from(text).length > 512 ||
    /[\r\n]/u.test(text)
  )
    return null;
  const found = pattern.exec(text)?.groups;
  if (!found || !validDate(found.day)) return null;
  const quotedTitle = /^[«"“]/u.test(found.title);
  const literal = quotedTitle ? found.title.slice(1, -1) : found.title;
  if (
    !literal.trim() ||
    literal !== literal.trim() ||
    /^(?:(?:un|una|la|el|mi)\s+)?(?:cita|reuni[oó]n|evento|actividad|turno|espacio)$/iu.test(
      literal,
    ) ||
    /(?<![\p{L}\p{N}])(?:\d+|hoy|ayer|anteayer|ma[ñn]ana|pasado|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|hora|horas|mediod[ií]a|medianoche|durante|con|sin|entre|no|nunca|quiz[aá]s?|cada|recurrente|privad[ao]|compartid[ao])(?=$|[^\p{L}\p{N}])/iu.test(
      literal,
    ) ||
    new RegExp(
      String.raw`(?:^|\s)(?:(?:a|de|hasta)\s+las?\s+${number}|${number}\s+y\s+(?:media|cuarto)|${number}\s+(?:de|por)\s+la\s+(?:ma[ñn]ana|tarde|noche))(?=$|\s)`,
      "iu",
    ).test(literal) ||
    /(?:^|\s)(?:el|la|a|de|y|por)$/iu.test(literal)
  )
    return null;
  const inPerson = /\bmodalidad\s*:?\s*presencial\b/iu.test(found.suffix);
  const hasAddress = /\bdirecci[oó]n\s*:?\s+/iu.test(found.suffix);
  if (
    inPerson !== hasAddress ||
    new RegExp(
      String.raw`(?:^|\s)(?:a|de|hasta)\s+las?\s+${number}(?=$|\s|[,.;])`,
      "iu",
    ).test(found.suffix)
  )
    return null;
  const parts = found.clock.toLowerCase().split(/\s+y\s+/u);
  const hour = numbers[parts[0]] ?? Number(parts[0]);
  if (!Number.isInteger(hour) || hour < 1 || hour > 12) return null;
  const minutes = parts[1] === "media" ? 30 : parts[1] === "cuarto" ? 15 : 0;
  const fmt = (h: number) =>
    String(h).padStart(2, "0") + ":" + String(minutes).padStart(2, "0");
  return {
    prefix: found.prefix,
    suffix: found.suffix,
    options: [fmt(hour % 12), fmt((hour % 12) + 12)],
  };
}

/** Detect only a narrowly bounded, unresolved Spanish creation clock. */
export function ambiguousClock(text: string) {
  return parse(text) !== null;
}

/** Local clarification only; applying replaces the clock and never submits. */
export function NluClockClarification({
  text,
  locale,
  onApply,
}: {
  text: string;
  locale: Locale;
  onApply: (command: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const group = useId();
  const parsed = parse(text);
  if (!parsed) return null;
  const spanish = locale === "es-MX";
  const preview = selected ? parsed.prefix + selected + parsed.suffix : "";
  const ready =
    !!selected &&
    parsed.options.includes(selected) &&
    Array.from(preview).length <= 512;
  return (
    <fieldset>
      <legend>
        {spanish ? "¿A qué hora comienza?" : "What time does it start?"}
      </legend>
      {parsed.options.map((value) => (
        <label key={value}>
          <input
            type="radio"
            name={group}
            value={value}
            checked={selected === value}
            onChange={() => setSelected(value)}
          />
          {value}
        </label>
      ))}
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
