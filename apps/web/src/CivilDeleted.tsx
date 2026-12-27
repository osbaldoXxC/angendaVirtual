import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import { CivilDeletion } from "./CivilDeletion";
import { AppointmentRevisions } from "./AppointmentRevisions";
import type { Locale } from "./messages";
type Item = {
  id: string;
  title: string;
  startDate: string;
  deletedAt: string;
  restorableUntil: string;
  version: number;
};
export function CivilDeleted({
  locale,
  onUnauthorized,
  onChanged,
}: {
  locale: Locale;
  onUnauthorized(): void;
  onChanged(): void;
}) {
  const es = locale === "es-MX";
  const [items, setItems] = useState<Item[]>([]);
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
      const response = await getWithSession(
        next
          ? `/api/v1/appointments/civil/deleted/page/${encodeURIComponent(next)}`
          : "/api/v1/appointments/civil/deleted",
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
          (item: Item) =>
            typeof item.id === "string" &&
            typeof item.title === "string" &&
            typeof item.startDate === "string" &&
            typeof item.deletedAt === "string" &&
            typeof item.restorableUntil === "string" &&
            Number.isFinite(Date.parse(item.deletedAt)) &&
            Number.isFinite(Date.parse(item.restorableUntil)) &&
            Number.isInteger(item.version),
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
      <h3>{es ? "Citas civiles eliminadas" : "Deleted civil appointments"}</h3>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      <p>
        {es
          ? "La restauración puede no estar disponible por fecha, cruces o protección de recuperación."
          : "Restoration may be unavailable due to date, conflicts or recovery protection."}
      </p>
      <button type="button" disabled={busy} onClick={() => void load()}>
        {es ? "Consultar eliminadas" : "Load deleted"}
      </button>
      {error && (
        <p role="alert">
          {es ? "No se pudo cargar la lista." : "Could not load the list."}
        </p>
      )}
      {loaded && !items.length && (
        <p>{es ? "Sin citas en la lista." : "No appointments in the list."}</p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {item.title} · {item.startDate} · {es ? "Hasta" : "Until"}:{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.restorableUntil))}
            <AppointmentRevisions
              civil
              locale={locale}
              appointmentId={item.id}
              onUnauthorized={onUnauthorized}
            />
            <CivilDeletion
              locale={locale}
              id={item.id}
              version={item.version}
              operation="restore"
              onUnauthorized={onUnauthorized}
              onChanged={() => {
                void load();
                onChanged();
              }}
            />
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
