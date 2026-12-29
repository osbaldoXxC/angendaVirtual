import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import { AppointmentPrivacyDialog } from "./AppointmentPrivacyDialog";
import type { Locale } from "./messages";
type Preview = {
  viewerLinks?: Record<string, number> | null;
  version: number;
  impactToken: string;
  removedAssignments: { id: string; assigneeId: string; alias?: string }[];
};
type Pending = {
  requestKey: string;
  baseVersion: number;
  impactToken: string;
  confirmed: true;
};
const copy = {
  "es-MX": {
    loading: "Revisando asignaciones…",
    impact:
      "Se retirarán estas asignaciones y se cancelarán sus recordatorios pendientes.",
    none: "No se retirarán asignaciones de asistentes.",
    history: "Los vínculos y el historial se conservarán.",
    confirm: "Confirmar y hacer privada",
    close: "Cerrar",
    review: "Revisar impacto nuevamente",
    retry: "Reintentar la misma solicitud",
    conflict:
      "La cita o su impacto cambió. Revisa el impacto actualizado antes de confirmar.",
    error: "No se pudo cargar el impacto. Inténtalo de nuevo.",
    denied: "La cita ya no está disponible.",
    unavailable:
      "No se puede completar ahora. Puedes reintentar la misma solicitud.",
    uncertain:
      "No se pudo confirmar el resultado. Reintenta la misma solicitud antes de continuar.",
    noKey: "No se puede generar una clave segura para la solicitud.",
  },
  "en-US": {
    loading: "Checking assignments…",
    impact:
      "These assignments will be removed and their pending reminders cancelled:",
    none: "No assistant assignments will be removed.",
    history: "Links and history will be preserved.",
    confirm: "Confirm and make private",
    close: "Close",
    review: "Review impact again",
    retry: "Retry the same request",
    conflict:
      "The appointment or its impact changed. Review the updated impact before confirming.",
    error: "Could not load the impact. Try again.",
    denied: "The appointment is no longer available.",
    unavailable:
      "This cannot be completed now. You can retry the same request.",
    uncertain:
      "The result could not be confirmed. Retry the same request before continuing.",
    noKey: "A secure request key could not be generated.",
  },
};
export function PrivatizeAppointment({
  locale,
  title,
  appointmentId,
  onUnauthorized,
  onChanged,
  onClose,
}: {
  locale: Locale;
  title?: string;
  appointmentId: string;
  onUnauthorized(): void;
  onChanged(): void;
  onClose(): void;
}) {
  const t = copy[locale];
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [status, setStatus] = useState<
    | "loading"
    | "error"
    | "conflict"
    | "denied"
    | "unavailable"
    | "uncertain"
    | "noKey"
    | null
  >("loading");
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [appointmentId]);
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setPreview(null);
    setStatus("loading");
    const turn = ++generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/appointments/${appointmentId}/privatization-preview`,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 403 || response.status === 404) {
        setStatus("denied");
        return;
      }
      if (!response.ok) {
        setStatus(response.status === 409 ? "conflict" : "error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Number.isInteger(data.version) ||
        data.version < 1 ||
        typeof data.impactToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(data.impactToken) ||
        !Array.isArray(data.removedAssignments) ||
        !data.removedAssignments.every(
          (item: { id: unknown; assigneeId: unknown }) =>
            typeof item.id === "string" && typeof item.assigneeId === "string",
        )
      ) {
        setStatus("error");
        return;
      }
      setPreview(data);
      setStatus(null);
    } catch {
      if (turn === generation.current) setStatus("error");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function confirm() {
    if (!preview || flight.current || pending) return;
    if (!globalThis.crypto?.randomUUID) {
      setStatus("noKey");
      return;
    }
    const request: Pending = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: preview.version,
      impactToken: preview.impactToken,
      confirmed: true,
    };
    setPending(request);
    void transmit(request);
  }
  async function transmit(request: Pending) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = generation.current;
    try {
      const response = await post(
        `/api/v1/appointments/${appointmentId}/privatize`,
        request,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 200) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          !Number.isInteger(data.version) ||
          data.version !== request.baseVersion + 1
        ) {
          setStatus("uncertain");
          return;
        }
        onChanged();
        return;
      }
      if (response.status === 409 || response.status === 412) {
        setPending(null);
        setPreview(null);
        setStatus("conflict");
        return;
      }
      if (
        response.status === 400 ||
        response.status === 403 ||
        response.status === 404
      ) {
        setPending(null);
        setPreview(null);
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
  return (
    <AppointmentPrivacyDialog
      locale={locale}
      title={title}
      locked={busy || !!pending}
      showAudience={!!preview && !pending}
      viewerLinks={preview?.viewerLinks}
      onClose={onClose}
      onUnauthorized={onUnauthorized}
    >
      {status && (
        <p role={status === "loading" ? "status" : "alert"}>
          {status === "loading" && <LoadingSkeleton shape="detail" />}
          {t[status]}
        </p>
      )}
      {preview && !pending && (
        <div className="av-privacy-impact">
          <p>{preview.removedAssignments.length ? t.impact : t.none}</p>
          {preview.removedAssignments.length > 0 && (
            <ul>
              {preview.removedAssignments.map((item) => (
                <li key={item.id}>
                  <strong>
                    {item.alias ??
                      (locale === "es-MX" ? "Asistente" : "Assistant")}
                  </strong>
                </li>
              ))}
            </ul>
          )}
          <p>{t.history}</p>
        </div>
      )}
      {pending && busy && (
        <p role="status">{locale === "es-MX" ? "Guardando…" : "Saving…"}</p>
      )}
      <div className="av-privacy-actions">
        <button type="button" disabled={busy || !!pending} onClick={onClose}>
          {t.close}
        </button>
        {preview && !pending && (
          <button
            className="primary"
            type="button"
            disabled={busy}
            onClick={confirm}
          >
            {t.confirm}
          </button>
        )}
        {!pending && (status === "error" || status === "conflict") && (
          <button type="button" disabled={busy} onClick={() => void load()}>
            {t.review}
          </button>
        )}
        {pending && (status === "uncertain" || status === "unavailable") && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void transmit(pending)}
          >
            {t.retry}
          </button>
        )}
      </div>
    </AppointmentPrivacyDialog>
  );
}
