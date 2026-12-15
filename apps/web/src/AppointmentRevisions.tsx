import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
import { AppointmentEvents } from "./AppointmentEvents";
import { HistoricalCorrectionHistory } from "./HistoricalCorrectionHistory";
import { CivilCompletionHistory } from "./CivilCompletionHistory";
type Revision = {
  categoryNames: string[] | null;
  actorId: string;
  version: number;
  operation: string;
  occurredAt: string;
  snapshot: {
    title?: unknown;
    reason?: unknown;
    place?: unknown;
    custom_modality_name?: unknown;
  };
};
export function AppointmentRevisions({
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
  const [items, setItems] = useState<Revision[]>([]);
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
      const base = `/api/v1/appointments/${civil ? "civil/" : ""}${encodeURIComponent(appointmentId)}/revisions`;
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
          (item: Revision) =>
            Number.isInteger(item.version) &&
            typeof item.operation === "string" &&
            typeof item.occurredAt === "string" &&
            Number.isFinite(Date.parse(item.occurredAt)) &&
            item.snapshot &&
            typeof item.snapshot === "object" &&
            typeof item.actorId === "string" &&
            (item.categoryNames === null
              ? !civil
              : Array.isArray(item.categoryNames) &&
                item.categoryNames.every((name) => typeof name === "string")),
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
      {!civil && (
        <>
          <HistoricalCorrectionHistory
            locale={locale}
            appointmentId={appointmentId}
            onUnauthorized={onUnauthorized}
          />
          <AppointmentEvents
            locale={locale}
            appointmentId={appointmentId}
            onUnauthorized={onUnauthorized}
          />
        </>
      )}
      {civil && (
        <HistoricalCorrectionHistory
          civil
          locale={locale}
          appointmentId={appointmentId}
          onUnauthorized={onUnauthorized}
        />
      )}
      {civil && (
        <CivilCompletionHistory
          locale={locale}
          appointmentId={appointmentId}
          onUnauthorized={onUnauthorized}
        />
      )}
      <h3>{es ? "Revisiones de la cita" : "Appointment revisions"}</h3>
      <p>
        {es
          ? "Muestra versiones guardadas; no incluye todos los eventos de auditoría."
          : "Shows saved versions; not every audit event is included."}
      </p>
      <button type="button" disabled={busy} onClick={() => void load()}>
        {es ? "Consultar revisiones" : "Load revisions"}
      </button>
      {error && (
        <p role="alert">
          {es
            ? "No se pudieron cargar las revisiones."
            : "Could not load revisions."}
        </p>
      )}
      {loaded && !items.length && (
        <p>{es ? "Sin revisiones." : "No revisions."}</p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.version}>
            {es ? "Versión" : "Version"} {item.version} · {item.operation} ·{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.occurredAt))}
            <div>
              {typeof item.snapshot.title === "string"
                ? item.snapshot.title
                : ""}
            </div>
            <div>
              {typeof item.snapshot.reason === "string"
                ? item.snapshot.reason
                : ""}
            </div>
            <div>
              {typeof item.snapshot.place === "string"
                ? item.snapshot.place
                : ""}
            </div>
            {typeof item.snapshot.custom_modality_name === "string" && (
              <div>
                {es ? "Modalidad" : "Modality"}:{" "}
                {item.snapshot.custom_modality_name}
              </div>
            )}
            <div>
              {es ? "Categorías" : "Categories"}:{" "}
              {item.categoryNames === null
                ? es
                  ? "Historial no disponible"
                  : "History unavailable"
                : item.categoryNames.join(", ") || "—"}{" "}
              · {es ? "Autor" : "Actor"}: {item.actorId}
            </div>
          </li>
        ))}
      </ul>
      {cursor !== null && (
        <button type="button" disabled={busy} onClick={() => void load(cursor)}>
          {es ? "Cargar más" : "Load more"}
        </button>
      )}
    </section>
  );
}
