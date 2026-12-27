import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { postReadWithSession } from "./http";
import type { Locale } from "./messages";
type Occurrence = {
  ordinal: number;
  type: "DATE_ONLY" | "ALL_DAY";
  startDate: string;
  endDate?: string;
  busy?: boolean;
};
const date = /^\d{4}-\d{2}-\d{2}$/;
export function SeriesProjection({
  locale,
  draftId,
  draftVersion,
  onUnauthorized,
}: {
  locale: Locale;
  draftId: string;
  draftVersion: number;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX",
    generation = useRef(0),
    flight = useRef(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [active, setActive] = useState<{ start: string; end: string } | null>(
    null,
  );
  const [items, setItems] = useState<Occurrence[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function clear() {
    generation.current++;
    setItems([]);
    setNext(null);
    setActive(null);
    setLoaded(false);
    setMessage("");
  }
  async function load(window: { start: string; end: string }, ordinal: number) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await postReadWithSession(
        `/api/v1/civil-series-drafts/${encodeURIComponent(draftId)}/window`,
        {
          ...window,
          nextOrdinal: ordinal,
          maxOccurrences: 50,
          maxScanned: 1000,
        },
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        if (response.status === 422) {
          setMessage(
            es
              ? "Una ocurrencia excede el rango de fechas permitido."
              : "An occurrence exceeds the supported date range.",
          );
          return;
        }
        throw Error();
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (data?.version !== draftVersion) {
        setItems([]);
        setNext(null);
        setActive(null);
        setLoaded(false);
        setMessage(
          es
            ? "El borrador cambió. Cierra y vuelve a cargarlo."
            : "The draft changed. Close and reload it.",
        );
        return;
      }
      if (
        !data ||
        data.state !== "DRAFT" ||
        !Array.isArray(data.occurrences) ||
        !(
          data.nextOrdinal === null ||
          (Number.isInteger(data.nextOrdinal) && data.nextOrdinal > ordinal)
        ) ||
        !data.occurrences.every(
          (x: Occurrence) =>
            x &&
            Number.isInteger(x.ordinal) &&
            x.ordinal >= ordinal &&
            typeof x.startDate === "string" &&
            date.test(x.startDate) &&
            (x.type === "DATE_ONLY" ||
              (x.type === "ALL_DAY" &&
                typeof x.endDate === "string" &&
                date.test(x.endDate) &&
                typeof x.busy === "boolean")),
        )
      )
        throw Error();
      setItems((old) =>
        ordinal === 0 ? data.occurrences : [...old, ...data.occurrences],
      );
      setNext(data.nextOrdinal);
      setActive(window);
      setLoaded(true);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo calcular; revisa el rango."
            : "Could not calculate; check the range.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function submit() {
    if (!date.test(start) || !date.test(end) || start >= end) {
      setMessage(es ? "Revisa el rango de fechas." : "Check the date range.");
      return;
    }
    clear();
    void load({ start, end }, 0);
  }
  return (
    <section>
      <h4>{es ? "Proyección del borrador" : "Draft projection"}</h4>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      <p>
        {es
          ? "Solo muestra fechas; no crea citas ni disponibilidad."
          : "Shows dates only; no appointments or availability are created."}
      </p>
      <fieldset disabled={busy}>
        <label>
          {es ? "Desde" : "From"}
          <input
            type="date"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              clear();
            }}
          />
        </label>
        <label>
          {es ? "Hasta exclusiva" : "Exclusive end"}
          <input
            type="date"
            value={end}
            onChange={(e) => {
              setEnd(e.target.value);
              clear();
            }}
          />
        </label>
        <button type="button" onClick={submit}>
          {es ? "Calcular fechas" : "Calculate dates"}
        </button>
      </fieldset>
      {message && <p role="alert">{message}</p>}
      {loaded && !items.length && (
        <p>
          {next === null
            ? es
              ? "Sin fechas en el rango."
              : "No dates in this range."
            : es
              ? "Hay más fechas por revisar."
              : "More dates remain to scan."}
        </p>
      )}
      <ol>
        {items.map((item) => (
          <li key={item.ordinal}>
            {item.startDate}
            {item.endDate
              ? ` – ${item.endDate} (${es ? "fin exclusivo" : "exclusive end"})`
              : ""}
          </li>
        ))}
      </ol>
      {active && next !== null && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void load(active, next)}
        >
          {es ? "Más fechas" : "More dates"}
        </button>
      )}
    </section>
  );
}
