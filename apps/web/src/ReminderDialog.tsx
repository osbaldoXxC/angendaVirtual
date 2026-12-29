import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppointmentDetailDialog } from "./AppointmentDetailDialog";
import {
  ReminderSlots,
  slotsFrom,
  slotOffsets,
  validOffsets,
} from "./ReminderSlots";
import type { Locale } from "./messages";
import { getWithSession, post } from "./http";

type Snapshot = {
  revision: number;
  defaultsMs: number[];
  offsetsMs: number[] | null;
};
export function ReminderDialog({
  title,
  startsAt,
  appointmentId,
  revision,
  locale,
  onClose,
  onUnauthorized,
  locked,
  children,
}: {
  title?: string;
  startsAt: string;
  appointmentId: string;
  revision: number;
  locale: Locale;
  onClose(): void;
  onUnauthorized(): void;
  locked: boolean;
  children: ReactNode;
}) {
  const es = locale === "es-MX";
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [slots, setSlots] = useState(() => slotsFrom([]));
  const [saveDefault, setSaveDefault] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [state, setState] = useState<
    | "loading"
    | "ready"
    | "saving"
    | "saved"
    | "error"
    | "conflict"
    | "invalid"
    | "late"
    | "uncertain"
  >("loading");
  const generation = useRef(0);
  const saving = state === "saving";
  const disabled = locked || saving;
  const messages = {
    loading: es ? "Cargando…" : "Loading…",
    saving: es ? "Guardando…" : "Saving…",
    saved: es ? "Recordatorios guardados." : "Reminders saved.",
    ready: "",
    error: es
      ? "No se pudieron consultar los recordatorios."
      : "Could not load reminders.",
    conflict: es
      ? "La cita o los avisos cambiaron. Vuelve a consultarlos."
      : "The appointment or reminders changed. Reload them.",
    invalid: es
      ? "Elige tiempos distintos de 1 minuto a 365 días."
      : "Choose different times from 1 minute to 365 days.",
    late: es
      ? "Elige avisos que aún no hayan vencido."
      : "Choose reminders that are still in the future.",
    uncertain: es
      ? "No se pudo verificar el guardado. Vuelve a consultar."
      : "Could not verify the save. Reload to check.",
  };
  async function request(body?: object) {
    const turn = ++generation.current;
    setState(body ? "saving" : "loading");
    if (!body) setSnapshot(null);
    try {
      const response = body
        ? await post("/api/v1/reminders/settings", body)
        : await getWithSession(
            `/api/v1/reminders/appointment/${appointmentId}/settings`,
          );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if ([409, 412].includes(response.status)) {
        setSnapshot(null);
        setState("conflict");
        return;
      }
      if (response.status === 400 && body) {
        setState("late");
        return;
      }
      if (!response.ok) throw Error();
      const data: Snapshot = await response.json();
      if (turn !== generation.current) return;
      if (data.revision !== revision) {
        setSnapshot(null);
        setState("conflict");
        return;
      }
      if (
        !validOffsets(data.defaultsMs) ||
        (data.offsetsMs !== null && !validOffsets(data.offsetsMs))
      )
        throw Error();
      // Returning from advanced actions revalidates the server state. Keep
      // the user's draft only if its original settings are still current.
      const keepDraft =
        !body &&
        snapshot?.revision === data.revision &&
        JSON.stringify(snapshot.offsetsMs) === JSON.stringify(data.offsetsMs) &&
        JSON.stringify(snapshot.defaultsMs) === JSON.stringify(data.defaultsMs);
      setSnapshot(data);
      if (!keepDraft) {
        setSlots(slotsFrom(data.offsetsMs ?? data.defaultsMs));
        setSaveDefault(data.offsetsMs === null && data.defaultsMs.length === 0);
      }
      setState(body ? "saved" : "ready");
    } catch {
      if (turn === generation.current) {
        setSnapshot(null);
        setState(body ? "uncertain" : "error");
      }
    }
  }
  useEffect(() => {
    if (!advanced) void request();
    return () => {
      generation.current++;
    };
  }, [advanced, appointmentId, revision]);
  function save() {
    if (disabled || !snapshot) return;
    const offsetsMs = slotOffsets(slots);
    if (!validOffsets(offsetsMs)) {
      setState("invalid");
      return;
    }
    if (offsetsMs.some((n) => Date.parse(startsAt) - n <= Date.now())) {
      setState("late");
      return;
    }
    void request({
      appointmentId,
      revision,
      offsetsMs,
      saveAsDefault: saveDefault,
      confirmed: true,
      observedOffsetsMs: snapshot.offsetsMs,
      observedDefaultsMs: snapshot.defaultsMs,
    });
  }
  return (
    <AppointmentDetailDialog
      compact
      locale={locale}
      title={es ? "Recordatorios" : "Reminders"}
      onClose={onClose}
      closeDisabled={disabled}
    >
      <div className="av-privacy-content av-reminder-dialog">
        <strong>{title}</strong>
        {!advanced && (
          <>
            {messages[state] && (
              <p
                role={
                  ["saved", "loading", "saving"].includes(state)
                    ? "status"
                    : "alert"
                }
              >
                {state === "loading" && <LoadingSkeleton shape="detail" />}
                {messages[state]}
              </p>
            )}
            {!snapshot && state !== "loading" && (
              <button type="button" onClick={() => void request()}>
                {es ? "Volver a consultar" : "Reload"}
              </button>
            )}
            {snapshot && (
              <>
                <ReminderSlots
                  locale={locale}
                  slots={slots}
                  disabled={disabled}
                  onChange={(next) => {
                    setSlots(next);
                    setState("ready");
                  }}
                />
                <label className="av-choice-row">
                  <input
                    type="checkbox"
                    checked={saveDefault}
                    disabled={disabled}
                    onChange={(e) => {
                      setSaveDefault(e.target.checked);
                      setState("ready");
                    }}
                  />
                  {es
                    ? "Usar por defecto en otras citas"
                    : "Use as defaults for other appointments"}
                </label>
                <small>
                  {es
                    ? "Los avisos se guardan. El envío aún no está activo."
                    : "Reminders are saved. Delivery is not active yet."}
                </small>
              </>
            )}
          </>
        )}
        <button
          type="button"
          className="av-reminder-more"
          aria-expanded={advanced}
          disabled={disabled}
          onClick={() => setAdvanced(!advanced)}
        >
          {advanced
            ? es
              ? "Volver a mis avisos"
              : "Back to my reminders"
            : es
              ? "Destinatarios y más opciones"
              : "Recipients and more options"}
        </button>
        {advanced && children}
        <div className="av-privacy-actions">
          <button type="button" disabled={disabled} onClick={onClose}>
            {es ? "Cerrar" : "Close"}
          </button>
          {!advanced && snapshot && (
            <button
              className="primary"
              type="button"
              disabled={disabled}
              onClick={save}
            >
              {es ? "Guardar recordatorios" : "Save reminders"}
            </button>
          )}
        </div>
      </div>
    </AppointmentDetailDialog>
  );
}
