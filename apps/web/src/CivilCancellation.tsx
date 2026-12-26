import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import { appointmentIconLabel } from "./AppointmentIcon";
import type { Locale } from "./messages";
export function CivilCancellation({
  locale,
  id,
  version,
  operation,
  onUnauthorized,
  onChanged,
  onPendingChange,
}: {
  locale: Locale;
  id: string;
  version: number;
  operation: "cancel";
  onUnauthorized(): void;
  onChanged(): void;
  onPendingChange?(pending: boolean): void;
}) {
  const es = locale === "es-MX";
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function send(body: Record<string, unknown>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await post(
        `/api/v1/appointments/civil/${encodeURIComponent(id)}/${operation}`,
        body,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (!Number.isInteger(data.version) || data.version !== version + 1)
          throw Error();
        setPending(null);
        onPendingChange?.(false);
        setConfirming(false);
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        onPendingChange?.(false);
        setConfirming(false);
        setMessage(
          es
            ? "La cita cambió o la solicitud no es válida. Actualiza la lista."
            : "The appointment changed or the request is invalid. Refresh the list.",
        );
        return;
      }
      setMessage(
        es
          ? "Resultado no confirmado o acción no disponible. Reintenta la misma solicitud."
          : "Result not confirmed or action unavailable. Retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma solicitud."
            : "Result not confirmed. Retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function confirm() {
    if (!globalThis.crypto?.randomUUID) {
      setMessage(
        es ? "No hay clave segura disponible." : "A secure key is unavailable.",
      );
      return;
    }
    const body = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: version,
      confirmed: true,
    };
    setPending(body);
    onPendingChange?.(true);
    void send(body);
  }
  return (
    <span>
      {message && <span role="status">{message}</span>}
      {!confirming && !pending && (
        <button
          className="av-civil-action"
          type="button"
          title={es ? "Cancelar cita" : "Cancel appointment"}
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          {appointmentIconLabel(
            "cancel",
            es ? "Cancelar cita" : "Cancel appointment",
          )}
        </button>
      )}
      {confirming && !pending && (
        <span>
          <span>
            {es
              ? "La cita quedará cancelada y dejará de contar como ocupación. Se conservará su historial; esta acción no la elimina."
              : "The appointment will be cancelled and will no longer count as busy. Its history remains; this does not delete it."}
          </span>
          <button type="button" disabled={busy} onClick={confirm}>
            {es ? "Confirmar" : "Confirm"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            {es ? "Volver" : "Back"}
          </button>
        </span>
      )}
      {pending && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void send(pending)}
        >
          {es ? "Reintentar la misma solicitud" : "Retry the same request"}
        </button>
      )}
    </span>
  );
}
