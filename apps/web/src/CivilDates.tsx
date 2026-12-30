import { useEffect, useRef, useState } from "react";
import { appointmentIconLabel } from "./AppointmentIcon";
import { post } from "./http";
import type { Locale } from "./messages";
type Appointment = {
  id: string;
  version: number;
  type: "DATE_ONLY" | "ALL_DAY";
  startDate: string;
  endDate?: string;
  busy?: boolean;
};
export function CivilDates({
  locale,
  appointment,
  onUnauthorized,
  onChanged,
  onPendingChange,
}: {
  locale: Locale;
  appointment: Appointment;
  onUnauthorized(): void;
  onChanged(): void;
  onPendingChange?(pending: boolean): void;
}) {
  const es = locale === "es-MX";
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<Appointment["type"]>(appointment.type);
  const [start, setStart] = useState(appointment.startDate);
  const [end, setEnd] = useState(appointment.endDate ?? "");
  const [occupied, setOccupied] = useState(appointment.busy ?? true);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false),
    generation = useRef(0);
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
        `/api/v1/appointments/civil/${encodeURIComponent(appointment.id)}/dates`,
        body,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const result = await response.json();
        if (turn !== generation.current) return;
        if (result.version !== Number(body.baseVersion) + 1) throw Error();
        setPending(null);
        onPendingChange?.(false);
        setOpen(false);
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        onPendingChange?.(false);
        setOpen(false);
        setMessage(
          es
            ? "La cita cambió o los datos no son válidos; vuelve a consultar."
            : "The appointment changed or the details are invalid; reload it.",
        );
        return;
      }
      setMessage(
        es
          ? "Cambio no confirmado o no disponible por fechas, cruces o protección. Reintenta la misma solicitud."
          : "Change unconfirmed or unavailable due to dates, conflicts or protection. Retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado no confirmado; reintenta."
            : "Result unconfirmed; retry.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function submit() {
    if (
      flight.current ||
      pending ||
      !globalThis.crypto?.randomUUID ||
      !start ||
      (type === "ALL_DAY" && (!end || end <= start))
    ) {
      setMessage(es ? "Revisa las fechas." : "Check the dates.");
      return;
    }
    const body = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: appointment.version,
      confirmed: true,
      type,
      startDate: start,
      ...(type === "ALL_DAY" ? { endDate: end, busy: occupied } : {}),
    };
    setPending(body);
    onPendingChange?.(true);
    void send(body);
  }
  return (
    <section>
      <button
        className="av-civil-action"
        type="button"
        title={es ? "Cambiar fechas" : "Change dates"}
        disabled={busy || !!pending}
        onClick={() => {
          setType(appointment.type);
          setStart(appointment.startDate);
          setEnd(appointment.endDate ?? "");
          setOccupied(appointment.busy ?? true);
          setOpen(!open);
        }}
      >
        {appointmentIconLabel("dates", es ? "Cambiar fechas" : "Change dates")}
      </button>
      {message && <p role="status">{message}</p>}
      {open && !pending && (
        <fieldset disabled={busy}>
          <p>
            {es
              ? "Solo fechas futuras. Posibles cruces pueden impedir el cambio; el final es exclusivo."
              : "Future dates only. Possible conflicts may prevent the change; the end is exclusive."}
          </p>
          <label>
            {es ? "Tipo de cita" : "Appointment type"}
            <select
              value={type}
              onChange={(e) => setType(e.target.value as Appointment["type"])}
            >
              <option value="DATE_ONLY">
                {es ? "Solo fecha" : "Date only"}
              </option>
              <option value="ALL_DAY">{es ? "Todo el día" : "All day"}</option>
            </select>
          </label>
          <p>
            {es
              ? "El tipo se cambia solo por tu selección; para todo el día se requiere fecha final exclusiva."
              : "The type changes only by your selection; all-day requires an exclusive end date."}
          </p>
          <label>
            {es ? "Inicio" : "Start"}
            <input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          {type === "ALL_DAY" && (
            <>
              <label>
                {es ? "Final exclusivo" : "Exclusive end"}
                <input
                  type="date"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={occupied}
                  onChange={(e) => setOccupied(e.target.checked)}
                />
                {es ? "Ocupado" : "Busy"}
              </label>
            </>
          )}
          <button type="button" onClick={submit}>
            {es ? "Confirmar cambio" : "Confirm change"}
          </button>
        </fieldset>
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
    </section>
  );
}
