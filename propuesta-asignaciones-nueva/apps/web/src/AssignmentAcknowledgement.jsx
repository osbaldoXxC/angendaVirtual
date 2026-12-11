import React, { useEffect, useRef, useState } from "react";

const messages = {
  "es-MX": { title: "Confirmación de la cita", loading: "Consultando…", pending: "Confirma esta revisión de la cita.", done: "Revisión confirmada.", unavailable: "La confirmación no está disponible.", error: "No se pudo confirmar. Vuelve a consultar la cita.", button: "Confirmar revisión" },
  "en-US": { title: "Event acknowledgement", loading: "Loading…", pending: "Acknowledge this event revision.", done: "Revision acknowledged.", unavailable: "Acknowledgement is unavailable.", error: "Could not acknowledge. Please reload the event.", button: "Acknowledge revision" },
};

export default function AssignmentAcknowledgement({ calendarId, event, locale, onUnauthorized }) {
  const t = messages[locale] || messages["es-MX"];
  const [view, setView] = useState({ status: "loading" });
  const sending = useRef(false);
  const base = `/api/v1/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(event.id)}`;
  useEffect(() => {
    const controller = new AbortController();
    setView({ status: "loading" });
    (async () => {
      try {
        const response = await fetch(`${base}/my-assignment`, { credentials: "include", cache: "no-store", signal: controller.signal });
        if (response.status === 401) { onUnauthorized(); return; }
        if (!response.ok) throw new Error("unavailable");
        const csrf = response.headers.get("X-Agenda-CSRF");
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (body.revision !== event.revision || !csrf) throw new Error("stale");
        if (!body.assignment) { setView({ status: "none" }); return; }
        const item = body.assignment;
        if (typeof item.id !== "string" || typeof item.canAcknowledge !== "boolean") throw new Error("invalid");
        setView({ status: item.acknowledgedAt ? "done" : item.canAcknowledge ? "pending" : "unavailable", id: item.id, csrf });
      } catch { if (!controller.signal.aborted) setView({ status: "error" }); }
    })();
    return () => controller.abort();
  }, [base, event.revision, onUnauthorized]);
  async function confirm() {
    if (view.status !== "pending" || sending.current) return;
    sending.current = true;
    const { id, csrf } = view;
    setView({ status: "loading" });
    try {
      const response = await fetch(`${base}/assignments/${encodeURIComponent(id)}/acknowledgement`, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Agenda-CSRF": csrf, "If-Match": `"${event.revision}"` }, body: "{}",
      });
      if (response.status === 401) { onUnauthorized(); return; }
      setView({ status: response.ok ? "done" : "error" });
    } catch { setView({ status: "error" }); }
    finally { sending.current = false; }
  }
  if (view.status === "none") return null;
  return <section><h4>{t.title}</h4><p role="status">{t[view.status]}</p>
    {view.status === "pending" && <button type="button" onClick={confirm}>{t.button}</button>}</section>;
}
