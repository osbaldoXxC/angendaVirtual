import React, { useEffect, useRef, useState } from "react";

const copy = {
  "es-MX": { cancelTitle: "Cancelar cita", restoreTitle: "Restaurar cita", cancelQuestion: "¿Cancelar esta cita?", restoreQuestion: "¿Restaurar esta cita? La restauración no reactiva asignaciones, acuses ni avisos.", confirm: "Confirmar", back: "Volver", loading: "Consultando…", stale: "La cita cambió o ya no está disponible. Consulta la agenda de nuevo.", error: "No se pudo completar la operación. Consulta la agenda de nuevo.", uncertain: "No se pudo confirmar el resultado. Consulta la agenda antes de volver a intentarlo.", conflict: "La restauración se cruza con estos períodos ocupados:", confirmConflict: "Confirmar cruce y restaurar", noEnd: "Sin fin indicado" },
  "en-US": { cancelTitle: "Cancel event", restoreTitle: "Restore event", cancelQuestion: "Cancel this event?", restoreQuestion: "Restore this event? Restoration does not reactivate assignments, acknowledgements or reminders.", confirm: "Confirm", back: "Back", loading: "Loading…", stale: "The event changed or is no longer available. Load the schedule again.", error: "Could not complete the request. Load the schedule again.", uncertain: "The result could not be confirmed. Check the schedule before trying again.", conflict: "Restoring overlaps these busy periods:", confirmConflict: "Confirm overlap and restore", noEnd: "No end specified" },
};
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export default function EventAction({ locale, calendarId, event, action, page, onClose, onDone, onUnauthorized }) {
  const t = copy[locale];
  const [state, setState] = useState("idle");
  const [conflict, setConflict] = useState(null);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function perform(proof) {
    if (inFlight.current) return;
    inFlight.current = true; setState("loading");
    let sent = false;
    try {
      const base = `/api/v1/calendars/${encodeURIComponent(calendarId)}`;
      const readPath = action === "restore" ? `${base}/deleted-events?page=${page}&pageSize=25` : `${base}/events/${encodeURIComponent(event.id)}`;
      const read = await fetch(readPath, { credentials: "include", cache: "no-store" });
      if (!mounted.current) return;
      if (read.status === 401) { onUnauthorized(); return; }
      if (read.status !== 200) { setState("stale"); return; }
      const token = read.headers.get("X-Agenda-CSRF");
      const body = await read.json();
      if (!mounted.current) return;
      const current = action === "restore" ? (Array.isArray(body.events) && body.events.find((item) => item.id === event.id)) : body.event;
      if (!tokenPattern.test(token || "") || !current || current.id !== event.id || current.revision !== event.revision || !Number.isInteger(current.revision) || current.revision < 1 || (action === "restore" ? !current.deletedAt : !!current.cancelledAt || !!current.deletedAt || !!current.completedAt)) { setState("stale"); return; }
      const headers = { "Content-Type": "application/json", "X-Agenda-CSRF": token, "If-Match": `"${current.revision}"` };
      if (proof) headers["X-Agenda-Conflict-Confirmation"] = proof;
      sent = true;
      const response = await fetch(`${base}/events/${encodeURIComponent(event.id)}/${action}`, { method: "POST", credentials: "include", cache: "no-store", headers, body: "{}" });
      if (!mounted.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status === 200) { onDone(); return; }
      if (response.status === 409 && action === "restore") {
        const result = await response.json();
        if (!mounted.current) return;
        if (result.status === "conflict" && tokenPattern.test(result.confirmation || "") && Array.isArray(result.occupied) && result.occupied.every((slot) => typeof slot.start === "string" && (slot.end === null || typeof slot.end === "string"))) {
          setConflict({ confirmation: result.confirmation, occupied: result.occupied }); setState("idle"); return;
        }
      }
      setConflict(null);
      setState(response.status >= 500 ? "uncertain" : response.status === 404 || response.status === 409 || response.status === 412 ? "stale" : "error");
    } catch { if (mounted.current) { setConflict(null); setState(sent ? "uncertain" : "error"); } }
    finally { inFlight.current = false; }
  }

  return <section aria-labelledby="event-action-title">
    <h3 id="event-action-title">{action === "restore" ? t.restoreTitle : t.cancelTitle}</h3>
    <p>{action === "restore" ? t.restoreQuestion : t.cancelQuestion} <strong>{event.title}</strong></p>
    <p role="status">{state === "idle" ? "" : t[state]}</p>
    {state === "idle" && !conflict && <button type="button" onClick={() => perform()}>{t.confirm}</button>}
    {state === "idle" && conflict && <div><p>{t.conflict}</p><ul>{conflict.occupied.map((slot, index) => <li key={index}>{slot.start} — {slot.end || t.noEnd}</li>)}</ul><button type="button" onClick={() => perform(conflict.confirmation)}>{t.confirmConflict}</button></div>}
    <button type="button" disabled={state === "loading"} onClick={onClose}>{t.back}</button>
  </section>;
}
