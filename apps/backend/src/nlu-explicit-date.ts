import { civilDate } from "./civil-temporal.js";

const months=["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
export const explicitDatePattern=String.raw`(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}\s+de\s+(?:${months.join("|")})\s+de\s+[0-9]{4})`;

/** Resolve only a complete literal date; reject invalid calendar days. */
export function explicitDate(value:string):string|null {
  const normalized=value.toLowerCase().replace(/\s+/g," ");
  const spanish=/^(\d{1,2}) de ([a-z]+) de (\d{4})$/.exec(normalized);
  const month=spanish ? months.indexOf(spanish[2])+1 : 0;
  const iso=spanish && month ? `${spanish[3]}-${String(month).padStart(2,"0")}-${spanish[1].padStart(2,"0")}` : normalized;
  return civilDate.safeParse(iso).success ? iso : null;
}
