import React, { useEffect, useRef, useState } from "react";

export default function EventHistory({ calendarId, eventId, locale, onClose, onUnauthorized }) {
  const es = locale === "es-MX";
  const [history, setHistory] = useState(null);
  const [page, setPage] = useState(1);
  const [state, setState] = useState("loading");
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    setHistory(null); setState("loading");
    const url = `/api/v1/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/history?page=${page}&pageSize=25`;
    (async () => {
      try {
        const response = await fetch(url, { credentials: "include", cache: "no-store" });
        if (current !== generation.current) return;
        if (response.status === 401) { onUnauthorized(); return; }
        if (response.status !== 200) throw new Error("unavailable");
        const body = await response.json();
        if (current !== generation.current) return;
        if (!Array.isArray(body.history) || !body.history.every((item) => Number.isSafeInteger(item.revision) && item.revision > 0 && item.content && typeof item.content === "object" && !Array.isArray(item.content))) throw new Error("invalid");
        setHistory(body.history); setState("idle");
      } catch { if (current === generation.current) setState("error"); }
    })();
    return () => { generation.current += 1; };
  }, [calendarId, eventId, page, onUnauthorized]);
  const fields = es ? { title: "Título", reason: "Motivo", location: "Lugar", address: "Dirección", personName: "Persona", caseReference: "Expediente", civilDate: "Fecha", timeZone: "Zona horaria", startsAt: "Inicio", endsAt: "Fin", visibility: "Visibilidad", priority: "Prioridad", customModalityName: "Modalidad" } : { title: "Title", reason: "Reason", location: "Location", address: "Address", personName: "Person", caseReference: "Case reference", civilDate: "Date", timeZone: "Time zone", startsAt: "Start", endsAt: "End", visibility: "Visibility", priority: "Priority", customModalityName: "Modality" };
  return <section aria-labelledby="history-heading">
    <h3 id="history-heading">{es ? "Historial de revisiones" : "Revision history"}</h3>
    <p role="status">{state === "loading" ? (es ? "Consultando…" : "Loading…") : state === "error" ? (es ? "No se pudo consultar el historial o ya no está disponible." : "The history could not be loaded or is no longer available.") : history?.length === 0 ? (es ? "No hay revisiones en esta página." : "There are no revisions on this page.") : ""}</p>
    {history && <><ol>{history.map((item) => <li key={item.revision}><strong>{es ? "Revisión" : "Revision"} {item.revision}</strong><dl>{Object.entries(fields).map(([key, label]) => typeof item.content[key] === "string" && item.content[key] ? <React.Fragment key={key}><dt>{label}</dt><dd>{item.content[key]}</dd></React.Fragment> : null)}</dl></li>)}</ol><div className="auth-actions"><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>{es ? "Página anterior" : "Previous page"}</button><span>{es ? "Página" : "Page"} {page}</span><button type="button" disabled={history.length < 25} onClick={() => setPage(page + 1)}>{es ? "Página siguiente" : "Next page"}</button></div></>}
    <button type="button" onClick={onClose}>{es ? "Cerrar" : "Close"}</button>
  </section>;
}
