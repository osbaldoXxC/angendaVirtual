import { useId, useState } from "react";
import type { Locale } from "./messages";
import { durationPattern } from "../../../packages/shared/src/spanish-duration";

const days: Record<string, number> = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  miércoles: 3,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sábado: 6,
  sabado: 6,
};
const weekday = String.raw`(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)`;
const own = String.raw`(?:qu[eé]\s+(?:tengo(?:\s+(?:en\s+mi\s+agenda|agendado|programado))?|citas\s+tengo|hay\s+en\s+mi\s+agenda)|tengo\s+citas|dime\s+qu[eé]\s+citas\s+tengo|cu[aá]les\s+son\s+mis\s+citas|c[oó]mo\s+(?:est[aá]\s+mi\s+agenda|tengo\s+la\s+agenda)|(?:mu[eé]strame|consulta|ens[eé][ñn]ame|ver|quiero\s+ver)\s+(?:mi\s+agenda|mis\s+citas))`;
const query = new RegExp(
  String.raw`^(?<before>¿?\s*(?:${own}|consulta\s+(?:la\s+)?disponibilidad)\s+(?:(?:de|del|el|para(?:\s+el)?)\s+)?)(?:(?:pr[oó]ximo|este|pasado)\s+)?(?<day>${weekday})(?<after>\s*[?.!]?)$`,
  "iu",
);
const forbidden = String.raw`(?:hoy|ayer|anteayer|pasado|ma[ñn]ana|dentro|hace|d[ií]as?|semanas?|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|durante|para|en|modalidad|direcci[oó]n|motivo|lugar|crea|agenda|ag[eé]ndame|programa|reserva|cancela|elimina|cambia|mueve|consulta|env[ií]a|compra|asigna|completa|marca|aprueba|confirma|privad[ao]|compartid[ao]|titular|propietario|contacto|cada|repite|no|nunca|jam[aá]s|sin|con|entre|pero|quiz[aá]s?|tal|vez|duda|o|y|luego|despu[eé]s|hasta|desde|mejor|corrige|borra|reprograma)`;
const word = String.raw`(?!(?:${forbidden})(?![\p{L}\p{N}_]))[\p{L}\p{M}\p{N}]+`;
const field = String.raw`${word}(?:\s+${word}){0,11}`;
const title = String.raw`(?:«[^«»"“”;\r\n]+»|"[^«»"“”;\r\n]+"|“[^«»"“”;\r\n]+”|${field}?)`;
const mode = String.raw`(?:virtual|telef[oó]nica|presencial)`;
const details = String.raw`\s+para\s+${field}\s+en\s+${field}\s+modalidad\s+${mode}(?:\s+direcci[oó]n\s+${field})?`;
const creation = new RegExp(
  String.raw`^(?<before>(?:por\s+favor,?\s+)?(?:crea|agenda|ag[eé]ndame|programa|reserva)\s+(?:una\s+cita\s+titulada\s+)?(?<title>${title})\s+)(?:el\s+(?:pr[oó]ximo\s+)?|este\s+|pr[oó]ximo\s+)(?<day>${weekday})(?<after>\s+(?:sin\s+hora|todo\s+el\s+d[ií]a(?:\s+(?:libre|ocupado))?|a\s+las?\s+(?:[01]\d|2[0-3]):[0-5]\d(?:\s+durante\s+${durationPattern})?)${details}(?:\s+con\s+prioridad\s+(?:baja|normal|alta|urgente))?\.?)$`,
  "iu",
);
const titleTemporal =
  /(?<![\p{L}\p{N}])(?:\d+|hoy|ayer|anteayer|ma[ñn]ana|pasado|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|horas?|mediod[ií]a|medianoche|con|sin|entre|no|nunca|quiz[aá]s?|cada|recurrente|privad[ao]|compartid[ao])(?=$|[^\p{L}\p{N}])/iu;
const clockWords =
  /(?:^|\s)(?:a|de|hasta)\s+las?\s+(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?=$|\s)/iu;

function parse(text: string) {
  if (
    typeof text !== "string" ||
    Array.from(text).length > 512 ||
    /[\r\n]/u.test(text)
  )
    return null;
  const found = (query.exec(text) ?? creation.exec(text))?.groups;
  if (!found) return null;
  if (found.title) {
    const literal = /^[«"“]/u.test(found.title)
      ? found.title.slice(1, -1)
      : found.title;
    if (
      !literal.trim() ||
      literal !== literal.trim() ||
      titleTemporal.test(literal) ||
      clockWords.test(literal) ||
      /^(?:(?:un|una|la|el|mi)\s+)?(?:cita|reuni[oó]n|evento|actividad|turno|espacio)$/iu.test(
        literal,
      ) ||
      /(?:^|\s)(?:el|la|a|de|y|por)$/iu.test(literal)
    )
      return null;
    const inPerson = /\bmodalidad\s+presencial\b/iu.test(found.after);
    const hasAddress = /\bdirecci[oó]n\s+/iu.test(found.after);
    if (inPerson !== hasAddress || clockWords.test(found.after)) return null;
  }
  const name = found.day.toLowerCase();
  if (!Object.hasOwn(days, name)) return null;
  return {
    before: found.before + (found.title ? "el " : ""),
    after: found.after,
    weekday: days[name],
  };
}

function civilWeekday(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return null;
  const y = Number(match[1]),
    m = Number(match[2]),
    d = Number(match[3]);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  if (
    y < 1 ||
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
  )
    return null;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(y, m - 1, d);
  return date.getUTCDay();
}

export function ambiguousWeekday(text: string) {
  return parse(text) !== null;
}

/** The person selects a matching civil date. This component never submits it. */
export function NluWeekdayClarification({
  text,
  locale,
  onApply,
}: {
  text: string;
  locale: Locale;
  onApply: (command: string) => void;
}) {
  const [value, setValue] = useState("");
  const id = useId();
  const parsed = parse(text);
  if (!parsed) return null;
  const spanish = locale === "es-MX";
  const valid = !!value && civilWeekday(value) === parsed.weekday;
  const preview = valid ? parsed.before + value + parsed.after : "";
  const ready = valid && Array.from(preview).length <= 512;
  return (
    <fieldset>
      <legend>{spanish ? "Confirma la fecha" : "Confirm the date"}</legend>
      <label htmlFor={id}>
        {spanish ? "Fecha correspondiente" : "Matching date"}
      </label>
      <input
        id={id}
        type="date"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      {!!value && !valid && (
        <p role="alert">
          {spanish
            ? "La fecha no corresponde al día indicado."
            : "The date does not match the specified weekday."}
        </p>
      )}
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
