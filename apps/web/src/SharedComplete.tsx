import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";

/** Only the current assignee can complete; the server revalidates access and revision. */
export function SharedComplete({
  locale,
  assignmentId,
  revision,
  onUnauthorized,
  onScopeLost,
  onPendingChange,
  onCompleted,
}: {
  locale: Locale;
  assignmentId: string;
  revision: number;
  onUnauthorized(): void;
  onScopeLost(): void;
  onPendingChange(value: boolean): void;
  onCompleted(completedAt: string, appointmentCompleted: boolean): void;
}) {
  const es = locale === "es-MX",
    turn = useRef(0),
    flight = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(
    () => () => {
      turn.current++;
    },
    [],
  );
  async function send() {
    if (flight.current) return;
    flight.current = true;
    setPending(true);
    onPendingChange(true);
    setBusy(true);
    setMessage("");
    const current = turn.current;
    try {
      const response = await post(
        `/api/v1/assignments/${encodeURIComponent(assignmentId)}/complete`,
        { revision, confirmed: true },
      );
      if (current !== turn.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(false);
        onPendingChange(false);
        onScopeLost();
        return;
      }
      if (!response.ok) {
        setMessage(
          es
            ? "Finalización no confirmada o servicio no disponible. Reintenta."
            : "Completion unconfirmed or unavailable. Retry.",
        );
        return;
      }
      const data = await response.json();
      if (current !== turn.current) return;
      if (
        data.revision !== revision ||
        typeof data.completedAt !== "string" ||
        !Number.isFinite(Date.parse(data.completedAt)) ||
        typeof data.appointmentCompleted !== "boolean"
      )
        throw Error();
      setPending(false);
      onPendingChange(false);
      setConfirming(false);
      onCompleted(data.completedAt, data.appointmentCompleted);
    } catch {
      if (current === turn.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma finalización."
            : "Result unconfirmed. Retry the same completion.",
        );
    } finally {
      flight.current = false;
      if (current === turn.current) setBusy(false);
    }
  }
  return (
    <section>
      {!confirming && !pending && (
        <button type="button" onClick={() => setConfirming(true)}>
          {es ? "Finalizar mi asignación" : "Complete my assignment"}
        </button>
      )}
      {confirming && !pending && (
        <div>
          <p>
            {es
              ? "Confirmas que completaste tu asignación de esta revisión."
              : "Confirm that you completed your assignment for this revision."}
          </p>
          <button type="button" disabled={busy} onClick={() => void send()}>
            {es ? "Confirmar finalización" : "Confirm completion"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            {es ? "Volver" : "Back"}
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {pending && (
        <button type="button" disabled={busy} onClick={() => void send()}>
          {es
            ? "Reintentar la misma finalización"
            : "Retry the same completion"}
        </button>
      )}
    </section>
  );
}
