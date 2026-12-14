import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { civilDate } from "./civil-temporal.js";
import { explicitDate, explicitDatePattern } from "./nlu-explicit-date.js";

const candidate=z.strictObject({intent:z.literal("QUERY_EVENTS"),dateText:z.string().min(1).max(40),throughText:z.string().min(1).max(40).optional()});
const control=z.strictObject({
  timeZone:z.string().min(1).max(100),
  visibility:z.enum(["PRIVATE","SHARED"]).optional(),
});
// Only whole-day questions about the authenticated user's own agenda.
const query=/^¿?\s*(?:qu[eé]\s+(?:tengo(?:\s+(?:en\s+mi\s+agenda|agendado|programado))?|citas\s+tengo|hay\s+en\s+mi\s+agenda)|tengo\s+citas|dime\s+qu[eé]\s+citas\s+tengo|cu[aá]les\s+son\s+mis\s+citas|c[oó]mo\s+(?:est[aá]\s+mi\s+agenda|tengo\s+la\s+agenda)|(?:mu[eé]strame|consulta|ens[eé][ñn]ame|ver|quiero\s+ver)\s+(?:mi\s+agenda|mis\s+citas))/u.source;
const day=String.raw`(hoy|ma[ñn]ana|pasado\s+ma[ñn]ana|ayer|${explicitDatePattern})`;
const grammar=new RegExp(query+String.raw`(?:\s+(?:de|del|el|para(?:\s+el)?))?\s+${day}\s*[?.!]?$`,"iu");
const ranges=[
  [/entre\s+(?:el\s+)?/u,/\s+y\s+(?:el\s+)?/u],
  [/desde\s+(?:el\s+)?/u,/\s+hasta\s+(?:el\s+)?/u],
  [/del\s+/u,/\s+al\s+/u],[/de\s+/u,/\s+a\s+/u],
].map(([start,connector])=>new RegExp(query+String.raw`\s+${start.source}${day}${connector.source}${day}\s*[?.!]?$`,"iu"));

function resolveDay(literal:string,today:string) {
  const raw=literal.toLocaleLowerCase("es").replace(/\s+/g," ").replace(/ñ/g,"n");
  if (/^\d/.test(raw)) return explicitDate(raw);
  const offset:Record<string,number>={ayer:-1,hoy:0,manana:1,"pasado manana":2};
  if (!Object.hasOwn(offset,raw)) return null;
  const value=new Date(`${today}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate()+offset[raw]);
  const date=value.toISOString().slice(0,10);
  return civilDate.safeParse(date).success ? date : null;
}
const unavailable={status:"unavailable"} as const;
const invalid={status:"invalid"} as const;
type Timed={title:string;starts_at:Date;ends_at:Date|null};
type Civil={title:string;temporal_type:"ALL_DAY"|"DATE_ONLY";start_date:string;end_date:string|null};

/** Authenticated own-calendar read; recurrence projections are not included. */
export async function readOwnedDay(db:PrismaClient,token:unknown,
  scope:{actorId:string;sessionId:string;ownerId:string},text:string,prediction:unknown,
  controls:unknown,clock:()=>Date,referenceMs?:number) {
  const parsed=candidate.safeParse(prediction), settings=control.safeParse(controls);
  if (typeof text!=="string" || text.length>1024 || !parsed.success || !settings.success ||
      !scope || typeof scope.actorId!=="string" || typeof scope.sessionId!=="string" ||
      scope.actorId!==scope.ownerId) return invalid;
  if (/[\r\n]/.test(text)) return invalid;
  const match=parsed.data.throughText===undefined ? grammar.exec(text.trim())
    : ranges.map(pattern=>pattern.exec(text.trim())).find(Boolean);
  if (!match || match[1]!==parsed.data.dateText || match[2]!==parsed.data.throughText) return invalid;
  const zone=settings.data.timeZone;
  let today:string;
  try {
    if (!/^(?:UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+.-]+)+)$/.test(zone)) return invalid;
    const formatter=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
    const parts=formatter.formatToParts(referenceMs ?? clock());
    const get=(type:string)=>parts.find(part=>part.type===type)?.value;
    today=`${get("year")}-${get("month")}-${get("day")}`;
    if (!civilDate.safeParse(today).success) return invalid;
  } catch { return invalid; }
  const date=resolveDay(match[1],today);
  const through=match[2] ? resolveDay(match[2],today) : date;
  if (!date || !through || through<date) return invalid;
  try {
    return await db.$transaction(async tx=>{
      const actor=await authenticateAccessToken(tx,token,clock);
      if (!actor || actor.userId!==scope.actorId || actor.sessionId!==scope.sessionId) return unavailable;
      const calendar=await tx.calendar.findUnique({where:{ownerId:actor.userId},select:{id:true}});
      if (!calendar) return unavailable;
      // PostgreSQL converts each local midnight independently, preserving DST transitions.
      const timed=await tx.$queryRaw<Timed[]>`
        SELECT title, starts_at, ends_at FROM timed_appointments
        WHERE owner_id=${actor.userId}::uuid AND calendar_id=${calendar.id}::uuid
          AND deleted_at IS NULL AND cancelled_at IS NULL
          AND starts_at < ((${through}::date + 1)::timestamp AT TIME ZONE ${zone})
          AND (ends_at > (${date}::date::timestamp AT TIME ZONE ${zone}) OR starts_at >= (${date}::date::timestamp AT TIME ZONE ${zone}))
        ORDER BY starts_at, id LIMIT 51`;
      const civil=await tx.$queryRaw<Civil[]>`
        SELECT title, temporal_type, to_char(start_date,'YYYY-MM-DD') AS start_date,
          to_char(end_date,'YYYY-MM-DD') AS end_date FROM civil_appointments
        WHERE owner_id=${actor.userId}::uuid AND calendar_id=${calendar.id}::uuid
          AND deleted_at IS NULL AND cancelled_at IS NULL AND start_date <= ${through}::date
          AND ((temporal_type='DATE_ONLY' AND start_date>=${date}::date)
            OR (temporal_type='ALL_DAY' AND end_date>${date}::date))
        ORDER BY start_date, id LIMIT 51`;
      const current=await authenticateAccessToken(tx,token,clock);
      if (!current || current.userId!==actor.userId || current.sessionId!==actor.sessionId) return unavailable;
      const items=[...timed.map(row=>({kind:"TIMED" as const,title:row.title,startsAt:row.starts_at.toISOString(),
        ...(row.ends_at ? {endsAt:row.ends_at.toISOString()} : {})})),
      ...civil.map(row=>({kind:row.temporal_type,title:row.title,startDate:row.start_date,
        ...(row.end_date ? {endDate:row.end_date} : {})}))].slice(0,50);
      return {status:"ok" as const,date,...(match[2] ? {throughDate:through} : {}),timeZone:zone,items,partial:true};
    });
  } catch { return unavailable; }
}
