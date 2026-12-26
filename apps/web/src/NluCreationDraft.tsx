import { useState } from "react";
import type { Locale } from "./messages";
import { futureDayPattern } from "../../../packages/shared/src/relative-day";
import { durationPattern } from "../../../packages/shared/src/spanish-duration";

const copy = {
  "es-MX": {
    heading: "Completa los datos de la cita",
    title: "Título",
    date: "Fecha (AAAA-MM-DD)",
    time: "Hora",
    reason: "Motivo",
    place: "Lugar",
    mode: "Modalidad",
    select: "Selecciona una opción",
    inPerson: "Presencial",
    virtual: "Virtual",
    phone: "Telefónica",
    address: "Dirección",
    preview: "Vista previa",
    apply: "Usar instrucción completa",
  },
  "en-US": {
    heading: "Complete the appointment details",
    title: "Title",
    date: "Date (YYYY-MM-DD)",
    time: "Time",
    reason: "Reason",
    place: "Place",
    mode: "Mode",
    select: "Select an option",
    inPerson: "In person",
    virtual: "Virtual",
    phone: "Phone",
    address: "Address",
    preview: "Preview",
    apply: "Use complete instruction",
  },
} as const;

// A complete, deliberately narrow prefix: nothing after the recognized data is discarded.
const prefixPattern = new RegExp(
  String.raw`^((?:crea|agenda|programa)(?:\s+una\s+cita(?:\s+titulada)?)?)(?:\s+(?:"([^"«»“”;\r\n]+)"|«([^"«»“”;\r\n]+)»|“([^"«»“”;\r\n]+)”))?(?:\s+(?:el\s+(\d{4}-\d{2}-\d{2})|(${futureDayPattern}))(?:\s+a\s+las\s+(\d{2}:\d{2}))?)?\s*$`,
  "iu",
);

// Keep the same field order and literal separators required by dictated creation.
const dictatedWord =
  "(?!(?:hoy|ayer|anteayer|pasado|ma[ñn]ana|dentro|hace|d[ií]as?|semanas?|durante|para|en|modalidad|direcci[oó]n|motivo|lugar|" +
  "crea|agenda|ag[eé]ndame|programa|reserva|cancela|elimina|cambia|mueve|consulta|env[ií]a|compra|" +
  "titulada|asigna|reasigna|comparte|completa|marca|aprueba|rechaza|confirma|restaura|" +
  "recu[eé]rdame|av[ií]same|repite|cada|prioridad|responsables?|privad[ao]|compartid[ao]|" +
  "asistente|delegad[oa]|propietario|titular|contacto|visibilidad|recurrente|repetir|" +
  "diariamente|semanalmente|mensualmente|anualmente|recordatorio|notifica|" +
  "no|nunca|jam[aá]s|quiz[aá]s?|o|hasta|desde|la\\s+una|las\\s+(?:cero|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci(?:s[eé]is|siete|ocho|nueve)|veinte|veinti(?:un[ao]|[uú]n|d[oó]s|tr[eé]s|cuatro)|[0-9]+)|corrige|corrijo|correcci[oó]n|sino|mejor|" +
  "borra|reprograma|modifica|anula|luego|adem[aá]s|tal|vez|duda)(?![\\p{L}\\p{N}_]))[a-záéíóúñü0-9]+";
const dictatedField = dictatedWord + "(?:\\s+" + dictatedWord + "){0,11}";
const dictatedHeader =
  "^(?:por\\s+favor,?\\s+)?(?:crea|agenda|ag[eé]ndame|programa|reserva)\\s+" +
  "(?:una\\s+cita\\s+titulada\\s+)?(" +
  dictatedField +
  ")" +
  "\\s+(?:para\\s+)?(" +
  futureDayPattern +
  "|el\\s+(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}\\s+de\\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\\s+de\\s+[0-9]{4}))\\s+a\\s+las?\\s+" +
  "((?:[01][0-9]|2[0-3]):[0-5][0-9]|(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|[1-9]|1[0-2])" +
  "(?:\\s+y\\s+(?:cuarto|media))?\\s+de\\s+la\\s+(?:ma[ñn]ana|tarde|noche))" +
  "(?:\\s+durante\\s+" +
  durationPattern +
  ")?";
