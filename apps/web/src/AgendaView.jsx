import { createAgendaReadCache } from "./agenda-read-cache.js";
import React, { useEffect, useRef, useState } from "react";
import EventEditor from "./EventEditor.jsx";
import EventAction from "./EventAction.jsx";
import EventHistory from "./EventHistory.jsx";
import CatalogManager from "./CatalogManager.jsx";

const copy = {
  "es-MX": {
    heading: "Agenda", load: "Consultar agendas", loading: "Consultando…",
    emptyContexts: "No hay agendas disponibles.", personal: "Agenda personal",
    work: "Agenda de trabajo", choose: "Selecciona una agenda",
    search: "Buscar citas", query: "Buscar por texto", filterDate: "Filtrar por fecha", empty: "No hay citas en esta página.",
    previous: "Página anterior", next: "Página siguiente", page: "Página",
    error: "No se pudo consultar la agenda. Inténtalo de nuevo.",
    hidden: "Consulta de nuevo la agenda. Si estabas guardando, revisa el resultado antes de intentarlo otra vez.", cancelled: "Cancelada",
    completed: "Realizada", date: "Fecha", time: "Inicio", zone: "Zona horaria",
    catalogs: "Administrar catálogos", create: "Nueva cita", edit: "Editar", saved: "Cita guardada. Consulta la agenda para ver el resultado.",
    deleted: "Ver citas eliminadas", active: "Ver citas vigentes", reload: "Actualizar citas", cancelEvent: "Cancelar cita", deleteEvent: "Eliminar cita", restore: "Restaurar", done: "Operación completada. Consulta la agenda para ver el resultado.",
  },
  "en-US": {
    heading: "Schedule", load: "Load calendars", loading: "Loading…",
    emptyContexts: "No calendars are available.", personal: "Personal calendar",
    work: "Work calendar", choose: "Choose a calendar",
    search: "Search events", query: "Search by text", filterDate: "Filter by date", empty: "There are no events on this page.",
    previous: "Previous page", next: "Next page", page: "Page",
    error: "Could not load the schedule. Please try again.",
    hidden: "Load the schedule again. If you were saving, check the result before trying again.", cancelled: "Cancelled",
    completed: "Completed", date: "Date", time: "Starts", zone: "Time zone",
    catalogs: "Manage catalogs", create: "New event", edit: "Edit", saved: "Event saved. Load the schedule to see the result.",
    deleted: "View deleted events", active: "View current events", reload: "Refresh events", cancelEvent: "Cancel event", deleteEvent: "Delete event", restore: "Restore", done: "Operation completed. Load the schedule to see the result.",
  },
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function AgendaView({ locale, onUnauthorized }) {
  const t = copy[locale];
  const [contexts, setContexts] = useState(null);
  const [selected, setSelected] = useState("");
  const [events, setEvents] = useState(null);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [date, setDate] = useState("");
  const [appliedDate, setAppliedDate] = useState("");
  const [page, setPage] = useState(1);
  const [state, setState] = useState("idle");
  const [editor, setEditor] = useState(null);
  const [action, setAction] = useState(null);
  const [history, setHistory] = useState(null);
  const [deleted, setDeleted] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const generation = useRef(0);
  const cache = useRef(null);
  if (!cache.current) cache.current = createAgendaReadCache();

  useEffect(() => {
    function discard() {
      generation.current += 1;
      cache.current.clear();
      setContexts(null); setSelected(""); setEvents(null);
      setQuery(""); setAppliedQuery(""); setDate(""); setAppliedDate(""); setPage(1); setState("hidden");
      setEditor(null);
      setAction(null); setHistory(null); setDeleted(false); setCatalogOpen(false);
    }
    function visibility() { if (document.visibilityState !== "visible") discard(); }
    window.addEventListener("blur", discard);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      generation.current += 1;
      cache.current.clear();
      window.removeEventListener("blur", discard);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  async function get(path, current) {
    const url = `/api/v1${path}`;
    const response = /^\/calendars\/[^/]+\/events\?/.test(path)
      ? await cache.current.get(url)
      : await fetch(url, { credentials: "include", cache: "no-store" });
    if (current !== generation.current) return null;
    if (response.status === 401) { onUnauthorized(); return null; }
    if (response.status !== 200) throw new Error("unavailable");
    return response.json();
  }

  async function loadContexts() {
    const current = ++generation.current;
    cache.current.clear();
    setCatalogOpen(false); setContexts(null); setSelected(""); setEvents(null); setQuery(""); setAppliedQuery(""); setDate(""); setAppliedDate(""); setPage(1); setDeleted(false); setState("loading");
    try {
      const body = await get("/calendar-contexts", current);
      if (current !== generation.current || !body) return;
      if (!Array.isArray(body.contexts) || !body.contexts.every((item) =>
        (item.kind === "personal" || item.kind === "work") && typeof item.calendarId === "string" && uuid.test(item.calendarId))) throw new Error("invalid");
      setContexts(body.contexts); setState("idle");
    } catch { if (current === generation.current) setState("error"); }
  }

  async function loadEvents(calendarId, text, requestedPage, showDeleted = false, filterDate = "") {
    if (!uuid.test(calendarId)) return;
    const current = ++generation.current;
    setEvents(null); setState("loading");
    const params = new URLSearchParams({ page: String(requestedPage), pageSize: "25" });
    if (text && !showDeleted) params.set("text", text);
    if (filterDate && !showDeleted) params.set("date", filterDate);
    try {
      const body = await get(`/calendars/${encodeURIComponent(calendarId)}/${showDeleted ? "deleted-events" : "events"}?${params}`, current);
      if (current !== generation.current || !body) return;
      if (!Array.isArray(body.events) || !body.events.every((event) =>
        typeof event.id === "string" && typeof event.title === "string" &&
        typeof event.civilDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(event.civilDate) &&
        typeof event.timeZone === "string" && (event.startsAt === null || typeof event.startsAt === "string"))) throw new Error("invalid");
      setEvents(body.events); setPage(requestedPage); setAppliedQuery(text); setAppliedDate(filterDate); setState("idle");
    } catch { if (current === generation.current) setState("error"); }
  }

  return <section className="agenda-view" aria-labelledby="agenda-heading">
    <h2 id="agenda-heading">{t.heading}</h2>
    <button type="button" disabled={state === "loading" || !!editor || !!action || !!history} onClick={loadContexts}>{t.load}</button>
    <p role="status">{state === "loading" ? t.loading : state === "error" ? t.error : state === "hidden" ? t.hidden : state === "saved" ? t.saved : state === "done" ? t.done : ""}</p>
    {contexts && contexts.length === 0 && <p>{t.emptyContexts}</p>}
    {contexts && contexts.length > 0 && <>
      <label htmlFor="calendar-context">{t.choose}</label>
      <select id="calendar-context" value={selected} disabled={state === "loading" || !!editor || !!action || !!history} onChange={(event) => {
        cache.current.clear();
        const id = event.target.value; setCatalogOpen(false); setSelected(id); setEvents(null); setQuery(""); setAppliedQuery(""); setDate(""); setAppliedDate(""); setPage(1); setDeleted(false);
        if (id) loadEvents(id, "", 1);
      }}>
        <option value="">{t.choose}</option>
        {contexts.map((context, index) => <option key={context.calendarId} value={context.calendarId}>
          {context.kind === "personal" ? t.personal : `${t.work} ${index + 1}`}
        </option>)}
      </select>
      {selected && !editor && !action && !history && contexts.find((item) => item.calendarId === selected)?.kind === "personal" && !catalogOpen && <button type="button" disabled={state === "loading"} onClick={() => setCatalogOpen(true)}>{t.catalogs}</button>}
      {catalogOpen && <CatalogManager cache={cache.current} key={selected} calendarId={selected} locale={locale} onClose={() => setCatalogOpen(false)} onUnauthorized={onUnauthorized} />}
      {selected && !editor && !action && !history && !deleted && <button type="button" disabled={state === "loading"} onClick={() => { setCatalogOpen(false); setEditor({}); }}>{t.create}</button>}
      {selected && !editor && !action && !history && <button type="button" disabled={state === "loading"} onClick={() => loadEvents(selected, appliedQuery, page, deleted, appliedDate)}>{t.reload}</button>}
      {selected && !editor && !action && !history && contexts.find((item) => item.calendarId === selected)?.kind === "personal" && <button type="button" disabled={state === "loading"} onClick={() => { const next = !deleted; setDeleted(next); setQuery(""); setAppliedQuery(""); setDate(""); setAppliedDate(""); loadEvents(selected, "", 1, next); }}>{deleted ? t.active : t.deleted}</button>}
      {editor && <EventEditor cache={cache.current} locale={locale} calendarId={selected} isWork={contexts.find((item) => item.calendarId === selected)?.kind === "work"} eventId={editor.eventId} historical={!!editor.historical} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setEvents(null); setState("saved"); }} onUnauthorized={onUnauthorized} />}
      {history && <EventHistory calendarId={selected} eventId={history} locale={locale} onClose={() => setHistory(null)} onUnauthorized={onUnauthorized} />}
      {action && <EventAction cache={cache.current} locale={locale} calendarId={selected} event={action.event} action={action.kind} page={page} onClose={() => setAction(null)} onDone={() => { setAction(null); setEvents(null); setState("done"); }} onUnauthorized={onUnauthorized} />}
      {selected && !editor && !action && !history && !deleted && <form onSubmit={(event) => { event.preventDefault(); loadEvents(selected, query.trim(), 1, false, date); }}>
        <label htmlFor="agenda-query">{t.query}</label>
        <input id="agenda-query" value={query} onChange={(event) => setQuery(event.target.value)} disabled={state === "loading"} />
        <label htmlFor="agenda-date">{t.filterDate}</label>
        <input id="agenda-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} disabled={state === "loading"} />
        <button type="submit" disabled={state === "loading"}>{t.search}</button>
      </form>}
      {events && !editor && !action && !history && <>
        {events.length === 0 ? <p>{t.empty}</p> : <ul>{events.map((event) => <li key={event.id}>
          <strong>{event.title}</strong> — {t.date}: {event.civilDate.slice(0, 10)}
          {event.startsAt && <>; {t.time}: {event.startsAt}</>}; {t.zone}: {event.timeZone}
          {event.cancelledAt && <> — {t.cancelled}</>}{event.completedAt && <> — {t.completed}</>}
          <button type="button" onClick={() => { setCatalogOpen(false); setHistory(event.id); }} aria-label={`${locale === "es-MX" ? "Ver historial" : "View history"}: ${event.title}`}>{locale === "es-MX" ? "Ver historial" : "View history"}</button>
          {contexts.find((item) => item.calendarId === selected)?.kind === "personal" && !deleted && !event.cancelledAt && <button type="button" onClick={() => { setCatalogOpen(false); setEditor({ eventId: event.id, historical: true }); }} aria-label={`${locale === "es-MX" ? "Corregir cita histórica" : "Correct historical event"}: ${event.title}`}>{locale === "es-MX" ? "Corregir cita histórica" : "Correct historical event"}</button>}
          {contexts.find((item) => item.calendarId === selected)?.kind === "personal" && !deleted && !event.cancelledAt && !event.completedAt && <><button type="button" onClick={() => { setCatalogOpen(false); setEditor({ eventId: event.id }); }} aria-label={`${t.edit}: ${event.title}`}>{t.edit}</button><button type="button" onClick={() => { setCatalogOpen(false); setAction({ kind: "cancel", event }); }} aria-label={`${t.cancelEvent}: ${event.title}`}>{t.cancelEvent}</button></>}
          {contexts.find((item) => item.calendarId === selected)?.kind === "personal" && !deleted && !event.completedAt && <button type="button" onClick={() => { setCatalogOpen(false); setAction({ kind: "delete", event }); }} aria-label={`${t.deleteEvent}: ${event.title}`}>{t.deleteEvent}</button>}
          {deleted && <button type="button" onClick={() => { setCatalogOpen(false); setAction({ kind: "restore", event }); }} aria-label={`${t.restore}: ${event.title}`}>{t.restore}</button>}
        </li>)}</ul>}
        <div className="auth-actions">
          <button type="button" disabled={state === "loading" || page === 1} onClick={() => loadEvents(selected, appliedQuery, page - 1, deleted, appliedDate)}>{t.previous}</button>
          <span>{t.page} {page}</span>
          <button type="button" disabled={state === "loading" || events.length < 25} onClick={() => loadEvents(selected, appliedQuery, page + 1, deleted, appliedDate)}>{t.next}</button>
        </div>
      </>}
    </>}
  </section>;
}
