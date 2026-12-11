import React, { useEffect, useState } from "react";
import AssignmentAcknowledgement from "./AssignmentAcknowledgement.jsx";

const labels = {
  "es-MX": { heading: "Detalle de la cita", loading: "Consultando…", error: "No se pudo consultar la cita o ya no está disponible.", close: "Cerrar", title: "Título", reason: "Motivo", location: "Lugar", address: "Dirección", personName: "Persona", caseReference: "Expediente", civilDate: "Fecha", civilEndExclusive: "Fecha de fin exclusiva", timeZone: "Zona horaria", startsAt: "Inicio", endsAt: "Fin", visibility: "Visibilidad", priority: "Prioridad", modality: "Modalidad", timeKind: "Tipo de fecha", allDayBusy: "Ocupar el día completo", yes: "Sí", no: "No", PRIVATE: "Privada", SHARED: "Compartida", LOW: "Baja", NORMAL: "Normal", HIGH: "Alta", URGENT: "Urgente", IN_PERSON: "Presencial", VIRTUAL: "Virtual", PHONE: "Telefónica", CUSTOM: "Personalizada", TIMED: "Con horario", DATE_ONLY: "Sin hora", ALL_DAY: "Todo el día" },
  "en-US": { heading: "Event details", loading: "Loading…", error: "The event could not be loaded or is no longer available.", close: "Close", title: "Title", reason: "Reason", location: "Location", address: "Address", personName: "Person", caseReference: "Case reference", civilDate: "Date", civilEndExclusive: "Exclusive end date", timeZone: "Time zone", startsAt: "Start", endsAt: "End", visibility: "Visibility", priority: "Priority", modality: "Modality", timeKind: "Date type", allDayBusy: "Mark all day as busy", yes: "Yes", no: "No", PRIVATE: "Private", SHARED: "Shared", LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent", IN_PERSON: "In person", VIRTUAL: "Virtual", PHONE: "Phone", CUSTOM: "Custom", TIMED: "Timed", DATE_ONLY: "Date only", ALL_DAY: "All day" },
};

export default function EventDetail({ cache, calendarId, eventId, locale, onClose, onUnauthorized }) {
  const t = labels[locale];
  const [event, setEvent] = useState(null);
  const [state, setState] = useState("loading");
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await cache.get(`/api/v1/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`);
        if (!active) return;
        if (response.status === 401) { onUnauthorized(); return; }
        if (response.status !== 200) throw new Error("unavailable");
        const body = await response.json();
        if (!active) return;
        const value = body.event;
        if (!value || value.id !== eventId || typeof value.title !== "string" || typeof value.civilDate !== "string" || typeof value.timeZone !== "string") throw new Error("invalid");
        setEvent(value); setState("idle");
      } catch { if (active) { setEvent(null); setState("error"); } }
    })();
    return () => { active = false; };
  }, [cache, calendarId, eventId, onUnauthorized]);
  const fields = ["title", "reason", "location", "address", "personName", "caseReference", "civilDate", "civilEndExclusive", "timeZone", "startsAt", "endsAt", "timeKind", "visibility", "priority", "modality"];
  return <section aria-labelledby="event-detail-heading">
    <h3 id="event-detail-heading">{t.heading}</h3>
    <p role="status">{state === "loading" ? t.loading : state === "error" ? t.error : ""}</p>
    {event && <dl>{fields.map((key) => {
      const value = key === "modality" && event.modality === "CUSTOM" && event.customModalityName ? event.customModalityName : event[key];
      if (typeof value !== "string" || !value) return null;
      const display = ["civilDate", "civilEndExclusive"].includes(key) ? value.slice(0, 10) : ["timeKind", "visibility", "priority", "modality"].includes(key) && !(key === "modality" && event.modality === "CUSTOM" && event.customModalityName) ? t[value] || value : value;
      return <React.Fragment key={key}><dt>{t[key]}</dt><dd>{display}</dd></React.Fragment>;
    })}{event.timeKind === "ALL_DAY" && typeof event.allDayBusy === "boolean" && <><dt>{t.allDayBusy}</dt><dd>{event.allDayBusy ? t.yes : t.no}</dd></>}</dl>}
    {event && <AssignmentAcknowledgement key={`${event.id}:${event.revision}`} calendarId={calendarId} event={event} locale={locale} onUnauthorized={onUnauthorized} />}
    <button type="button" onClick={onClose}>{t.close}</button>
  </section>;
}
