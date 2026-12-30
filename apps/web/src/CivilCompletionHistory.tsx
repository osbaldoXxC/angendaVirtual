import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
type RecordOfCompletion = {
  actorId: string;
  version: number;
  completedAt: string;
};
export function CivilCompletionHistory({
  locale,
  appointmentId,
  onUnauthorized,
}: {
  locale: Locale;
  appointmentId: string;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [item, setItem] = useState<RecordOfCompletion | null>(null);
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
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/appointments/civil/${encodeURIComponent(appointmentId)}/completion`,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      const value = data.completion;
      if (
        value !== null &&
        (!value ||
          typeof value.actorId !== "string" ||
          !Number.isInteger(value.version) ||
          typeof value.completedAt !== "string" ||
          !Number.isFinite(Date.parse(value.completedAt)))
      )
        throw Error();
      setItem(value);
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
      <h4>{es ? "Finalización" : "Completion"}</h4>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      <button type="button" disabled={busy} onClick={() => void load()}>
        {es ? "Consultar finalización" : "Load completion"}
      </button>
      {error && (
        <p role="alert">
          {es
            ? "No se pudo cargar la finalización."
            : "Could not load completion."}
        </p>
      )}
      {loaded && !item && (
        <p>{es ? "Sin finalización registrada." : "No completion recorded."}</p>
      )}
      {item && (
        <p>
          {es ? "Confirmada por" : "Confirmed by"}: {item.actorId} ·{" "}
          {new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeStyle: "short",
            hour12: true,
          }).format(new Date(item.completedAt))}{" "}
          · {es ? "Versión" : "Version"}: {item.version}
        </p>
      )}
    </section>
  );
}