// Only suggest a rewrite for one activity, one relative day and one
// unambiguous clock. The user reviews the completed instruction before sending.
const spokenClock = String.raw`(?:[01]\d|2[0-3]):[0-5]\d|(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|[1-9]|1[0-2])(?:\s+y\s+(?:cuarto|media))?\s+de\s+la\s+(?:ma[ñn]ana|tarde|noche)`;
export const spokenCreationDay = String.raw`(?:¡?hola(?:,?\s+ari)?[!,.:]?\s+)?¿?(?:(?:por\s+favor,?\s+)?(?:crea|agenda|ag[eé]ndame|programa|reserva)|(?:quiero|necesito|quisiera|me\s+gustar[ií]a)|(?:puedes|podr[ií]as|quiero|necesito|quisiera|me\s+ayudas\s+a)\s+(?:crear|agendar|programar|reservar)(?:me)?)\s+una\s+cita\s+(?:para\s+)?(?<day>${futureDayPattern})`;
const dateFirst = new RegExp(
  String.raw`^${spokenCreationDay}\s+a\s*las?\s+(?<time>${spokenClock}),?\s+(?:voy\s+a\s+(?:ir\s+a\s+)?|para\s+)(?<purpose>.+?)(?:\s+a\s*las?\s+\k<time>)?\.?$`,
  "iu",
);
const dictatedSuffix =
  "(?:\\s+modalidad\\s+(presencial|virtual|telef[oó]nica))?(?:\\s+direcci[oó]n\\s+(" +
  dictatedField +
  "))?$";
const dictatedPrefix = new RegExp(
  dictatedHeader +
    "(?:\\s+para\\s+(" +
    dictatedField +
    "))?(?:\\s+en\\s+(" +
    dictatedField +
    "))?" +
    dictatedSuffix,
  "diu",
);
const dictatedPlaceFirst = new RegExp(
  dictatedHeader +
    "\\s+en\\s+(" +
    dictatedField +
    ")\\s+para\\s+(" +
    dictatedField +
    ")" +
    dictatedSuffix,
  "diu",
);
const dictatedValue = new RegExp("^" + dictatedField + "$", "iu");
const dictatedPlace = new RegExp(
  "\\s+en\\s+(" + dictatedField + ")(?=\\s+modalidad\\s+|$)",
  "iu",
);

