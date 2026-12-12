import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";

export function RecurrencePreview({ locale, onUnauthorized }: { locale: Locale; onUnauthorized(): void }) {
  const es = locale === "es-MX";
  const [start, setStart] = useState("");
  const [windowStart, setWindowStart] = useState("");
  const [end, setEnd] = useState("");
  const [frequency, setFrequency] = useState("MONTHLY");
  const [interval, setInterval] = useState("1");
  const [endType, setEndType] = useState("NEVER");
  const [until, setUntil] = useState("");
  const [count, setCount] = useState("1");
  const [results, setResults] = useState<{ ordinal: number; date: string }[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [active, setActive] = useState<Record<string, unknown> | null>(null);
  const flight = useRef(false); const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  function clear() { generation.current++; setResults([]); setNext(null); setActive(null); setLoaded(false); setMessage(""); }
  async function preview(rule: Record<string, unknown>, ordinal: number) {
    if (flight.current) return;
    flight.current = true; setBusy(true); setMessage(""); const turn = generation.current;
    try {
      const response = await post("/api/v1/appointments/civil/recurrence-preview", { rule, window: { start: windowStart || start, end, nextOrdinal: ordinal, maxOccurrences: 50, maxScanned: 1000 } });
      if (turn !== generation.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (!Array.isArray(data.occurrences) || !(data.nextOrdinal === null || Number.isInteger(data.nextOrdinal)) || !data.occurrences.every((item: { date: unknown; ordinal: unknown }) => typeof item.date === "string" && Number.isInteger(item.ordinal))) throw new Error();
      setResults(old => ordinal === 0 ? data.occurrences : [...old, ...data.occurrences]);
      setNext(data.nextOrdinal); setActive(rule); setLoaded(true);
    } catch { if (turn === generation.current) setMessage(es ? "No se pudo calcular la vista previa. Revisa los datos." : "Could not calculate the preview. Check the details."); }
    finally { flight.current = false; if (turn === generation.current) setBusy(false); }
  }
  function submit() {
    if (flight.current) return;
    const n = Number(interval), c = Number(count);
    if (!start || !end || (windowStart || start) >= end || !Number.isInteger(n) || n < 1 || n > 10000 || (endType === "UNTIL" && (!until || until < start)) || (endType === "COUNT" && (!Number.isInteger(c) || c < 1 || c > 2147483647))) { setMessage(es ? "Revisa las fechas y los valores." : "Check the dates and values."); return; }
    clear();
    void preview({ startDate: start, frequency, interval: n, end: endType === "COUNT" ? { type: "COUNT", count: c } : endType === "UNTIL" ? { type: "UNTIL", date: until } : { type: "NEVER" } }, 0);
  }
  return <section><h3>{es ? "Vista previa de recurrencia" : "Recurrence preview"}</h3><p>{es ? "Solo calcula fechas; todavía no crea una serie ni citas." : "Calculates dates only; it does not create a series or appointments."}</p>
    <fieldset disabled={busy}><label>{es ? "Fecha inicial" : "Start date"}<input type="date" value={start} onChange={e => { setStart(e.target.value); clear(); }} /></label><label>{es ? "Consultar desde (opcional)" : "Preview from (optional)"}<input type="date" value={windowStart} onChange={e => { setWindowStart(e.target.value); clear(); }} /></label><label>{es ? "Fin exclusivo de la vista" : "Exclusive preview end"}<input type="date" value={end} onChange={e => { setEnd(e.target.value); clear(); }} /></label>
      <label>{es ? "Frecuencia" : "Frequency"}<select value={frequency} onChange={e => { setFrequency(e.target.value); clear(); }}><option value="DAILY">{es ? "Diaria" : "Daily"}</option><option value="WEEKLY">{es ? "Semanal" : "Weekly"}</option><option value="MONTHLY">{es ? "Mensual" : "Monthly"}</option><option value="YEARLY">{es ? "Anual" : "Yearly"}</option></select></label>
      <label>{es ? "Intervalo" : "Interval"}<input type="number" min="1" max="10000" value={interval} onChange={e => { setInterval(e.target.value); clear(); }} /></label><label>{es ? "Final de la serie" : "Series end"}<select value={endType} onChange={e => { setEndType(e.target.value); clear(); }}><option value="NEVER">{es ? "Sin fecha final" : "No end date"}</option><option value="UNTIL">{es ? "En una fecha" : "On a date"}</option><option value="COUNT">{es ? "Por número de ocurrencias" : "By occurrence count"}</option></select></label>
      {endType === "UNTIL" && <label>{es ? "Fecha final inclusiva" : "Inclusive end date"}<input type="date" value={until} onChange={e => { setUntil(e.target.value); clear(); }} /></label>}{endType === "COUNT" && <label>{es ? "Número de ocurrencias" : "Occurrence count"}<input type="number" min="1" max="2147483647" value={count} onChange={e => { setCount(e.target.value); clear(); }} /></label>}<button type="button" onClick={submit}>{es ? "Calcular" : "Calculate"}</button></fieldset>
    {message && <p role="alert">{message}</p>}{loaded && !results.length && <p>{next === null ? (es ? "Sin fechas en la vista." : "No dates in the preview.") : (es ? "Sin fechas todavía; hay más por explorar." : "No dates yet; more remain to scan.")}</p>}<ol>{results.map(item => <li key={item.ordinal}>{item.date}</li>)}</ol>{active && next !== null && <button type="button" disabled={busy} onClick={() => void preview(active, next)}>{es ? "Ver más" : "Show more"}</button>}</section>;
}
