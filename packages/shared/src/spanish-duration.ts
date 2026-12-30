// The preview can match this literal. Only the backend resolves an end instant.
const minuteWord = String.raw`(?:quince|veinte|treinta|cuarenta(?:\s+y\s+cinco)?)`;
const hourWord =
  "(?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)";
const plural = String.raw`(?:[2-9]|[1-9][0-9]{1,2})`;
const hours = String.raw`(?:(?:una|1)\s+hora|(?:${plural}|${hourWord})\s+horas)`;
const added = String.raw`(?:media|cuarto|(?:[2-9]|[1-9][0-9]|${minuteWord})\s+minutos)`;
const minutes = String.raw`(?:(?:un|1)\s+minuto|(?:${plural}|${minuteWord})\s+minutos)`;
export const durationPattern = String.raw`(?:media\s+hora|(?:un\s+)?cuarto\s+de\s+hora|${hours}(?:\s+y\s+${added})?|${minutes})`;
