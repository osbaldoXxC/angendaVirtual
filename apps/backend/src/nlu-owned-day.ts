import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { civilDate } from "./civil-temporal.js";

const candidate=z.strictObject({intent:z.literal("QUERY_EVENTS"),dateText:z.string()});
const control=z.strictObject({
  timeZone:z.string().min(1).max(100),
  visibility:z.enum(["PRIVATE","SHARED"]).optional(),
});
const grammar=/^¿?\s*(?:qu[eé]\s+(?:tengo(?:\s+en\s+mi\s+agenda)?|citas\s+tengo)(?:\s+el)?|(?:mu[eé]strame\s+mi\s+agenda|consulta\s+mis\s+citas)(?:\s+(?:de|del|para))?)\s+(hoy|ma[ñn]ana|pasado\s+ma[ñn]ana|ayer|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+de\s+[0-9]{4})\s*[?.!]?$/iu;
const months=["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const unavailable={status:"unavailable"} as const;
const invalid={status:"invalid"} as const;
type Timed={title:string;starts_at:Date;ends_at:Date|null};
type Civil={title:string;temporal_type:"ALL_DAY"|"DATE_ONLY";start_date:string;end_date:string|null};

/** Authenticated own-calendar read; recurrence projections are not included. */
export async function readOwnedDay(db:PrismaClient,token:unknown,
  scope:{actorId:string;sessionId:string;ownerId:string},text:string,prediction:unknown,
  controls:unknown,clock:()=>Date) {
  const parsed=candidate.safeParse(prediction), settings=control.safeParse(controls);
  if (typeof text!=="string" || text.length>1024 || !parsed.success || !settings.success ||
      !scope || typeof scope.actorId!=="string" || typeof scope.sessionId!=="string" ||
      scope.actorId!==scope.ownerId) return invalid;
  if (/[\r\n]/.test(text)) return invalid;
  const match=grammar.exec(text.trim());
  if (!match || match[1]!==parsed.data.dateText) return invalid;
  const zone=settings.data.timeZone;
  let today:string;
  try {
    if (!/^(?:UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+.-]+)+)$/.test(zone)) return invalid;
    const formatter=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
    const parts=formatter.formatToParts(clock());
    const get=(type:string)=>parts.find(part=>part.type===type)?.value;
    today=`${get("year")}-${get("month")}-${get("day")}`;
    if (!civilDate.safeParse(today).success) return invalid;
  } catch { return invalid; }
  const raw=match[1].toLocaleLowerCase("es").replace(/\s+/g," ").replace(/ñ/g,"n");
  let date:string;
  if (/^\d/.test(raw)) {
    const spanish=/^(\d{1,2}) de ([a-z]+) de (\d{4})$/.exec(raw);
    date=spanish ? `${spanish[3]}-${String(months.indexOf(spanish[2])+1).padStart(2,"0")}-${spanish[1].padStart(2,"0")}` : raw;
  }
  else {
    const offset:Record<string,number>={ayer:-1,hoy:0,manana:1,"pasado manana":2};
    const day=new Date(`${today}T00:00:00.000Z`);
    day.setUTCDate(day.getUTCDate()+offset[raw]);
    date=day.toISOString().slice(0,10);
  }
  if (!civilDate.safeParse(date).success) return invalid;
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
          AND starts_at < ((${date}::date + 1)::timestamp AT TIME ZONE ${zone})
          AND (ends_at > (${date}::date::timestamp AT TIME ZONE ${zone}) OR starts_at >= (${date}::date::timestamp AT TIME ZONE ${zone}))
        ORDER BY starts_at, id LIMIT 51`;
      const civil=await tx.$queryRaw<Civil[]>`
        SELECT title, temporal_type, to_char(start_date,'YYYY-MM-DD') AS start_date,
          to_char(end_date,'YYYY-MM-DD') AS end_date FROM civil_appointments
        WHERE owner_id=${actor.userId}::uuid AND calendar_id=${calendar.id}::uuid
          AND deleted_at IS NULL AND cancelled_at IS NULL AND start_date <= ${date}::date
          AND ((temporal_type='DATE_ONLY' AND start_date=${date}::date)
            OR (temporal_type='ALL_DAY' AND end_date>${date}::date))
        ORDER BY start_date, id LIMIT 51`;
      const current=await authenticateAccessToken(tx,token,clock);
      if (!current || current.userId!==actor.userId || current.sessionId!==actor.sessionId) return unavailable;
      const items=[...timed.map(row=>({kind:"TIMED" as const,title:row.title,startsAt:row.starts_at.toISOString(),
        ...(row.ends_at ? {endsAt:row.ends_at.toISOString()} : {})})),
      ...civil.map(row=>({kind:row.temporal_type,title:row.title,startDate:row.start_date,
        ...(row.end_date ? {endDate:row.end_date} : {})}))].slice(0,50);
      return {status:"ok" as const,date,timeZone:zone,items,partial:true};
    });
  } catch { return unavailable; }
}
