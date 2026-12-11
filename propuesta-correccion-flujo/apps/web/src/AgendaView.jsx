import { createAgendaReadCache } from "./agenda-read-cache.js";
import React, { useEffect, useRef, useState } from "react";
import EventEditor from "./EventEditor.jsx";
import EventAction from "./EventAction.jsx";
import EventHistory from "./EventHistory.jsx";
import EventDetail from "./EventDetail.jsx";
import CatalogManager from "./CatalogManager.jsx";
import Availability from "./Availability.jsx";
import CalendarNavigator from "./CalendarNavigator.jsx";

const copy = {
  "es-MX": {
    heading: "Agenda", load: "Consultar agendas", loading: "Consultando…",
    emptyContexts: "No hay agendas disponibles.", personal: "Agenda personal",
    work: "Agenda de trabajo", choose: "Selecciona una agenda",
    titleFilter: "Título", reasonFilter: "Motivo", locationFilter: "Lugar", priorityFilter: "Prioridad", low: "Baja", normal: "Normal", high: "Alta", urgent: "Urgente", search: "Buscar citas", query: "Buscar por texto", filterDate: "Fecha de inicio", person: "Persona", caseReference: "Expediente", category: "Categoría", modality: "Modalidad personalizada", all: "Todas", loadFilters: "Consultar filtros de catálogo", empty: "No hay citas en esta página.",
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
    titleFilter: "Title", reasonFilter: "Reason", locationFilter: "Location", priorityFilter: "Priority", low: "Low", normal: "Normal", high: "High", urgent: "Urgent", search: "Search events", query: "Search by text", filterDate: "Start date", person: "Person", caseReference: "Case reference", category: "Category", modality: "Custom modality", all: "All", loadFilters: "Load catalog filters", empty: "There are no events on this page.",
    previous: "Previous page", next: "Next page", page: "Page",
    error: "Could not load the schedule. Please try again.",
    hidden: "Load the schedule again. If you were saving, check the result before trying again.", cancelled: "Cancelled",
    completed: "Completed", date: "Date", time: "Starts", zone: "Time zone",
    catalogs: "Manage catalogs", create: "New event", edit: "Edit", saved: "Event saved. Load the schedule to see the result.",
    deleted: "View deleted events", active: "View current events", reload: "Refresh events", cancelEvent: "Cancel event", deleteEvent: "Delete event", restore: "Restore", done: "Operation completed. Load the schedule to see the result.",
  },
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatCivilDate(value, locale) {
  const civil = value.slice(0, 10);
  const date = new Date(`${civil}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== civil) return civil;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

function formatStart(value, timeZone, locale) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium", timeStyle: "short", timeZone, hour12: true,
    }).format(date);
  } catch {
    return value;
  }
}

export default function AgendaView({ locale, onUnauthorized }) {
  const t = copy[locale];
  const [contexts, setContexts] = useState(null);
  const [selected, setSelected] = useState("");
  const [events, setEvents] = useState(null);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [date, setDate] = useState("");
  const [appliedDate, setAppliedDate] = useState("");
  const [titleFilter, setTitleFilter] = useState("");
  const [reasonFilter, setReasonFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [person, setPerson] = useState("");
  const [caseReference, setCaseReference] = useState("");
  const [category, setCategory] = useState("");
  const [modality, setModality] = useState("");
  const [filterCatalogs, setFilterCatalogs] = useState(null);
  const [appliedFilters, setAppliedFilters] = useState({});
  const [page, setPage] = useState(1);
  const [state, setState] = useState("idle");
  const [editor, setEditor] = useState(null);
  const [action, setAction] = useState(null);
  const [history, setHistory] = useState(null);
  const [detail, setDetail] = useState(null);
  const [deleted, setDeleted] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const generation = useRef(0);
  const cache = useRef(null);
  if (!cache.current) cache.current = createAgendaReadCache();

  useEffect(() => {
    function discard() {
      generation.current += 1;
      cache.current.clear();
      setContexts(null); setSelected(""); setEvents(null);
      setQuery(""); setAppliedQuery(""); setDate(""); setAppliedDate(""); setTitleFilter(""); setReasonFilter(""); setLocationFilter(""); setPriorityFilter(""); setPerson(""); setCaseReference(""); setCategory(""); setModality(""); setFilterCatalogs(null); setAppliedFilters({}); setPage(1); setState("hidden");
      setEditor(null);
      setAction(null); setHistory(null); setDetail(null); setDeleted(false); setCatalogOpen(false); setAvailabilityOpen(false);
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
    setAvailabilityOpen(false); setCatalogOpen(false); setContexts(null); setSelected(""); setEvents(null); setQuery(""); setAppliedQuery(""); setDate(""); setAppliedDate(""); setTitleFilter(""); setReasonFilter(""); setLocationFilter(""); setPriorityFilter(""); setPerson(""); setCaseReference(""); setCategory(""); setModality(""); setFilterCatalogs(null); setAppliedFilters({}); setPage(1); setDeleted(false); setState("loading");
    try {
      const body = await get("/calendar-contexts", current);
      if (current !== generation.current || !body) return;
      if (!Array.isArray(body.contexts) || !body.contexts.every((item) =>
        (item.kind === "personal" || item.kind === "work") && typeof item.calendarId === "string" && uuid.test(item.calendarId))) throw new Error("invalid");
      setContexts(body.contexts); setState("idle");
    } catch { if (current === generation.current) setState("error"); }
  }

  async function loadFilterCatalogs() {
    if (!uuid.test(selected)) return;
    const current = ++generation.current;
    setFilterCatalogs(null); setCategory(""); setModality(""); setState("loading");
    try {
      const base = `/calendars/${encodeURIComponent(selected)}/catalog`;
      const [categories, modalities] = await Promise.all([
        get(`${base}/CATEGORY`, current), get(`${base}/MODALITY`, current),
      ]);
      if (current !== generation.current || !categories || !modalities) return;
      const valid = (body, kind) => Array.isArray(body.entries) && body.entries.every((entry) =>
        entry.kind === kind && typeof entry.id === "string" && uuid.test(entry.id) &&
        typeof entry.name === "string" && entry.retiredAt === null);
      if (!valid(categories, "CATEGORY") || !valid(modalities, "MODALITY")) throw new Error("invalid");
      setFilterCatalogs({ categories: categories.entries, modalities: modalities.entries });
      setState("idle");
    } catch { if (current === generation.current) { setEvents(null); setState("error"); } }
  }

  async function loadEvents(calendarId, text, requestedPage, showDeleted = false, filterDate = "", filters = {}) {
    if (!uuid.test(calendarId)) return;
    const current = ++generation.current;
    setEvents(null); setState("loading");
    const params = new URLSearchParams({ page: String(requestedPage), pageSize: "25" });
    if (text && !showDeleted) params.set("text", text);
    if (filterDate && !showDeleted) params.set("date", filterDate);
    if (filters.fromDate && filters.toDate && !showDeleted) { params.set("fromDate", filters.fromDate); params.set("toDate", filters.toDate); }
    if (filters.title && !showDeleted) params.set("title", filters.title);
    if (filters.reason && !showDeleted) params.set("reason", filters.reason);
    if (filters.location && !showDeleted) params.set("location", filters.location);
    if (filters.priority && !showDeleted) params.set("priority", filters.priority);
    if (filters.personName && !showDeleted) params.set("personName", filters.personName);
    if (filters.caseReference && !showDeleted) params.set("caseReference", filters.caseReference);
    if (filters.category && !showDeleted) params.set("category", filters.category);
    if (filters.customModality && !showDeleted) params.set("customModality", filters.customModality);
    try {
      const body = await get(`/calendars/${encodeURIComponent(calendarId)}/${showDeleted ? "deleted-events" : "events"}?${params}`, current);
      if (current !== generation.current || !body) return;
      if (!Array.isArray(body.events) || !body.events.every((event) =>
        typeof event.id === "string" && typeof event.title === "string" &&
        typeof event.civilDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(event.civilDate) &&
        typeof event.timeZone === "string" && (event.startsAt === null || typeof event.startsAt === "string"))) throw new Error("invalid");
      setEvents(body.events); setPage(requestedPage); setAppliedQuery(text); setAppliedDate(filterDate); setAppliedFilters(filters); setState("idle");
    } catch { if (current === generation.current) setState("error"); }
  }

  return <section className="agenda-view" aria-labelledby="agenda-heading">
    <h2 id="agenda-heading">{t.heading}</h2>
    <button type="button" disabled={state === "loading" || !!editor || !!action || !!history || !!detail} onClick={loadContexts}>{t.load}</button>
    <p role="status">{state === "loading" ? t.loading : state === "error" ? t.error : state === "hidden" ? t.hidden : state === "saved" ? t.saved : state === "done" ? t.done : ""}</p>
    {contexts && contexts.length === 0 && <p>{t.emptyContexts}</p>}
    {contexts && contexts.length > 0 && <>
      <label htmlFor="calendar-context">{t.choose}</label>
      <select id="calendar-context" value={selected} disabled={state === "loading" || !!editor || !!action || !!history || !!detail} onChange={(event) => {
        cache.current.clear();
        const id = event.target.value; setAvailabilityOpen(false); setCatalogOpen(false); setSelected(id); setEvents(null); setQuery(""); setAppliedQuery(""); setDate(""); setAppliedDate(""); setTitleFilter(""); setReasonFilter(""); setLocationFilter(""); setPriorityFilter(""); setPerson(""); setCaseReference(""); setCategory(""); setModality(""); setFilterCatalogs(null); setAppliedFilters({}); setPage(1); setDeleted(false);
        if (id) loadEvents(id, "", 1);
      }}>
        <option value="">{t.choose}</option>
        {contexts.map((context, index) => <option key={context.calendarId} value={context.calendarId}>
          {context.kind === "personal" ? t.personal : `${t.work} ${index + 1}`}
        </option>)}
      </select>
      {selected && !editor && !action && !history && !detail && contexts.find((item) => item.calendarId === selected)?.kind === "personal" && !catalogOpen && <button type="button" disabled={state === "loading"} onClick={() => { setFilterCatalogs(null); setCategory(""); setModality(""); setEvents(null); setAppliedFilters({}); setCatalogOpen(true); }}>{t.catalogs}</button>}
      {selected && !editor && !action && !history && !detail && !catalogOpen && <button type="button" disabled={state === "loading"} onClick={() => setAvailabilityOpen(!availabilityOpen)}>{locale === "es-MX" ? "Consultar disponibilidad" : "Check availability"}</button>}
      {availabilityOpen && selected && !editor && !action && !history && !detail && !catalogOpen && <Availability key={selected} calendarId={selected} locale={locale} onClose={() => setAvailabilityOpen(false)} onUnauthorized={onUnauthorized} />}
      {catalogOpen && <CatalogManager cache={cache.current} key={selected} calendarId={selected} locale={locale} onClose={() => setCatalogOpen(false)} onUnauthorized={onUnauthorized} />}
      {selected && !editor && !action && !history && !detail && !deleted && <button type="button" disabled={state === "loading"} onClick={() => { setCatalogOpen(false); setEditor({}); }}>{t.create}</button>}
      {selected && !editor && !action && !history && !detail && <button type="button" disabled={state === "loading"} onClick={() => loadEvents(selected, appliedQuery, page, deleted, appliedDate, appliedFilters)}>{t.reload}</button>}
      {selected && !editor && !action && !history && !detail && contexts.find((item) => item.calendarId === selected)?.kind === "personal" && <button type="button" disabled={state === "loading"} onClick={() => { const next = !deleted; setDeleted(next); setQuery(""); setAppliedQuery(""); setDate(""); setAppliedDate(""); setTitleFilter(""); setReasonFilter(""); setLocationFilter(""); setPriorityFilter(""); setPerson(""); setCaseReference(""); setCategory(""); setModality(""); setFilterCatalogs(null); setAppliedFilters({}); loadEvents(selected, "", 1, next); }}>{deleted ? t.active : t.deleted}</button>}
      {editor && <EventEditor cache={cache.current} locale={locale} calendarId={selected} isWork={contexts.find((item) => item.calendarId === selected)?.kind === "work"} eventId={editor.eventId} historical={!!editor.historical} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); loadEvents(selected, appliedQuery, page, deleted, appliedDate, appliedFilters); }} onUnauthorized={onUnauthorized} />}
      {detail && <EventDetail cache={cache.current} calendarId={selected} eventId={detail} locale={locale} onClose={() => { setDetail(null); loadEvents(selected, appliedQuery, page, deleted, appliedDate, appliedFilters); }} onUnauthorized={onUnauthorized} />}
      {history && <EventHistory calendarId={selected} eventId={history} locale={locale} onClose={() => setHistory(null)} onUnauthorized={onUnauthorized} />}
      {action && <EventAction cache={cache.current} locale={locale} calendarId={selected} event={action.event} action={action.kind} page={page} onClose={() => setAction(null)} onDone={() => { setAction(null); loadEvents(selected, appliedQuery, page, deleted, appliedDate, appliedFilters); }} onUnauthorized={onUnauthorized} />}
      {selected && !editor && !action && !history && !detail && !deleted && <form onSubmit={(event) => { event.preventDefault(); const range = !date && appliedFilters.fromDate && appliedFilters.toDate ? { fromDate: appliedFilters.fromDate, toDate: appliedFilters.toDate } : {}; loadEvents(selected, query.trim(), 1, false, date, { title: titleFilter.trim(), reason: reasonFilter.trim(), location: locationFilter.trim(), priority: priorityFilter, personName: person.trim(), caseReference: caseReference.trim(), category, customModality: modality, ...range }); }}>
        <label htmlFor="agenda-query">{t.query}</label>
        <input id="agenda-query" value={query} onChange={(event) => setQuery(event.target.value)} disabled={state === "loading"} />
        <CalendarNavigator locale={locale} value={date} events={events} range={appliedFilters} disabled={state === "loading"}
          onChange={(nextDate) => { setDate(nextDate); loadEvents(selected, query.trim(), 1, false, nextDate, { title: titleFilter.trim(), reason: reasonFilter.trim(), location: locationFilter.trim(), priority: priorityFilter, personName: person.trim(), caseReference: caseReference.trim(), category, customModality: modality }); }}
          onLoadMonth={(range) => { setDate(""); loadEvents(selected, query.trim(), 1, false, "", { title: titleFilter.trim(), reason: reasonFilter.trim(), location: locationFilter.trim(), priority: priorityFilter, personName: person.trim(), caseReference: caseReference.trim(), category, customModality: modality, ...range }); }}
          onOpen={(id) => { setCatalogOpen(false); setDetail(id); }} />
        <label htmlFor="agenda-date">{t.filterDate}</label>
        <input id="agenda-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} disabled={state === "loading"} />
        <label htmlFor="agenda-title-filter">{t.titleFilter}</label>
        <input id="agenda-title-filter" value={titleFilter} onChange={(event) => setTitleFilter(event.target.value)} disabled={state === "loading"} />
        <label htmlFor="agenda-reason-filter">{t.reasonFilter}</label>
        <input id="agenda-reason-filter" value={reasonFilter} onChange={(event) => setReasonFilter(event.target.value)} disabled={state === "loading"} />
        <label htmlFor="agenda-location-filter">{t.locationFilter}</label>
        <input id="agenda-location-filter" value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)} disabled={state === "loading"} />
        <label htmlFor="agenda-priority-filter">{t.priorityFilter}</label>
        <select id="agenda-priority-filter" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)} disabled={state === "loading"}>
          <option value="">{t.all}</option><option value="LOW">{t.low}</option><option value="NORMAL">{t.normal}</option><option value="HIGH">{t.high}</option><option value="URGENT">{t.urgent}</option>
        </select>
        <label htmlFor="agenda-person">{t.person}</label>
        <input id="agenda-person" value={person} onChange={(event) => setPerson(event.target.value)} disabled={state === "loading"} />
        <label htmlFor="agenda-case-reference">{t.caseReference}</label>
        <input id="agenda-case-reference" value={caseReference} onChange={(event) => setCaseReference(event.target.value)} disabled={state === "loading"} />
        <button type="button" disabled={state === "loading" || catalogOpen} onClick={loadFilterCatalogs}>{t.loadFilters}</button>
        {filterCatalogs && <>
          <label htmlFor="agenda-category">{t.category}</label>
          <select id="agenda-category" value={category} disabled={state === "loading"} onChange={(event) => setCategory(event.target.value)}><option value="">{t.all}</option>{filterCatalogs.categories.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>
          <label htmlFor="agenda-modality">{t.modality}</label>
          <select id="agenda-modality" value={modality} disabled={state === "loading"} onChange={(event) => setModality(event.target.value)}><option value="">{t.all}</option>{filterCatalogs.modalities.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>
        </>}
        <button type="submit" disabled={state === "loading"}>{t.search}</button>
      </form>}
      {events && !editor && !action && !history && !detail && <>
        {events.length === 0 ? <p>{t.empty}</p> : <ul>{events.map((event) => <li key={event.id}>
          <strong>{event.title}</strong> — {t.date}: {formatCivilDate(event.civilDate, locale)}
          {event.startsAt && <>; {t.time}: {formatStart(event.startsAt, event.timeZone, locale)}</>}; {t.zone}: {event.timeZone}
          {event.cancelledAt && <> — {t.cancelled}</>}{event.completedAt && <> — {t.completed}</>}
          {!deleted && <button type="button" onClick={() => { setCatalogOpen(false); setDetail(event.id); }} aria-label={`${locale === "es-MX" ? "Ver detalle" : "View details"}: ${event.title}`}>{locale === "es-MX" ? "Ver detalle" : "View details"}</button>}
          <button type="button" onClick={() => { setCatalogOpen(false); setHistory(event.id); }} aria-label={`${locale === "es-MX" ? "Ver historial" : "View history"}: ${event.title}`}>{locale === "es-MX" ? "Ver historial" : "View history"}</button>
          {contexts.find((item) => item.calendarId === selected)?.kind === "personal" && !deleted && !event.cancelledAt && <button type="button" onClick={() => { setCatalogOpen(false); setEditor({ eventId: event.id, historical: true }); }} aria-label={`${locale === "es-MX" ? "Corregir cita histórica" : "Correct historical event"}: ${event.title}`}>{locale === "es-MX" ? "Corregir cita histórica" : "Correct historical event"}</button>}
          {contexts.find((item) => item.calendarId === selected)?.kind === "personal" && !deleted && !event.cancelledAt && !event.completedAt && <><button type="button" onClick={() => { setCatalogOpen(false); setEditor({ eventId: event.id }); }} aria-label={`${t.edit}: ${event.title}`}>{t.edit}</button><button type="button" onClick={() => { setCatalogOpen(false); setAction({ kind: "cancel", event }); }} aria-label={`${t.cancelEvent}: ${event.title}`}>{t.cancelEvent}</button></>}
          {contexts.find((item) => item.calendarId === selected)?.kind === "personal" && !deleted && !event.completedAt && <button type="button" onClick={() => { setCatalogOpen(false); setAction({ kind: "delete", event }); }} aria-label={`${t.deleteEvent}: ${event.title}`}>{t.deleteEvent}</button>}
          {deleted && <button type="button" onClick={() => { setCatalogOpen(false); setAction({ kind: "restore", event }); }} aria-label={`${t.restore}: ${event.title}`}>{t.restore}</button>}
        </li>)}</ul>}
        <div className="auth-actions">
          <button type="button" disabled={state === "loading" || page === 1} onClick={() => loadEvents(selected, appliedQuery, page - 1, deleted, appliedDate, appliedFilters)}>{t.previous}</button>
          <span>{t.page} {page}</span>
          <button type="button" disabled={state === "loading" || events.length < 25} onClick={() => loadEvents(selected, appliedQuery, page + 1, deleted, appliedDate, appliedFilters)}>{t.next}</button>
        </div>
      </>}
    </>}
  </section>;
}
