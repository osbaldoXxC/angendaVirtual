import React, { useEffect, useRef, useState } from "react";

const words = {
  "es-MX": { create: "Nueva cita", edit: "Editar cita", title: "Título", reason: "Motivo", location: "Lugar", address: "Dirección", person: "Persona (opcional)", reference: "Expediente (opcional)", date: "Fecha", zone: "Zona horaria IANA", kind: "Tipo de fecha", timed: "Con horario", dateOnly: "Sin hora", allDay: "Todo el día", start: "Inicio ISO con offset", end: "Fin ISO con offset (opcional)", timeHelp: "Ejemplo de formato: 2027-01-15T09:00:00-06:00. Al editar, vuelve a introducir inicio y fin con el offset de la zona de la cita.", civilEnd: "Fecha de fin exclusiva (opcional)", busy: "Ocupar el día completo", visibility: "Visibilidad", private: "Privada", shared: "Compartida", priority: "Prioridad", low: "Baja", normal: "Normal", high: "Alta", urgent: "Urgente", modality: "Modalidad", inPerson: "Presencial", virtual: "Virtual", phone: "Telefónica", custom: "Modalidad personalizada actual", save: "Guardar", cancel: "Cancelar", loading: "Consultando…", error: "No se pudo completar la operación. Revisa los datos o consulta de nuevo.", invalid: "Revisa los campos y el formato de fecha y hora.", stale: "La cita cambió o dejó de estar disponible. Vuelve a consultarla antes de editar.", conflict: "La cita se cruza con los siguientes períodos ocupados:", confirm: "Confirmar y guardar", back: "Volver a editar", uncertain: "No se pudo confirmar el resultado. Consulta la agenda antes de intentar de nuevo.", privatize: "Para hacer privada una cita compartida se necesita el flujo de privatización, que aún no está disponible aquí.", saved: "Cita guardada.", noEnd: "Sin fin indicado" },
  "en-US": { create: "New event", edit: "Edit event", title: "Title", reason: "Reason", location: "Location", address: "Address", person: "Person (optional)", reference: "Case reference (optional)", date: "Date", zone: "IANA time zone", kind: "Date type", timed: "Timed", dateOnly: "Date only", allDay: "All day", start: "Start ISO with offset", end: "End ISO with offset (optional)", timeHelp: "Format example: 2027-01-15T09:00:00-06:00. When editing, enter the start and end again with the event time zone offset.", civilEnd: "Exclusive end date (optional)", busy: "Mark all day as busy", visibility: "Visibility", private: "Private", shared: "Shared", priority: "Priority", low: "Low", normal: "Normal", high: "High", urgent: "Urgent", modality: "Modality", inPerson: "In person", virtual: "Virtual", phone: "Phone", custom: "Current custom modality", save: "Save", cancel: "Cancel", loading: "Loading…", error: "Could not complete the request. Check the fields or load the schedule again.", invalid: "Check the fields and date and time format.", stale: "The event changed or is no longer available. Load it again before editing.", conflict: "The event overlaps these busy periods:", confirm: "Confirm and save", back: "Back to editing", uncertain: "The result could not be confirmed. Check the schedule before trying again.", privatize: "Making a shared event private requires the privatization flow, which is not yet available here.", saved: "Event saved.", noEnd: "No end specified" },
};
const validCategoryIds = (ids) => Array.isArray(ids) && ids.length <= 10 && ids.every((id) => typeof id === "string") && new Set(ids).size === ids.length;
const csrfPattern = /^[A-Za-z0-9_-]{43}$/;
const instantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/;