type Prefix = {
  title: boolean;
  date: string;
  time: string;
  reason: boolean;
  place: boolean;
  dictated: boolean;
  placeStart?: number;
  mode?: "presencial" | "virtual" | "telefónica";
  address?: boolean;
  purpose?: string;
  titleSpan?: { start: number; end: number };
  missingAnswer?: "reason" | "place";
};
function safeDictatedTitle(title: string) {
  return (
    dictatedValue.test(title) &&
    /\p{L}/u.test(title) &&
    !/^(?:(?:un|una|la|el|mi)\s+)?(?:cita|reuni[oó]n|evento|actividad|turno|espacio)$/iu.test(
      title,
    ) &&
    !/(?:^|\s)(?:con|sin|entre|tambi[eé]n|despu[eé]s|calendario|recordatorio|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|horas?|minutos?|semanas?|d[ií]as?|presencial|virtual|telef[oó]nica|diaria|semanal|mensualmente|privado|compartido|\d+)(?=\s|$)|(?:^|\s)(?:el|la|a|de|y|por)$/iu.test(
      title,
    )
  );
}
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4)),
    month = Number(value.slice(5, 7)),
    day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return (
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <=
      [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  );
}
function parsePrefix(text: string): Prefix | null {
  if (
    typeof text !== "string" ||
    Array.from(text).length > 512 ||
    /[\r\n]/.test(text)
  )
    return null;
  const spoken = dateFirst.exec(text)?.groups;
  if (spoken && safeDictatedTitle(spoken.purpose)) {
    const { day, time, purpose } = spoken;
    if (
      /\d|\b(?:alas?|las|y|pero)\b/iu.test(purpose) ||
      (/^(?:doce|12)\b/iu.test(time)
        ? /ma[ñn]ana$/iu.test(time)
        : /noche$/iu.test(time))
    )
      return null;
    return {
      title: false,
      date: day,
      time,
      reason: false,
      place: false,
      dictated: false,
      purpose: purpose.replace(/\bami(?=\s)/gu, "a mi"),
    };
  }
  const alternate = dictatedPlaceFirst.exec(text);
  const dictated = alternate ?? dictatedPrefix.exec(text);
  if (dictated) {
    const title = dictated[1];
    const generic = /^una\s+cita$/iu.test(title);
    if (
      (!generic && !safeDictatedTitle(title)) ||
      /(?:^|\s)(?:con|propietario|titular|asistente|contacto|delegad[ao]|privad[ao]|compartid[ao]|visibilidad|cada|diariamente|semanalmente|mensualmente|anualmente|repetir|recurrente)(?=\s|$)/iu.test(
        text,
      )
    )
      return null;
    const date = dictated[2];
    if (/^el\s+/iu.test(date)) {
      const raw = date.replace(/^el\s+/iu, "").toLowerCase();
      const civil =
        /^(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+de\s+(\d{4})$/u.exec(
          raw,
        );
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
      const iso = civil
        ? `${civil[3]}-${String(months.indexOf(civil[2]) + 1).padStart(2, "0")}-${civil[1].padStart(2, "0")}`
        : raw;
      if (!validDate(iso)) return null;
    }
    // Only twelve at night is accepted; other night hours and twelve in the
    // morning remain ambiguous under the backend's literal-clock rules.
    const clock = dictated[3].toLowerCase().replace(/\s+/gu, " ");
    if (
      /\b(?:doce|12)(?: y (?:cuarto|media))? de la ma[ñn]ana$/u.test(clock) ||
      /\b(?!(?:doce|12)\b)(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|[1-9]|1[01])(?: y (?:cuarto|media))? de la noche$/u.test(
        clock,
      )
    )
      return null;
    const mode = dictated[6]
      ?.toLowerCase()
      .replace("telefonica", "telefónica") as Prefix["mode"];
    const reason = alternate ? dictated[5] : dictated[4];
    const place = alternate ? dictated[4] : dictated[5];
    if (dictated[7] && mode !== "presencial") return null;
    const missingAnswer =
      mode && Boolean(reason) !== Boolean(place)
        ? reason
          ? "place"
          : "reason"
        : undefined;
    if (mode && !reason && !place) return null;
    if (missingAnswer === "reason" && mode === "presencial" && !dictated[7])
      return null;
    if (
      generic &&
      (!reason || !place || !mode || (mode === "presencial" && !dictated[7]))
    )
      return null;
    const titleRange = generic ? dictated.indices?.[1] : undefined;
    if (generic && !titleRange) return null;
    const titleSpan = titleRange
      ? { start: titleRange[0], end: titleRange[1] }
      : undefined;
    return {
      title: !generic,
      date: dictated[2],
      time: dictated[3],
      reason: Boolean(reason),
      place: Boolean(place),
      dictated: true,
      mode,
      address: Boolean(dictated[7]),
      titleSpan,
      missingAnswer,
      placeStart:
        place && !alternate ? dictatedPlace.exec(text)?.index : undefined,
    };
  }
  const match = prefixPattern.exec(text);
  if (!match) return null;
  const hasTitle = Boolean(match[2] || match[3] || match[4]);
  if (!hasTitle && (!/\buna\s+cita$/iu.test(match[1]) || match[5] || match[6]))
    return null;
  const title = match[2] ?? match[3] ?? match[4];
  if (hasTitle && (!title.trim() || title !== title.trim())) return null;
  if (match[5] && !validDate(match[5])) return null;
  if (match[7] && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(match[7])) return null;
  if (match[7] && /\s$/u.test(text)) return null;
  return {
    title: hasTitle,
    date: match[5] ?? match[6] ?? "",
    time: match[7] ?? "",
    reason: false,
    place: false,
    dictated: false,
  };
}

function AnswerDraft({
  text,
  locale,
  onApply,
  prefix,
}: {
  text: string;
  locale: Locale;
  onApply: (text: string) => void;
  prefix: Prefix;
}) {
  const [answer, setAnswer] = useState("");
  const spanish = locale === "es-MX";
  const isPlace = prefix.missingAnswer === "place";
  const grammar = new RegExp(
    "^El\\s+" +
      (isPlace ? "lugar" : "motivo") +
      "(?:\\s+que\\s+faltaba)?\\s+es\\s+(" +
      dictatedField +
      ")" +
      (isPlace ? "(?:,\\s+direcci[oó]n\\s+(" + dictatedField + "))?" : "") +
      "\\.?$",
    "iu",
  );
  const match = grammar.exec(answer);
  const address = match && isPlace ? match[2] : undefined;
  const addressValid =
    !isPlace ||
    (prefix.mode === "presencial"
      ? Boolean(prefix.address) !== Boolean(address)
      : !address);
  const preview = text + ". " + answer;
  const unclear =
    /(?:^|\s)(?:con|sin|entre|y|tambi[eé]n|despu[eé]s|pero|salvo|excepto|presencial|virtual|telef[oó]nica|si|pendiente|por\s+definir)(?=\s|$)/iu;
  const ready =
    !!match &&
    !match.slice(1).some((v) => v && unclear.test(v)) &&
    addressValid &&
    Array.from(preview).length <= 512;
  const example = isPlace
    ? prefix.mode === "presencial" && !prefix.address
      ? "El lugar es la oficina, dirección calle de los Pinos 44."
      : "El lugar es la oficina."
    : "El motivo es revisar las cuentas.";
  return (
    <section
      aria-label={spanish ? "Completar aclaración" : "Complete clarification"}
    >
      <label>
        {spanish ? "Respuesta de aclaración" : "Clarification response"}
        <input
          value={answer}
          placeholder={example}
          maxLength={512}
          onChange={(event) => setAnswer(event.target.value)}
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
    </section>
  );
}

function Draft({
  text,
  locale,
  onApply,
  prefix,
}: {
  text: string;
  locale: Locale;
  onApply: (text: string) => void;
  prefix: Prefix;
}) {
  const t = copy[locale];
  const purpose = prefix.purpose ?? "";
  const [title, setTitle] = useState(
    purpose.charAt(0).toUpperCase() + purpose.slice(1),
  );
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState(purpose);
  const [place, setPlace] = useState("");
  const [mode, setMode] = useState<
    "" | "presencial" | "virtual" | "telefónica"
  >("");
  const [address, setAddress] = useState("");
  const safeTitle = (value: string) =>
    Boolean(value.trim()) && !/["«»“”;\r\n]/.test(value);
  const safeField = (value: string) =>
    Boolean(value.trim()) &&
    !/[,;\r\n]/.test(value) &&
    !/\b(?:no|nunca|jamás|quizá|quizás|tal vez|no sé|duda)\b/iu.test(value);
  let preview = text;
  const append = (value: string) => {
    preview += (/\s$/u.test(preview) ? "" : " ") + value;
  };
  if (prefix.purpose)
    preview = `Crea una cita titulada «${title.trim()}» ${prefix.date} a las ${prefix.time}`;
  else if (prefix.titleSpan && title.trim())
    preview =
      text.slice(0, prefix.titleSpan.start) +
      title.trim() +
      text.slice(prefix.titleSpan.end);
  else if (!prefix.title && title.trim()) append(`titulada «${title.trim()}»`);
  if (!prefix.date && date) append(`el ${date}`);
  if (!prefix.time && time) append(`a las ${time}`);
  if (!prefix.reason && reason.trim()) {
    if (prefix.dictated && prefix.placeStart !== undefined)
      preview =
        preview.slice(0, prefix.placeStart) +
        ` para ${reason.trim()}` +
        preview.slice(prefix.placeStart);
    else
      preview += prefix.dictated
        ? ` para ${reason.trim()}`
        : `, motivo: ${reason.trim()}`;
  }
  if (!prefix.place && place.trim())
    preview += prefix.dictated
      ? ` en ${place.trim()}`
      : `, lugar: ${place.trim()}`;
  const selectedMode = prefix.mode ?? mode;
  if (!prefix.mode && mode)
    preview += prefix.dictated ? ` modalidad ${mode}` : `, modalidad: ${mode}`;
  if (selectedMode === "presencial" && !prefix.address && address.trim())
    preview += prefix.dictated
      ? ` dirección ${address.trim()}`
      : `, dirección: ${address.trim()}`;
  const validField = (value: string) =>
    prefix.dictated ? dictatedValue.test(value.trim()) : safeField(value);
  const ready =
    (prefix.title ||
      (prefix.titleSpan
        ? safeDictatedTitle(title.trim())
        : safeTitle(title))) &&
    (Boolean(prefix.date) || validDate(date)) &&
    (Boolean(prefix.time) || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) &&
    (prefix.reason || validField(reason)) &&
    (prefix.place || validField(place)) &&
    Boolean(selectedMode) &&
    (selectedMode !== "presencial" || prefix.address || validField(address)) &&
    Array.from(preview).length <= 512;
  const titleField = !prefix.title && (
    <label>
      {t.title}
      <input
        value={title}
        maxLength={150}
        onChange={(event) => setTitle(event.target.value)}
      />
    </label>
  );
  const reasonField = !prefix.reason && (
    <label>
      {t.reason}
      <input
        value={reason}
        maxLength={150}
        onChange={(event) => setReason(event.target.value)}
      />
    </label>
  );
  return (
    <section aria-label={t.heading} className="assistant-draft">
      <h3>{t.heading}</h3>
      {prefix.purpose ? (
        <details>
          <summary>
            {title || t.title} ·{" "}
            {locale === "es-MX"
              ? "Editar título y motivo"
              : "Edit title and reason"}
          </summary>
          {titleField}
          {reasonField}
        </details>
      ) : (
        titleField
      )}
      {!prefix.date && (
        <label>
          {t.date}
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
      )}
      {!prefix.time && (
        <label>
          {t.time}
          <input
            type="time"
            step={60}
            value={time}
            onChange={(event) => setTime(event.target.value)}
          />
        </label>
      )}
      {!prefix.purpose && reasonField}
      {!prefix.place && (
        <label>
          {t.place}
          <input
            value={place}
            maxLength={150}
            onChange={(event) => setPlace(event.target.value)}
          />
        </label>
      )}
      {!prefix.mode && (
        <label>
          {t.mode}
          <select
            value={mode}
            onChange={(event) => setMode(event.target.value as typeof mode)}
          >
            <option value="">{t.select}</option>
            <option value="presencial">{t.inPerson}</option>
            <option value="virtual">{t.virtual}</option>
            <option value="telefónica">{t.phone}</option>
          </select>
        </label>
      )}
      {selectedMode === "presencial" && !prefix.address && (
        <label>
          {t.address}
          <input
            value={address}
            maxLength={150}
            onChange={(event) => setAddress(event.target.value)}
          />
        </label>
      )}
      {prefix.purpose ? (
        <details>
          <summary>{t.preview}</summary>
          <p aria-live="polite">{preview}</p>
        </details>
      ) : (
        <>
          <p>{t.preview}</p>
          <p aria-live="polite">{preview}</p>
        </>
      )}
      <button
        type="button"
        disabled={!ready}
        onClick={() => {
          if (ready) onApply(preview);
        }}
      >
        {t.apply}
      </button>
    </section>
  );
}

/** Completes a narrowly recognized prefix; it never submits or confirms it. */
export function NluCreationDraft({
  text,
  locale,
  onApply,
}: {
  text: string;
  locale: Locale;
  onApply: (text: string) => void;
}) {
  const prefix = parsePrefix(text);
  return prefix ? (
    prefix.missingAnswer ? (
      <AnswerDraft
        key={text}
        text={text}
        locale={locale}
        onApply={onApply}
        prefix={prefix}
      />
    ) : (
      <Draft
        key={text}
        text={text}
        locale={locale}
        onApply={onApply}
        prefix={prefix}
      />
    )
  ) : null;
}
