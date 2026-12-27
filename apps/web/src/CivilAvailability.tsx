import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";
type Interval = { startDate: string; endDate: string };
export function CivilAvailability({
  locale,
  ownerId,
  onUnauthorized,
}: {
  locale: Locale;
  ownerId: string;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [items, setItems] = useState<Interval[]>([]);
  const [coverage, setCoverage] = useState<"complete" | "incomplete" | null>(
    null,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load() {
    if (flight.current) return;
    setItems([]);
    setCoverage(null);
    setError("");
    if (!ownerId || !start || !end || start >= end) {
      setError(
        es
          ? "Revisa el propietario y el rango de fechas."
          : "Check the owner and date range.",
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    const turn = generation.current;
    try {
      const response = await post(
        `/api/v1/availability/${encodeURIComponent(ownerId)}/civil`,
        { startDate: start, endDate: end },
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.intervals) ||
        !["complete", "incomplete"].includes(data.coverage) ||
        !data.intervals.every(
          (item: Interval) =>
            /^\d{4}-\d{2}-\d{2}$/.test(item.startDate) &&
            /^\d{4}-\d{2}-\d{2}$/.test(item.endDate) &&
            item.startDate < item.endDate,
        )
      )
        throw Error();
      setItems(data.intervals);
      setCoverage(data.coverage);
    } catch {
      if (turn === generation.current)
        setError(
          es
            ? "No se pudo consultar la disponibilidad."
            : "Could not check availability.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <section>
      <h3>{es ? "Días completos ocupados" : "Busy all-day dates"}</h3>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      <p>
        {es
          ? "Solo fechas civiles; el fin es exclusivo. No incluye horarios ni citas de solo fecha."
          : "Civil dates only; the end is exclusive. Timed and date-only appointments are not included."}
      </p>
      <fieldset disabled={busy}>
        <label>
          {es ? "Fecha inicial" : "Start date"}
          <input
            type="date"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              setCoverage(null);
              setItems([]);
            }}
          />
        </label>
        <label>
          {es ? "Fecha final exclusiva" : "Exclusive end date"}
          <input
            type="date"
            value={end}
            onChange={(e) => {
              setEnd(e.target.value);
              setCoverage(null);
              setItems([]);
            }}
          />
        </label>
        <button type="button" onClick={() => void load()}>
          {es ? "Consultar días" : "Check dates"}
        </button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {coverage && (
        <p>
          {coverage === "incomplete"
            ? es
              ? "Cobertura incompleta: no interpretes los días sin resultados como libres."
              : "Incomplete coverage: do not treat dates without results as free."
            : es
              ? "No hay otros tipos de cita en la agenda consultada."
              : "There are no other appointment types in the queried agenda."}
        </p>
      )}
      <ul>
        {items.map((item, index) => (
          <li key={`${item.startDate}-${item.endDate}-${index}`}>
            {item.startDate} – {item.endDate} (
            {es ? "fin exclusivo" : "exclusive end"})
          </li>
        ))}
      </ul>
    </section>
  );
}
