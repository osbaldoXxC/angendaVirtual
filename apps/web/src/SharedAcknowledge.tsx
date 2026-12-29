import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";

/** Only the current assignee can acknowledge; the server revalidates access and revision. */
export function SharedAcknowledge({
  locale,
  assignmentId,
  revision,
  onUnauthorized,
  onScopeLost,
  onPendingChange,
  onAcknowledged,
}: {
  locale: Locale;
  assignmentId: string;
  revision: number;
  onUnauthorized(): void;
  onScopeLost(): void;
  onPendingChange(value: boolean): void;
  onAcknowledged(): void;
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
        `/api/v1/assignments/${encodeURIComponent(assignmentId)}/acknowledge`,
        { revision },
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
            ? "Acuse no confirmado o servicio no disponible. Reintenta."
            : "Acknowledgment unconfirmed or unavailable. Retry.",
        );
        return;
      }
      const data = await response.json();
      if (current !== turn.current) return;
      if (
        data.revision !== revision ||
        typeof data.acknowledgedAt !== "string" ||
        !Number.isFinite(Date.parse(data.acknowledgedAt))
      )
        throw Error();
      setPending(false);
      onPendingChange(false);
      setConfirming(false);
      onAcknowledged();
    } catch {
      if (current === turn.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta el mismo acuse."
            : "Result unconfirmed. Retry the same acknowledgment.",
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
          {es ? "Confirmar recibido" : "Confirm receipt"}
        </button>
      )}
      {confirming && !pending && (
        <div>
          <p>
            {es
              ? "Confirmas que recibiste esta asignación. La cita seguirá pendiente."
              : "Confirm you reviewed this appointment revision."}
          </p>
          <button type="button" disabled={busy} onClick={() => void send()}>
            {es ? "Confirmar recepción" : "Confirm reception"}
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
          {es ? "Reintentar el mismo acuse" : "Retry the same acknowledgment"}
        </button>
      )}
    </section>
  );
}