export default function EventEditor({ cache, locale, calendarId, isWork, eventId, historical = false, onClose, onSaved, onUnauthorized }) {
  const t = words[locale];
  const [event, setEvent] = useState(eventId ? null : {});
  const [kind, setKind] = useState("TIMED");
  const [modality, setModality] = useState("IN_PERSON");
  const [state, setState] = useState(eventId ? "loading" : "idle");
  const [conflict, setConflict] = useState(null);
  const [historyConfirmation, setHistoryConfirmation] = useState(null);
  const [catalogs, setCatalogs] = useState(null);
  const [catalogError, setCatalogError] = useState(false);
  const [customModalityId, setCustomModalityId] = useState("");
  const [categoryIds, setCategoryIds] = useState([]);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const base = `/api/v1/calendars/${encodeURIComponent(calendarId)}/events`;

  async function read(path) {
    const cacheable = /^\/api\/v1\/calendars\/[^/]+\/(?:catalog\/(?:CATEGORY|MODALITY)|events\/[^/]+)$/.test(path);
    const response = cacheable ? await cache.get(path) : await fetch(path, { credentials: "include", cache: "no-store" });
    if (!mounted.current) return null;
    if (response.status === 401) { onUnauthorized(); return null; }
    if (response.status !== 200) throw new Error("unavailable");
    const token = response.headers.get("X-Agenda-CSRF");
    if (!token || !csrfPattern.test(token)) throw new Error("unavailable");
    return { body: await response.json(), token };
  }

  useEffect(() => {
    mounted.current = true;
    let active = true;
    setCatalogs(null); setCatalogError(false); setCategoryIds([]);
    if (eventId) (async () => {
      try {
        const result = await read(`${base}/${encodeURIComponent(eventId)}`);
        if (!active || !mounted.current || !result) return;
        const value = result.body.event;
        if (!value || value.id !== eventId || !Number.isInteger(value.revision) || value.revision < 1 || !["TIMED", "DATE_ONLY", "ALL_DAY"].includes(value.timeKind)) throw new Error("invalid");
        setEvent(value); setCategoryIds(validCategoryIds(value.categoryIds) ? value.categoryIds : []); setKind(value.timeKind); setModality(value.modality); setCustomModalityId(value.customModalityId || ""); setState("idle");
      } catch { if (active && mounted.current) setState("error"); }
    })();
    (async () => {
      try {
        const root = `/api/v1/calendars/${encodeURIComponent(calendarId)}/catalog`;
        const [categories, modalities] = await Promise.all([read(`${root}/CATEGORY`), read(`${root}/MODALITY`)]);
        if (!active || !mounted.current || !categories || !modalities) return;
        const valid = (result, kind) => Array.isArray(result.body.entries) && result.body.entries.every((entry) => entry.kind === kind && typeof entry.id === "string" && typeof entry.name === "string" && entry.retiredAt === null);
        if (!valid(categories, "CATEGORY") || !valid(modalities, "MODALITY")) throw new Error("invalid");
        setCatalogs({ categories: categories.body.entries, modalities: modalities.body.entries });
      } catch { if (active && mounted.current) setCatalogError(true); }
    })();
    return () => { active = false; mounted.current = false; };
  }, [calendarId, eventId]);

  async function save(payload, proof) {
    if (inFlight.current) return;
    inFlight.current = true; setState("loading");
    let sent = false;
    try {
      const context = await read("/api/v1/calendar-contexts");
      if (!mounted.current || !context) return;
      if (!Array.isArray(context.body.contexts) || !context.body.contexts.some((item) => item.calendarId === calendarId && item.kind === (isWork ? "work" : "personal"))) { setState("stale"); return; }
      let token = context.token;
      if (eventId) {
        const current = await read(`${base}/${encodeURIComponent(eventId)}`);
        if (!mounted.current || !current) return;
        if (current.body.event?.revision !== event.revision) { setState("stale"); return; }
        token = current.token;
      }
      const headers = { "Content-Type": "application/json", "X-Agenda-CSRF": token };
      if (eventId) headers["If-Match"] = `"${event.revision}"`;
      if (proof) headers["X-Agenda-Conflict-Confirmation"] = proof;
      cache.clear();
      sent = true;
      const response = await fetch(eventId ? `${base}/${encodeURIComponent(eventId)}${historical ? "/historical-correction" : ""}` : base, { method: eventId ? "PATCH" : "POST", credentials: "include", cache: "no-store", headers, body: JSON.stringify(payload) });
      if (!mounted.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status === (eventId ? 200 : 201)) { onSaved(); return; }
      if (response.status === 412 || response.status === 404) { setState("stale"); setConflict(null); return; }
      if (response.status === 409) {
        const body = await response.json();
        if (!mounted.current) return;
        if (body.status === "conflict" && csrfPattern.test(body.confirmation) && Array.isArray(body.occupied) && body.occupied.every((slot) => typeof slot.start === "string" && (slot.end === null || typeof slot.end === "string"))) {
          setConflict({ payload, confirmation: body.confirmation, occupied: body.occupied }); setState("idle"); return;
        }
        setConflict(null); setState(body.status === "privatization-required" ? "privatize" : "stale"); return;
      }
      setConflict(null); setState(response.status >= 500 ? "uncertain" : "error");
    } catch { if (mounted.current) { setConflict(null); setState(sent ? "uncertain" : "error"); } }
    finally { inFlight.current = false; }
  }

  async function saveCategories() {
    if (inFlight.current || !eventId || isWork || !validCategoryIds(event?.categoryIds)) return;
    inFlight.current = true; setState("loading");
    let sent = false;
    try {
      const context = await read("/api/v1/calendar-contexts");
      if (!mounted.current || !context) return;
      if (!Array.isArray(context.body.contexts) || !context.body.contexts.some((item) => item.calendarId === calendarId && item.kind === "personal")) { setState("stale"); return; }
      const current = await read(`${base}/${encodeURIComponent(eventId)}`);
      if (!mounted.current || !current) return;
      if (current.body.event?.id !== eventId || current.body.event.revision !== event.revision) { setState("stale"); return; }
      const catalog = await read(`/api/v1/calendars/${encodeURIComponent(calendarId)}/catalog/CATEGORY`);
      if (!mounted.current || !catalog) return;
      const entries = catalog.body.entries;
      if (!Array.isArray(entries) || !entries.every((entry) => entry.kind === "CATEGORY" && typeof entry.id === "string" && typeof entry.name === "string" && entry.retiredAt === null)) throw new Error("invalid catalog");
      if (categoryIds.length > 10 || new Set(categoryIds).size !== categoryIds.length || categoryIds.some((id) => !entries.some((entry) => entry.id === id))) { setState("stale"); return; }
      cache.clear();
      sent = true;
      const response = await fetch(`${base}/${encodeURIComponent(eventId)}/categories`, { method: "PATCH", credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json", "X-Agenda-CSRF": catalog.token, "If-Match": `"${event.revision}"` }, body: JSON.stringify({ categoryIds }) });
      if (!mounted.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status === 200) { onSaved(); return; }
      if ([404, 409, 412].includes(response.status)) { setState("stale"); return; }
      setState(response.status >= 500 ? "uncertain" : "error");
    } catch { if (mounted.current) setState(sent ? "uncertain" : "error"); }
    finally { inFlight.current = false; }
  }

  function submit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const value = (name) => String(data.get(name) || "").trim();
    const payload = { title: value("title"), reason: value("reason"), location: value("location"), civilDate: value("date"), timeZone: value("zone"), visibility: historical ? event.visibility : value("visibility"), priority: value("priority"), modality, timeKind: kind, personName: value("person") || null, caseReference: value("reference") || null };
    if (value("address")) payload.address = value("address");
    if (modality === "CUSTOM") payload.customModalityId = customModalityId;
    if (!eventId) payload.categoryIds = categoryIds;
    if (kind === "TIMED") { payload.startsAt = value("start"); if (value("end")) payload.endsAt = value("end"); }
    else { if (value("civilEnd")) payload.civilEndExclusive = value("civilEnd"); if (kind === "ALL_DAY") payload.allDayBusy = data.has("busy"); }
    if ((modality === "CUSTOM" && !customModalityId) || categoryIds.length > 10 || ![payload.title, payload.reason, payload.location, payload.civilDate, payload.timeZone].every(Boolean) || (modality === "IN_PERSON" && !payload.address) || (kind === "TIMED" && (!instantPattern.test(payload.startsAt) || !Number.isFinite(Date.parse(payload.startsAt)) || (payload.endsAt && (!instantPattern.test(payload.endsAt) || !Number.isFinite(Date.parse(payload.endsAt)) || Date.parse(payload.endsAt) <= Date.parse(payload.startsAt))))) || (payload.civilEndExclusive && payload.civilEndExclusive <= payload.civilDate) || [payload.personName, payload.caseReference].some((v) => v?.includes("\0"))) { setState("invalid"); return; }
    if (historical) setHistoryConfirmation(payload);
    else save(payload);
  }

  return <section aria-labelledby="event-editor-heading">
    <h3 id="event-editor-heading">{historical ? (locale === "es-MX" ? "Corregir cita histórica" : "Correct historical event") : eventId ? t.edit : t.create}</h3>
    {historical && <p>{locale === "es-MX" ? "Solo se pueden corregir citas realizadas o pasadas. El servidor comprueba su estado y conserva la visibilidad y las categorías." : "Only completed or past events can be corrected. The server checks their state and retains visibility and categories."}</p>}
    <p role="status">{state === "idle" ? "" : t[state] || t.error}</p>
    {event && <form onSubmit={submit}>
      <fieldset disabled={state === "loading" || state === "uncertain" || state === "stale" || !!conflict || !!historyConfirmation}>
        {[['title', t.title], ['reason', t.reason], ['location', t.location]].map(([name, label]) => <label key={name}>{label}<input name={name} defaultValue={event[name] || ""} required /></label>)}
        <label>{t.person}<input name="person" defaultValue={event.personName || ""} /></label>
        <label>{t.reference}<input name="reference" defaultValue={event.caseReference || ""} /></label>
        <label>{t.date}<input type="date" name="date" defaultValue={event.civilDate?.slice(0, 10) || ""} required /></label>
        <label>{t.zone}<input name="zone" defaultValue={event.timeZone || ""} required /></label>
        <label>{t.kind}<select value={kind} onChange={(e) => setKind(e.target.value)}><option value="TIMED">{t.timed}</option><option value="DATE_ONLY">{t.dateOnly}</option><option value="ALL_DAY">{t.allDay}</option></select></label>
        {kind === "TIMED" ? <><p id="event-time-help">{t.timeHelp}</p><label>{t.start}<input name="start" aria-describedby="event-time-help" required /></label><label>{t.end}<input name="end" aria-describedby="event-time-help" /></label></> : <><label>{t.civilEnd}<input type="date" name="civilEnd" defaultValue={event.civilEndExclusive?.slice(0, 10) || ""} /></label>{kind === "ALL_DAY" && <label><input type="checkbox" name="busy" defaultChecked={event.allDayBusy ?? true} />{t.busy}</label>}</>}
        <label>{t.visibility}<select name="visibility" disabled={historical} defaultValue={isWork ? "SHARED" : event.visibility || "PRIVATE"}>{!isWork && <option value="PRIVATE">{t.private}</option>}<option value="SHARED">{t.shared}</option></select></label>
        <label>{t.priority}<select name="priority" defaultValue={event.priority || "NORMAL"}><option value="LOW">{t.low}</option><option value="NORMAL">{t.normal}</option><option value="HIGH">{t.high}</option><option value="URGENT">{t.urgent}</option></select></label>
        <p role="status">{catalogError ? (locale === "es-MX" ? "No se pudieron consultar los catálogos." : "Could not load the catalogs.") : !catalogs ? t.loading : ""}</p>
        <label>{t.modality}<select value={modality === "CUSTOM" ? `CUSTOM:${customModalityId}` : modality} onChange={(e) => { const value = e.target.value; if (value.startsWith("CUSTOM:")) { setModality("CUSTOM"); setCustomModalityId(value.slice(7)); } else { setModality(value); setCustomModalityId(""); } }}><option value="IN_PERSON">{t.inPerson}</option><option value="VIRTUAL">{t.virtual}</option><option value="PHONE">{t.phone}</option>{event.modality === "CUSTOM" && !catalogs?.modalities.some((entry) => entry.id === event.customModalityId) && <option value={`CUSTOM:${event.customModalityId}`}>{t.custom}: {event.customModalityName}</option>}{catalogs?.modalities.map((entry) => <option key={entry.id} value={`CUSTOM:${entry.id}`}>{entry.name}</option>)}</select></label>
        {!eventId && catalogs && <fieldset><legend>{locale === "es-MX" ? "Categorías (hasta 10)" : "Categories (up to 10)"}</legend>{catalogs.categories.length === 0 ? <p>{locale === "es-MX" ? "No hay categorías disponibles." : "No categories available."}</p> : catalogs.categories.map((entry) => <label key={entry.id}><input type="checkbox" checked={categoryIds.includes(entry.id)} disabled={!categoryIds.includes(entry.id) && categoryIds.length >= 10} onChange={(e) => { const checked = e.target.checked; setCategoryIds((ids) => checked ? [...ids, entry.id] : ids.filter((id) => id !== entry.id)); }} />{entry.name}</label>)}</fieldset>}
        <label>{t.address}<input name="address" defaultValue={event.address || ""} required={modality === "IN_PERSON"} /></label>
        <button type="submit">{t.save}</button>
      </fieldset>
    </form>}
    {eventId && !historical && !isWork && event && catalogs && <fieldset disabled={state === "loading" || state === "uncertain" || state === "stale" || !!conflict || !validCategoryIds(event.categoryIds)}>
      <legend>{locale === "es-MX" ? "Administrar categorías" : "Manage categories"}</legend>
      <p>{locale === "es-MX" ? "Esta acción guarda solo las categorías y cierra el editor; los demás cambios sin guardar se perderán." : "This action saves only categories and closes the editor; other unsaved changes will be lost."}</p>
      {!validCategoryIds(event.categoryIds) ? <p>{locale === "es-MX" ? "No se pudieron consultar las categorías de la cita." : "Could not load the event categories."}</p> : null}
      {categoryIds.some((id) => !catalogs.categories.some((entry) => entry.id === id)) && <p>{locale === "es-MX" ? "La cita tiene categorías que ya no están disponibles. Al guardar se retirarán de esta cita." : "The event has categories that are no longer available. Saving will remove them from this event."}</p>}
      {catalogs.categories.length === 0 ? <p>{locale === "es-MX" ? "No hay categorías disponibles." : "No categories available."}</p> : catalogs.categories.map((entry) => <label key={entry.id}><input type="checkbox" checked={categoryIds.includes(entry.id)} disabled={!categoryIds.includes(entry.id) && categoryIds.filter((id) => catalogs.categories.some((item) => item.id === id)).length >= 10} onChange={(e) => { const checked = e.target.checked; setCategoryIds((ids) => checked ? [...ids, entry.id] : ids.filter((id) => id !== entry.id)); }} />{entry.name}</label>)}
      <button type="button" onClick={() => { setCategoryIds((ids) => ids.filter((id) => catalogs.categories.some((entry) => entry.id === id))); }} disabled={!categoryIds.some((id) => !catalogs.categories.some((entry) => entry.id === id))}>{locale === "es-MX" ? "Retirar categorías no disponibles" : "Remove unavailable categories"}</button>
      <button type="button" onClick={saveCategories} disabled={categoryIds.some((id) => !catalogs.categories.some((entry) => entry.id === id))}>{locale === "es-MX" ? "Guardar categorías" : "Save categories"}</button>
    </fieldset>}
    {historyConfirmation && <div><p>{locale === "es-MX" ? "¿Confirmas esta corrección histórica? Se guardará una revisión auditada." : "Confirm this historical correction? An audited revision will be saved."}</p><button type="button" disabled={state === "loading" || state === "uncertain" || state === "stale"} onClick={() => { const payload = historyConfirmation; setHistoryConfirmation(null); save(payload); }}>{locale === "es-MX" ? "Confirmar corrección" : "Confirm correction"}</button> <button type="button" disabled={state === "loading"} onClick={() => setHistoryConfirmation(null)}>{t.back}</button></div>}
    {conflict && <div><p>{t.conflict}</p><ul>{conflict.occupied.map((slot, index) => <li key={index}>{slot.start} — {slot.end || t.noEnd}</li>)}</ul><button type="button" disabled={state === "loading"} onClick={() => save(conflict.payload, conflict.confirmation)}>{t.confirm}</button> <button type="button" disabled={state === "loading"} onClick={() => setConflict(null)}>{t.back}</button></div>}
    <button type="button" disabled={state === "loading"} onClick={onClose}>{t.cancel}</button>
  </section>;
}
