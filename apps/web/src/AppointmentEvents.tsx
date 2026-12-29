import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
type Event = {
  id: string;
  actorId: string;
  operation: string;
  occurredAt: string;
};
export function AppointmentEvents({
  locale,
  appointmentId,
  onUnauthorized,
}: {
  locale: Locale;
  appointmentId: string;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [items, setItems] = useState<Event[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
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
  async function load(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const base = `/api/v1/appointments/${encodeURIComponent(appointmentId)}/events`;
      const response = await getWithSession(
        next ? `${base}/page/${encodeURIComponent(next)}` : base,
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
        !(data.nextCursor === null || typeof data.nextCursor === "string") ||
        !data.items.every(
          (item: Event) =>
            typeof item.id === "string" &&
            typeof item.actorId === "string" &&
            typeof item.operation === "string" &&
            typeof item.occurredAt === "string" &&
            Number.isFinite(Date.parse(item.occurredAt)),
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
  return (
    <section>
      <h3>{es ? "Eventos registrados" : "Recorded events"}</h3>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      <button type="button" disabled={busy} onClick={() => void load()}>
        {es ? "Consultar eventos" : "Load events"}
      </button>
      {error && (
        <p role="alert">
          {es ? "No se pudieron cargar los eventos." : "Could not load events."}
        </p>
      )}
      {loaded && !items.length && (
        <p>{es ? "Sin eventos registrados." : "No recorded events."}</p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {item.operation} ·{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.occurredAt))}{" "}
            · {es ? "Autor" : "Actor"}: {item.actorId}
          </li>
        ))}
      </ul>
      {cursor && (
        <button type="button" disabled={busy} onClick={() => void load(cursor)}>
          {es ? "Cargar más" : "Load more"}
        </button>
      )}
    </section>
  );
}
