import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
type Item = {
  id: string;
  recipientId: string;
  dueAt: string;
  revision: number;
  cancelledAt: string;
  processedAt: string | null;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function ReminderHistory({
  locale,
  appointmentId,
  onUnauthorized,
}: {
  locale: Locale;
  appointmentId: string;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX",
    flight = useRef(false),
    generation = useRef(0);
  const [items, setItems] = useState<Item[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(false);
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
      const base = `/api/v1/reminders/appointment/${encodeURIComponent(appointmentId)}/history`,
        response = await getWithSession(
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
      const date = (v: unknown) =>
        typeof v === "string" && Number.isFinite(Date.parse(v));
      if (
        !Array.isArray(data.items) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        ) ||
        !data.items.every(
          (x: Item) =>
            uuid.test(x.id) &&
            uuid.test(x.recipientId) &&
            date(x.dueAt) &&
            date(x.cancelledAt) &&
            (x.processedAt === null || date(x.processedAt)) &&
            Number.isInteger(x.revision) &&
            x.revision > 0,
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
  const format = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      hour12: true,
    }).format(new Date(value));
  return (
    <section>
      <h4>
        {es
          ? "Historial de recordatorios cancelados"
          : "Cancelled reminder history"}
      </h4>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      <p>
        {es
          ? "Muestra registros cancelados; no indica por qué se cancelaron ni los reactiva."
          : "Shows cancelled records; it does not state why they were cancelled or reactivate them."}
      </p>
      <button type="button" disabled={busy} onClick={() => void load()}>
        {es ? "Consultar historial" : "Load history"}
      </button>
      {error && (
        <p role="alert">
          {es ? "No se pudo cargar el historial." : "Could not load history."}
        </p>
      )}
      {loaded && !items.length && (
        <p>{es ? "No hay registros cancelados." : "No cancelled records."}</p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {es ? "Destinatario" : "Recipient"}: {item.recipientId} ·{" "}
            {es ? "Previsto" : "Due"}: {format(item.dueAt)} ·{" "}
            {es ? "Cancelado" : "Cancelled"}: {format(item.cancelledAt)} ·{" "}
            {es ? "Versión" : "Version"}: {item.revision}
            {item.processedAt
              ? ` · ${es ? "Procesado" : "Processed"}: ${format(item.processedAt)}`
              : ""}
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
