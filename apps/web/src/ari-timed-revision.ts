type TimedReview = {
  title: string;
  reason: string;
  place: string;
  address?: string;
  modality: string;
  priority: string;
  startsAt: string;
  endsAt?: string;
  timeZone: string;
};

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

const modes: Record<string, string> = {
  IN_PERSON: "presencial",
  VIRTUAL: "virtual",
  PHONE: "telefónica",
};

function safeField(text: string) {
  return !!text.trim() && !/[,;"«»“”\r\n]/u.test(text);
}

/** Edit a proposed instruction only. The server validates and issues a fresh proposal. */
export function reviseAriTime(
  review: TimedReview,
  speech: string,
  alternative?: string,
) {
  const normalized = speech
    .trim()
    .toLocaleLowerCase("es-MX")
    .replace(/^(?:oye,?\s+)?(?:ari,?\s+)?(?:porfa(?:vor)?,?\s+)?/u, "")
    .replace(
      /^(?:no,\s*mejor|quise decir|perd[oó]n,? era|mejor que quede|m[eé]jor|mejro)\s+/u,
      "mejor ",
    )
    .replace(/\s+(?:porfa|por favor)[.!]?$/u, "")
    .replace(/\s+/gu, " ");
  const day =
    /^(?:mejor|p[aá]sala|c[aá]mbiala|solo cambia el d[ií]a)(?: para)?(?: el)? (\d{4}-\d\d-\d\d|\d{1,2} de [a-z]+ de \d{4})(?:,? (?:a la misma hora|sin cambiar la hora))?\.?$/u.exec(
      normalized,
    );
  const match =
    /^(?:confirmo(?: la cita| cita)?,\s*(?:pero\s+)?)?(?:mejor\s+(?:c[aá]mbiala\s+)?|c[aá]mbiala?\s+|(?:pero\s+)?)(?:a\s+las?\s+)((?:[01]\d|2[0-3]):[0-5]\d|[\p{L}\d]+(?:\s+y\s+(?:media|cuarto))?\s+de\s+la\s+(?:mañana|tarde|noche))\.?$/iu.exec(
      normalized,
    );
  const correction = /^dije (?:por la|de la) (mañana|tarde|noche)\.?$/iu.exec(
    speech.trim(),
  );
  if (!match && !correction && !alternative && !day) return;
  const mode = Object.hasOwn(modes, review.modality)
    ? modes[review.modality]
    : undefined;
  if (
    !mode ||
    review.priority !== "NORMAL" ||
    ![review.title, review.reason, review.place].every(safeField) ||
    (review.address !== undefined && !safeField(review.address)) ||
    (mode === "presencial" && !review.address)
  )
    return;

  const start = Date.parse(review.startsAt);
  if (!Number.isFinite(start)) return;
  let date: Record<string, string>;
  try {
    date = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: review.timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(alternative ? Date.parse(alternative) : start)
        .map(({ type, value }) => [type, value]),
    );
  } catch {
    return;
  }
  let time = match?.[1].toLocaleLowerCase("es-MX") ?? "";
  if (day && !alternative) {
    const parts = day[1].split(" de ");
    const months =
      "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(
        " ",
      );
    const iso =
      parts.length === 1
        ? day[1]
        : [
            parts[2],
            String(months.indexOf(parts[1]) + 1).padStart(2, "0"),
            parts[0].padStart(2, "0"),
          ].join("-");
    const parsed = new Date(iso + "T00:00:00Z");
    if (
      !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== iso
    )
      return;
    [date.year, date.month, date.day] = iso.split("-");
    time = date.hour + ":" + date.minute;
  } else if (alternative) {
    time = date.hour + ":" + date.minute;
  } else if (correction) {
    const previousHour = Number(date.hour);
    const morning = correction[1].toLocaleLowerCase("es-MX") === "mañana";
    const corrected = (previousHour % 12) + (morning ? 0 : 12);
    time = String(corrected).padStart(2, "0") + ":" + date.minute;
  } else if (!time.includes(":")) {
    const [words, period] = time.split(" de la ");
    const [hourWord, fraction] = words.split(" y ");
    const hour = hours.indexOf(hourWord) + 1 || Number(hourWord);
    if (
      !Number.isInteger(hour) ||
      hour < 1 ||
      hour > 12 ||
      (hour === 12 && period === "mañana")
    )
      return;
    time =
      String((hour % 12) + (period === "mañana" ? 0 : 12)).padStart(2, "0") +
      ":" +
      (fraction === "media" ? "30" : fraction === "cuarto" ? "15" : "00");
  }
  let duration = "";
  if (review.endsAt) {
    const minutes = (Date.parse(review.endsAt) - start) / 60000;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 999) return;
    duration =
      minutes === 1 ? " durante 1 minuto" : " durante " + minutes + " minutos";
  }
  const command =
    "Crea una cita titulada «" +
    review.title +
    "» el " +
    date.year +
    "-" +
    date.month +
    "-" +
    date.day +
    " a las " +
    time +
    duration +
    ", motivo: " +
    review.reason +
    ", lugar: " +
    review.place +
    ", modalidad: " +
    mode +
    (review.address ? ", dirección: " + review.address : "");
  return Array.from(command).length <= 512 ? command : undefined;
}
