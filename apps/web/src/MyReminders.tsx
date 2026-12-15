import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";

type Item = {
  id: string;
  appointmentId: string;
  dueAt: string;
  revision: number;
};
export function MyReminders({
  locale,
  onUnauthorized,
}: {
  locale: Locale;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [cancelMessage, setCancelMessage] = useState("");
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
          ? `/api/v1/reminders/mine/page/${encodeURIComponent(next)}`
          : "/api/v1/reminders/mine",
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
            typeof item.appointmentId === "string" &&
            typeof item.dueAt === "string" &&
            Number.isFinite(Date.parse(item.dueAt)) &&
            Number.isInteger(item.revision),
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
  async function cancel() {
    if (!pending || flight.current) return;
    flight.current = true;
    setBusy(true);
    setSent(true);
    setCancelMessage("");
    const turn = generation.current;
    try {
      const response = await post("/api/v1/reminders/cancel", {
        reminderId: pending,
      });
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 204) {
        setItems((old) => old.filter((item) => item.id !== pending));
        setPending(null);
        setSent(false);
        setCancelMessage(
          es ? "Recordatorio cancelado." : "Reminder cancelled.",
        );
        return;
      }
      if ([400, 403, 404].includes(response.status)) {
        setPending(null);
        setSent(false);
        setCancelMessage(
          es
            ? "El recordatorio ya no está disponible."
            : "The reminder is no longer available.",
        );
        return;
      }
      setCancelMessage(
        es
          ? "Cancelación no confirmada o no disponible. Puedes reintentar la misma solicitud."
          : "Cancellation unconfirmed or unavailable. You can retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setCancelMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma solicitud."
            : "Result unconfirmed. Retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <section>
      <h3>{es ? "Mis recordatorios propios" : "My own reminders"}</h3>
      <p>
        {es
          ? "Recordatorios pendientes para tus propias citas. El envío todavía no está habilitado."
          : "Pending reminders for your own appointments. Delivery is not enabled yet."}
      </p>
      <button
        type="button"
        disabled={busy || !!pending}
        onClick={() => void load()}
      >
        {es ? "Actualizar" : "Refresh"}
      </button>
      {error && (
        <p role="alert">
          {es
            ? "No se pudieron cargar los recordatorios."
            : "Could not load reminders."}
        </p>
      )}
      {loaded && !items.length && (
        <p>
          {es ? "No hay recordatorios pendientes." : "No pending reminders."}
        </p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.dueAt))}{" "}
            · {es ? "Cita" : "Appointment"}: {item.appointmentId}{" "}
            <button
              type="button"
              disabled={busy || !!pending}
              onClick={() => {
                setPending(item.id);
                setSent(false);
                setCancelMessage("");
              }}
            >
              {es ? "Cancelar recordatorio" : "Cancel reminder"}
            </button>
          </li>
        ))}
      </ul>
      {cancelMessage && <p role="status">{cancelMessage}</p>}
      {pending && (
        <div>
          <p>{es ? "¿Cancelar este recordatorio?" : "Cancel this reminder?"}</p>
          <button type="button" disabled={busy} onClick={() => void cancel()}>
            {sent
              ? es
                ? "Reintentar"
                : "Retry"
              : es
                ? "Confirmar cancelación"
                : "Confirm cancellation"}
          </button>
          {!sent && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPending(null)}
            >
              {es ? "Volver" : "Back"}
            </button>
          )}
        </div>
      )}
      {cursor && (
        <button
          type="button"
          disabled={busy || !!pending}
          onClick={() => void load(cursor)}
        >
          {es ? "Cargar más" : "Load more"}
        </button>
      )}
    </section>
  );
}
