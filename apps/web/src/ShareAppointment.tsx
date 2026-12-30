import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import {
  AppointmentPrivacyDialog,
  type ViewerChoice,
} from "./AppointmentPrivacyDialog";
import type { Locale } from "./messages";

type RequestBody = {
  requestKey: string;
  baseVersion: number;
  confirmed: true;
  viewers?: Exclude<ViewerChoice, "all">;
};
export function ShareAppointment({
  title,
  locale,
  appointmentId,
  version,
  onClose,
  onUnauthorized,
  onChanged,
}: {
  title?: string;
  locale: Locale;
  appointmentId: string;
  version: number;
  onClose(): void;
  onUnauthorized(): void;
  onChanged(): void;
}) {
  const es = locale === "es-MX";
  const [choice, onChoose] = useState<ViewerChoice>([]);
  const [pending, setPending] = useState<RequestBody | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<
    "conflict" | "denied" | "uncertain" | "unavailable" | "noKey" | null
  >(null);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function send(body: RequestBody) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = generation.current;
    try {
      const response = await post(
        `/api/v1/appointments/${appointmentId}/share`,
        body,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 200) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          !Number.isInteger(data.version) ||
          data.version !== body.baseVersion + 1
        ) {
          setStatus("uncertain");
          return;
        }
        onChanged();
        return;
      }
      if (response.status === 409 || response.status === 412) {
        setPending(null);
        setStatus("conflict");
        return;
      }
      if ([400, 403, 404].includes(response.status)) {
        setPending(null);
        setStatus("denied");
        return;
      }
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      if (turn === generation.current) setStatus("uncertain");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function confirm() {
    if (
      !choice.length ||
      flight.current ||
      pending ||
      status === "conflict" ||
      status === "denied"
    )
      return;
    if (!globalThis.crypto?.randomUUID) {
      setStatus("noKey");
      return;
    }
    const body: RequestBody = {
      ...(choice === "all" ? {} : { viewers: choice }),
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: version,
      confirmed: true,
    };
    setPending(body);
    void send(body);
  }
  const messages = {
    conflict: es
      ? "La cita cambió o ya no permite esta operación. Cierra y vuelve a consultarla."
      : "The appointment changed or no longer allows this action. Close and look it up again.",
    denied: es
      ? "La cita ya no está disponible para esta operación."
      : "The appointment is no longer available for this action.",
    uncertain: es
      ? "No se pudo confirmar el resultado. Reintenta la misma solicitud."
      : "The result could not be confirmed. Retry the same request.",
    unavailable: es
      ? "El servicio no está disponible. Reintenta la misma solicitud."
      : "The service is unavailable. Retry the same request.",
    noKey: es
      ? "No se puede generar una clave segura."
      : "A secure request key cannot be generated.",
  };
  return (
    <AppointmentPrivacyDialog
      choice={choice}
      onChoose={onChoose}
      locale={locale}
      title={title}
      onClose={onClose}
      onUnauthorized={onUnauthorized}
      locked={busy || !!pending}
      showAudience={!pending && status !== "conflict" && status !== "denied"}
    >
      <p>
        {es
          ? "No se restaurarán responsables ni recordatorios anteriores."
          : "Previous assignments and reminders will not be restored."}
      </p>
      {status && <p role="alert">{messages[status]}</p>}
      {busy && <p role="status">{es ? "Compartiendo…" : "Sharing…"}</p>}
      <div className="av-privacy-actions">
        <button type="button" disabled={busy || !!pending} onClick={onClose}>
          {es ? "Cerrar" : "Close"}
        </button>
        {!pending && status !== "conflict" && status !== "denied" && (
          <button
            className="primary"
            type="button"
            disabled={busy || !choice.length}
            onClick={confirm}
          >
            {es ? "Confirmar y compartir" : "Confirm and share"}
          </button>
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
      </div>
    </AppointmentPrivacyDialog>
  );
}
