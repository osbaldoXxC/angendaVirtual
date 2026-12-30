import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
type Content = { title: string; reason: string; place: string };
type Item = {
  revision: number;
  actorId: string;
  occurredAt: string;
  previousContent: Content;
  correctedContent: Content;
  justification: string;
};
const validContent = (value: Content) =>
  value &&
  typeof value === "object" &&
  typeof value.title === "string" &&
  typeof value.reason === "string" &&
  typeof value.place === "string";
export function HistoricalCorrectionHistory({
  locale,
  appointmentId,
  civil = false,
  onUnauthorized,
}: {
  locale: Locale;
  appointmentId: string;
  civil?: boolean;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(next?: number) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const base = `/api/v1/appointments/${civil ? "civil/" : ""}${encodeURIComponent(appointmentId)}/historical-corrections/history`;
      const response = await getWithSession(
        next ? `${base}/page/${next}` : base,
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
        !Array.isArray(data.items) ||
        !(data.nextCursor === null || Number.isInteger(data.nextCursor)) ||
        !data.items.every(
          (item: Item) =>
            Number.isInteger(item.revision) &&
            typeof item.actorId === "string" &&
            typeof item.occurredAt === "string" &&
            Number.isFinite(Date.parse(item.occurredAt)) &&
            typeof item.justification === "string" &&
            validContent(item.previousContent) &&
            validContent(item.correctedContent),
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const content = (value: Content) => (
    <ul>
      <li>
        {es ? "Título" : "Title"}: {value.title}
      </li>
      <li>
        {es ? "Motivo" : "Reason"}: {value.reason}
      </li>
      <li>
        {es ? "Lugar" : "Place"}: {value.place}
      </li>
    </ul>
  );
  return (
    <section>
      <h3>{es ? "Historial de correcciones" : "Correction history"}</h3>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      <button type="button" disabled={busy} onClick={() => void load()}>
        {es ? "Consultar correcciones" : "Load corrections"}
      </button>
      {error && (
        <p role="alert">
          {es ? "No se pudo cargar el historial." : "Could not load history."}
        </p>
      )}
      {loaded && !items.length && (
        <p>{es ? "Sin correcciones." : "No corrections."}</p>
      )}
      {items.map((item) => (
        <article key={item.revision}>
          <p>
            {es ? "Corrección" : "Correction"} {item.revision} ·{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.occurredAt))}{" "}
            · {es ? "Autor" : "Actor"}: {item.actorId}
          </p>
          <p>
            {es ? "Justificación" : "Justification"}: {item.justification}
          </p>
          <strong>{es ? "Antes" : "Before"}</strong>
          {content(item.previousContent)}
          <strong>{es ? "Después" : "After"}</strong>
          {content(item.correctedContent)}
        </article>
      ))}
      {cursor !== null && (
        <button type="button" disabled={busy} onClick={() => void load(cursor)}>
          {es ? "Cargar más" : "Load more"}
        </button>
      )}
    </section>
  );
}
