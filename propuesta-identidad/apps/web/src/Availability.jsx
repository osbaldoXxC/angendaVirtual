import React, { useEffect, useRef, useState } from "react";

export default function Availability({ calendarId, locale, onClose, onUnauthorized }) {
  const es = locale === "es-MX";
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [range, setRange] = useState(null);
  const [occupied, setOccupied] = useState(null);
  const [page, setPage] = useState(1);
  const [state, setState] = useState("idle");
  const generation = useRef(0);

  useEffect(() => {
    function discard() {
      generation.current += 1;
      setStart(""); setEnd(""); setRange(null); setOccupied(null); setPage(1); setState("hidden");
    }
    function visibility() { if (document.visibilityState !== "visible") discard(); }
    window.addEventListener("blur", discard);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      generation.current += 1;
      window.removeEventListener("blur", discard);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [calendarId]);

  async function load(selectedRange, requestedPage) {
    const current = ++generation.current;
    setOccupied(null); setState("loading");
    const params = new URLSearchParams({ ...selectedRange, page: String(requestedPage), pageSize: "25" });
    try {
      const response = await fetch(`/api/v1/calendars/${encodeURIComponent(calendarId)}/availability?${params}`, { credentials: "include", cache: "no-store" });
      if (current !== generation.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status !== 200) throw new Error("unavailable");
      const body = await response.json();
      if (current !== generation.current) return;
      const validInstant = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
      if (!Array.isArray(body.occupied) || !body.occupied.every((item) => item && validInstant(item.start) && (item.end === null || validInstant(item.end)))) throw new Error("invalid");
      setRange(selectedRange); setPage(requestedPage); setOccupied(body.occupied); setState("idle");
    } catch { if (current === generation.current) setState("error"); }
  }

  function submit(event) {
    event.preventDefault();
    const from = new Date(start);
    const to = new Date(end);
    if (!start || !end || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from) {
      generation.current += 1; setOccupied(null); setRange(null); setState("invalid"); return;
    }
    void load({ start: from.toISOString(), end: to.toISOString() }, 1);
  }

  const format = (instant) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", hour12: true }).format(new Date(instant));
  return <section aria-labelledby="availability-heading">
    <h3 id="availability-heading">{es ? "Consultar disponibilidad" : "Check availability"}</h3>
    <p>{es ? "Las fechas usan la zona horaria de este dispositivo. Se muestran solo períodos ocupados." : "Dates use this device’s time zone. Only busy periods are shown."}</p>
    <form onSubmit={submit}>
      <label htmlFor="availability-start">{es ? "Desde" : "From"}</label>
      <input id="availability-start" type="datetime-local" required value={start} disabled={state === "loading"} onChange={(event) => { setStart(event.target.value); setOccupied(null); setRange(null); setState("idle"); }} />
      <label htmlFor="availability-end">{es ? "Hasta" : "Until"}</label>
      <input id="availability-end" type="datetime-local" required value={end} disabled={state === "loading"} onChange={(event) => { setEnd(event.target.value); setOccupied(null); setRange(null); setState("idle"); }} />
      <button type="submit" disabled={state === "loading"}>{es ? "Consultar" : "Check"}</button>
    </form>
    <p role="status">{state === "loading" ? (es ? "Consultando…" : "Loading…") : state === "invalid" ? (es ? "El fin debe ser posterior al inicio." : "The end must be later than the start.") : state === "error" ? (es ? "No se pudo consultar la disponibilidad." : "Availability could not be loaded.") : state === "hidden" ? (es ? "Consulta de nuevo la disponibilidad." : "Check availability again.") : occupied?.length === 0 ? (es ? "No hay períodos ocupados en esta página." : "There are no busy periods on this page.") : ""}</p>
    {occupied && <><ul>{occupied.map((item, index) => <li key={index}>{format(item.start)} {item.end === null ? (es ? "(sin hora de fin)" : "(no end time)") : `– ${format(item.end)}`}</li>)}</ul>
      <div className="auth-actions"><button type="button" disabled={state === "loading" || page === 1} onClick={() => load(range, page - 1)}>{es ? "Página anterior" : "Previous page"}</button><span>{es ? "Página" : "Page"} {page}</span><button type="button" disabled={state === "loading" || occupied.length < 25} onClick={() => load(range, page + 1)}>{es ? "Página siguiente" : "Next page"}</button></div></>}
    <button type="button" onClick={onClose}>{es ? "Cerrar" : "Close"}</button>
  </section>;
}
