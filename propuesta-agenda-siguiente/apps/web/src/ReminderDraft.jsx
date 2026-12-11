import React, { useEffect, useState } from "react";

export default function ReminderDraft({ calendarId, eventId, locale, onUnauthorized }) {
  const es = locale === "es-MX";
  const [state, setState] = useState("loading");
  const [offsets, setOffsets] = useState("");
  const [revision, setRevision] = useState(null);
  const [token, setToken] = useState(null);
  const path = `/api/v1/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/reminder-draft`;
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch(path, { credentials: "include", cache: "no-store" });
        if (response.status === 401) { if (active) onUnauthorized(); return; }
        if (!response.ok) throw new Error();
        const body = await response.json();
        if (!active) return;
        const proof = response.headers.get("X-Agenda-CSRF");
        if (!/^[A-Za-z0-9_-]{43}$/.test(proof || "") || !Number.isSafeInteger(body.currentRevision) || (body.draft && (!Array.isArray(body.draft.offsetsMinutes) || !body.draft.offsetsMinutes.every(Number.isSafeInteger)))) throw new Error();
        setToken(proof); setRevision(body.currentRevision);
        setOffsets(body.draft?.offsetsMinutes.join(", ") || "");
        setState(body.draft && body.draft.eventRevision !== body.currentRevision ? "stale" : "ready");
      } catch { if (active) setState("error"); }
    })();
    return () => { active = false; };
  }, [path, onUnauthorized]);
  async function save(e) {
    e.preventDefault();
    const values = offsets.trim() ? offsets.split(",").map(v => Number(v.trim())) : [];
    if (values.length > 20 || values.some(v => !Number.isSafeInteger(v) || v < 1 || v > 525600) || new Set(values).size !== values.length) { setState("invalid"); return; }
    setState("loading");
    try {
      const response = await fetch(path, { method: "PATCH", credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json", "X-Agenda-CSRF": token, "If-Match": `"${revision}"` }, body: JSON.stringify({ offsetsMinutes: values }) });
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status === 412) { setState("stale"); return; }
      setState(response.ok ? "saved" : "error");
    } catch { setState("error"); }
  }
  return <section aria-labelledby="reminder-draft-heading">
    <h4 id="reminder-draft-heading">{es ? "Preparar recordatorios" : "Prepare reminders"}</h4>
    <p>{es ? "Solo se guarda un borrador. No se programarán ni enviarán avisos." : "Only a draft is saved. No reminders will be scheduled or sent."}</p>
    <p role="status">{state === "loading" ? (es ? "Consultando…" : "Loading…") : state === "saved" ? (es ? "Borrador guardado." : "Draft saved.") : state === "stale" ? (es ? "La cita cambió; cierra y vuelve a consultar antes de guardar." : "The event changed; close and reload before saving.") : state === "invalid" ? (es ? "Usa hasta 20 números distintos entre 1 y 525600." : "Use up to 20 distinct numbers between 1 and 525600.") : state === "error" ? (es ? "No se pudo completar. Vuelve a consultar la cita." : "Could not complete. Reload the event.") : ""}</p>
    {token && state !== "stale" && <form onSubmit={save}><label>{es ? "Minutos antes, separados por comas" : "Minutes before, separated by commas"} <input value={offsets} onChange={e => setOffsets(e.target.value)} /></label> <button disabled={state === "loading"} type="submit">{es ? "Guardar borrador" : "Save draft"}</button></form>}
  </section>;
}
