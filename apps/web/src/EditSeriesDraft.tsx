import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";

type Draft = { id: string; version: number; template: { title: string; reason: string; place: string }; rule: { interval: number } };
type Payload = { requestKey: string; baseVersion: number; template: Draft["template"]; rule: Draft["rule"] };

export function EditSeriesDraft({ locale, draft, onUnauthorized, onLockChange, onUpdated }: { locale: Locale; draft: Draft; onUnauthorized(): void; onLockChange(value: boolean): void; onUpdated(): void }) {
  const es = locale === "es-MX", live = useRef(true), inFlight = useRef(false);
  const [open, setOpen] = useState(false), [title, setTitle] = useState(draft.template.title), [reason, setReason] = useState(draft.template.reason), [place, setPlace] = useState(draft.template.place), [interval, setInterval] = useState(String(draft.rule.interval));
  const [pending, setPending] = useState<Payload | null>(null), [sent, setSent] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  function prepare() {
    const n = Number(interval), clean = [title.trim(), reason.trim(), place.trim()];
    if (!clean.every(value => value.length > 0 && value.length <= 4096) || !/^[0-9]+$/.test(interval) || !Number.isInteger(n) || n < 1 || n > 10000 || !globalThis.crypto?.randomUUID) { setMessage(es ? "Revisa los campos y el intervalo." : "Check the fields and interval."); return; }
    setMessage(""); setPending({ requestKey: globalThis.crypto.randomUUID(), baseVersion: draft.version, template: { ...draft.template, title: clean[0], reason: clean[1], place: clean[2] }, rule: { ...draft.rule, interval: n } }); onLockChange(true);
  }
  async function save() {
    if (!pending || inFlight.current) return; inFlight.current = true; setBusy(true); setSent(true); setMessage("");
    try {
      const response = await post(`/api/v1/civil-series-drafts/${encodeURIComponent(draft.id)}/edit`, pending);
      if (!live.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.ok) { const data = await response.json(); if (!live.current) return; if (data?.state !== "DRAFT" || data.version !== pending.baseVersion + 1) throw Error(); onLockChange(false); onUpdated(); return; }
      if ([400, 404, 409].includes(response.status)) { setPending(null); setSent(false); onLockChange(false); setOpen(false); setMessage(es ? "El borrador cambió o la solicitud no es válida. Vuelve a cargarlo." : "The draft changed or the request is invalid. Reload it."); return; }
      throw Error();
    } catch { if (live.current) setMessage(es ? "Resultado no confirmado. Reintenta la misma solicitud." : "Result unconfirmed. Retry the same request."); }
    finally { inFlight.current = false; if (live.current) setBusy(false); }
  }
  return <section><h4>{es ? "Editar borrador" : "Edit draft"}</h4>{message && <p role="status">{message}</p>}{!open && <button type="button" onClick={() => { setMessage(""); setOpen(true); }}>{es ? "Editar título, motivo, lugar o intervalo" : "Edit title, reason, place or interval"}</button>}{open && <><p>{es ? "Los demás datos permanecen iguales. La serie seguirá inactiva." : "Other details remain unchanged. The series remains inactive."}</p><label>{es ? "Título" : "Title"}<input value={title} disabled={!!pending} maxLength={4096} onChange={e => setTitle(e.target.value)} /></label><label>{es ? "Motivo" : "Reason"}<input value={reason} disabled={!!pending} maxLength={4096} onChange={e => setReason(e.target.value)} /></label><label>{es ? "Lugar" : "Place"}<input value={place} disabled={!!pending} maxLength={4096} onChange={e => setPlace(e.target.value)} /></label><label>{es ? "Intervalo" : "Interval"}<input inputMode="numeric" value={interval} disabled={!!pending} onChange={e => setInterval(e.target.value)} /></label>{!pending ? <><button type="button" onClick={prepare}>{es ? "Revisar cambios" : "Review changes"}</button><button type="button" onClick={() => setOpen(false)}>{es ? "Cancelar" : "Cancel"}</button></> : <><p>{es ? "Confirma los cambios al borrador inactivo." : "Confirm changes to the inactive draft."}</p><button type="button" disabled={busy} onClick={() => void save()}>{sent ? (es ? "Reintentar" : "Retry") : (es ? "Guardar cambios" : "Save changes")}</button>{!sent && <button type="button" disabled={busy} onClick={() => { setPending(null); onLockChange(false); }}>{es ? "Volver" : "Back"}</button>}</>}</>}</section>;
}
