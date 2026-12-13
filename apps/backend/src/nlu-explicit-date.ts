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

/** Resolve a relative Spanish day in the user's zone, using the supplied clock. */
export function relativeDate(value:string, zone:string, now:Date):string|null {
  const relative=value.toLowerCase().replace(/\s+/g," ").replace(/ñ/g,"n");
  const offsets:Record<string,number>={hoy:0,manana:1,"pasado manana":2};
  if (!Object.hasOwn(offsets,relative) || !(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  try {
    if (!/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone)) return null;
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
    const get=(type:string)=>parts.find(part=>part.type===type)?.value;
    const today=`${get("year")}-${get("month")}-${get("day")}`;
    if (!civilDate.safeParse(today).success) return null;
    const day=new Date(`${today}T00:00:00.000Z`);
    day.setUTCDate(day.getUTCDate()+offsets[relative]);
    const resolved=day.toISOString().slice(0,10);
    return civilDate.safeParse(resolved).success ? resolved : null;
  } catch { return null; }
}
