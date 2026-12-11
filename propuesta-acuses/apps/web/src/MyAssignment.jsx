import React, { useEffect, useRef, useState } from "react";

const labels = {
  "es-MX": { title: "Confirmación de la cita", loading: "Consultando confirmación…", pending: "Tienes cambios pendientes de confirmar.", done: "Confirmaste esta revisión.", confirm: "Confirmar revisión", stale: "La cita cambió o ya no está disponible. Cierra el detalle y vuelve a consultarlo.", error: "No se pudo consultar o confirmar la revisión.", uncertain: "No se pudo confirmar el resultado. Cierra el detalle y vuelve a consultarlo.", unavailable: "La confirmación no está disponible para esta cita." },
  "en-US": { title: "Event acknowledgement", loading: "Checking acknowledgement…", pending: "You have changes to acknowledge.", done: "You acknowledged this revision.", confirm: "Acknowledge revision", stale: "The event changed or is no longer available. Close the details and check again.", error: "The revision could not be checked or acknowledged.", uncertain: "The result could not be confirmed. Close the details and check again.", unavailable: "Acknowledgement is unavailable for this event." },
};
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default function MyAssignment({ calendarId, event, locale, onUnauthorized }) {
  const t = labels[locale];
  const [view, setView] = useState({ state: "loading" });
  const mounted = useRef(true);
  const sending = useRef(false);
  const base = `/api/v1/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(event.id)}`;

  useEffect(() => {
    let active = true;
    mounted.current = true;
    setView({ state: "loading" });
    (async () => {
      try {
        const response = await fetch(`${base}/my-assignment`, { credentials: "include", cache: "no-store" });
        if (!active) return;
        if (response.status === 401) { onUnauthorized(); return; }
        if (response.status !== 200) throw new Error("unavailable");
        const csrf = response.headers.get("X-Agenda-CSRF");
        const body = await response.json();
        if (!active) return;
        if (!Number.isInteger(body.revision) || body.revision !== event.revision || !tokenPattern.test(csrf || "")) { setView({ state: "stale" }); return; }
        if (body.assignment === null) { setView({ state: "none" }); return; }
        const item = body.assignment;
        if (!item || !uuid.test(item.id || "") || typeof item.canAcknowledge !== "boolean" || !(item.acknowledgedAt === null || typeof item.acknowledgedAt === "string")) throw new Error("invalid");
        setView({ state: item.acknowledgedAt ? "done" : item.canAcknowledge ? "pending" : "unavailable", id: item.id, csrf });
      } catch { if (active) setView({ state: "error" }); }
    })();
    return () => { active = false; mounted.current = false; };
  }, [base, event.revision, onUnauthorized]);

  async function acknowledge() {
    if (sending.current || view.state !== "pending") return;
    sending.current = true;
    const { id, csrf } = view;
    setView({ ...view, state: "loading" });
    let sent = false;
    try {
      sent = true;
      const response = await fetch(`${base}/assignments/${encodeURIComponent(id)}/acknowledgement`, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Agenda-CSRF": csrf, "If-Match": `"${event.revision}"` }, body: "{}",
      });
      if (!mounted.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status === 200) { setView({ state: "done" }); return; }
      setView({ state: response.status >= 500 ? "uncertain" : [404, 409, 412].includes(response.status) ? "stale" : "error" });
    } catch { if (mounted.current) setView({ state: sent ? "uncertain" : "error" }); }
    finally { sending.current = false; }
  }

  if (view.state === "none") return null;
  return <section aria-labelledby="my-assignment-heading">
    <h4 id="my-assignment-heading">{t.title}</h4>
    <p role="status">{t[view.state]}</p>
    {view.state === "pending" && <button type="button" onClick={acknowledge}>{t.confirm}</button>}
  </section>;
}
