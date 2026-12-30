import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import { AppointmentVisibilityButton } from "./AppointmentVisibilityButton";
import {
  AppointmentPrivacyDialog,
  type ViewerChoice,
} from "./AppointmentPrivacyDialog";
import type { Locale } from "./messages";
export function CivilVisibility({
  locale,
  id,
  version,
  operation,
  onUnauthorized,
  onChanged,
  onPendingChange,
  prominent = false,
  title,
  viewerLinks,
}: {
  locale: Locale;
  id: string;
  version: number;
  operation: "share" | "privatize";
  onUnauthorized(): void;
  onChanged(): void;
  onPendingChange?(pending: boolean): void;
  prominent?: boolean;
  title?: string;
  viewerLinks?: Record<string, number>;
}) {
  const es = locale === "es-MX";
  const [choice, onChoose] = useState<ViewerChoice>([]);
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
    if (operation === "share" && !choice.length) return;
    if (!globalThis.crypto?.randomUUID) {
      setMessage(
        es ? "No hay clave segura disponible." : "A secure key is unavailable.",
      );
      return;
    }
    const body = {
      ...(operation === "share" && choice !== "all" ? { viewers: choice } : {}),
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: version,
      confirmed: true,
    };
    setPending(body);
    onPendingChange?.(true);
    void send(body);
  }
  const privacy = operation === "privatize";
  const retry = pending && (
    <button type="button" disabled={busy} onClick={() => void send(pending)}>
      {es ? "Reintentar la misma solicitud" : "Retry the same request"}
    </button>
  );
  function back() {
    setMessage("");
    setConfirming(false);
  }
  function review() {
    onChoose([]);
    setMessage("");
    setConfirming(true);
  }
  return (
    <span className={prominent ? "av-civil-visibility" : undefined}>
      {message && !confirming && <span role="status">{message}</span>}
      {prominent ? (
        <AppointmentVisibilityButton
          locale={locale}
          shared={privacy}
          dialog
          disabled={busy}
          onClick={review}
        />
      ) : (
        <button
          type="button"
          disabled={busy}
          aria-haspopup="dialog"
          onClick={review}
        >
          {operation === "share"
            ? es
              ? "Compartir"
              : "Share"
            : es
              ? "Hacer privada"
              : "Make private"}
        </button>
      )}
      {confirming && (
        <AppointmentPrivacyDialog
          choice={choice}
          viewerLinks={privacy ? viewerLinks : undefined}
          onChoose={privacy ? undefined : onChoose}
          locale={locale}
          title={title}
          locked={busy || !!pending}
          showAudience={!pending}
          onClose={back}
          onUnauthorized={onUnauthorized}
        >
          {message && <span role="status">{message}</span>}
          {busy && <span role="status">{es ? "Guardando…" : "Saving…"}</span>}
          <div className="av-privacy-actions">
            {pending ? (
              retry
            ) : (
              <>
                <button type="button" onClick={back}>
                  {es ? "Volver" : "Back"}
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={!privacy && !choice.length}
                  onClick={confirm}
                >
                  {es ? "Confirmar" : "Confirm"}
                </button>
              </>
            )}
          </div>
        </AppointmentPrivacyDialog>
      )}
    </span>
  );
}
