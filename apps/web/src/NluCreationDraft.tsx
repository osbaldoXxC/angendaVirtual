import { useState } from "react";
import type { Locale } from "./messages";

const copy = {
  "es-MX": {heading:"Completa los datos de la cita", title:"Título", date:"Fecha (AAAA-MM-DD)", time:"Hora",
    reason:"Motivo", place:"Lugar", mode:"Modalidad", select:"Selecciona una opción", inPerson:"Presencial",
    virtual:"Virtual", phone:"Telefónica", address:"Dirección", preview:"Vista previa", apply:"Usar instrucción completa"},
  "en-US": {heading:"Complete the appointment details", title:"Title", date:"Date (YYYY-MM-DD)", time:"Time",
    reason:"Reason", place:"Place", mode:"Mode", select:"Select an option", inPerson:"In person",
    virtual:"Virtual", phone:"Phone", address:"Address", preview:"Preview", apply:"Use complete instruction"},
} as const;

// A complete, deliberately narrow prefix: nothing after the recognized data is discarded.
const prefixPattern=/^((?:crea|agenda|programa)(?:\s+una\s+cita(?:\s+titulada)?)?)(?:\s+(?:"([^"«»“”;\r\n]+)"|«([^"«»“”;\r\n]+)»|“([^"«»“”;\r\n]+)”))?(?:\s+(?:el\s+(\d{4}-\d{2}-\d{2})|(hoy|(?:pasado\s+)?ma[ñn]ana))(?:\s+a\s+las\s+(\d{2}:\d{2}))?)?\s*$/iu;

type Prefix={title:boolean; date:string; time:string};
function validDate(value:string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year=Number(value.slice(0,4)), month=Number(value.slice(5,7)), day=Number(value.slice(8,10));
  const leap=year%4===0 && (year%100!==0 || year%400===0);
  return year>=1 && month>=1 && month<=12 && day>=1 && day<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
}
function parsePrefix(text:string):Prefix|null {
  if (typeof text!=="string" || text.length>512 || /[\r\n]/.test(text)) return null;
  const match=prefixPattern.exec(text);
  if (!match) return null;
  const hasTitle=Boolean(match[2] || match[3] || match[4]);
  if (!hasTitle && (!/\buna\s+cita$/iu.test(match[1]) || match[5] || match[6])) return null;
  const title=match[2] ?? match[3] ?? match[4];
  if (hasTitle && (!title.trim() || title!==title.trim())) return null;
  if (match[5] && !validDate(match[5])) return null;
  if (match[7] && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(match[7])) return null;
  if (match[7] && /\s$/u.test(text)) return null;
  return {title:hasTitle,date:match[5] ?? match[6] ?? "",time:match[7] ?? ""};
}

function Draft({text,locale,onApply,prefix}:{text:string;locale:Locale;onApply:(text:string)=>void;prefix:Prefix}) {
  const t=copy[locale];
  const [title,setTitle]=useState("");
  const [date,setDate]=useState("");
  const [time,setTime]=useState("");
  const [reason,setReason]=useState("");
  const [place,setPlace]=useState("");
  const [mode,setMode]=useState<""|"presencial"|"virtual"|"telefónica">("");
  const [address,setAddress]=useState("");
  const safeTitle=(value:string)=>Boolean(value.trim()) && !/["«»“”;\r\n]/.test(value);
  const safeField=(value:string)=>Boolean(value.trim()) && !/[,;\r\n]/.test(value) &&
    !/\b(?:no|nunca|jamás|quizá|quizás|tal vez|no sé|duda)\b/iu.test(value);
  let preview=text;
  const append=(value:string)=>{preview+=(/\s$/u.test(preview)?"":" ")+value;};
  if (!prefix.title && title.trim()) append(`titulada «${title.trim()}»`);
  if (!prefix.date && date) append(`el ${date}`);
  if (!prefix.time && time) append(`a las ${time}`);
  if (reason.trim()) preview+=`, motivo: ${reason.trim()}`;
  if (place.trim()) preview+=`, lugar: ${place.trim()}`;
  if (mode) preview+=`, modalidad: ${mode}`;
  if (mode==="presencial" && address.trim()) preview+=`, dirección: ${address.trim()}`;
  const ready=(prefix.title || safeTitle(title)) && (Boolean(prefix.date) || validDate(date)) &&
    (Boolean(prefix.time) || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) && safeField(reason) && safeField(place) &&
    Boolean(mode) && (mode!=="presencial" || safeField(address)) && preview.length<=512;
  return <section aria-label={t.heading}>
    <h3>{t.heading}</h3>
    {!prefix.title && <label>{t.title}<input value={title} maxLength={150} onChange={event=>setTitle(event.target.value)} /></label>}
    {!prefix.date && <label>{t.date}<input type="date" value={date} onChange={event=>setDate(event.target.value)} /></label>}
    {!prefix.time && <label>{t.time}<input type="time" step={60} value={time} onChange={event=>setTime(event.target.value)} /></label>}
    <label>{t.reason}<input value={reason} maxLength={150} onChange={event=>setReason(event.target.value)} /></label>
    <label>{t.place}<input value={place} maxLength={150} onChange={event=>setPlace(event.target.value)} /></label>
    <label>{t.mode}<select value={mode} onChange={event=>setMode(event.target.value as typeof mode)}>
      <option value="">{t.select}</option><option value="presencial">{t.inPerson}</option>
      <option value="virtual">{t.virtual}</option><option value="telefónica">{t.phone}</option>
    </select></label>
    {mode==="presencial" && <label>{t.address}<input value={address} maxLength={150} onChange={event=>setAddress(event.target.value)} /></label>}
    <p>{t.preview}</p><p aria-live="polite">{preview}</p>
    <button type="button" disabled={!ready} onClick={()=>{if (ready) onApply(preview);}}>{t.apply}</button>
  </section>;
}

/** Completes a narrowly recognized prefix; it never submits or confirms it. */
export function NluCreationDraft({text,locale,onApply}:{text:string;locale:Locale;onApply:(text:string)=>void}) {
  const prefix=parsePrefix(text);
  return prefix ? <Draft key={text} text={text} locale={locale} onApply={onApply} prefix={prefix} /> : null;
}
