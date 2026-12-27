import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";
type Appointment = {
  id: string;
  version: number;
  title: string;
  reason: string;
  place: string;
};
export function HistoricalCorrection({
  locale,
  appointment,
  civil = false,
  onUnauthorized,
  onChanged,
}: {
  locale: Locale;
  appointment: Appointment;
  civil?: boolean;
  onUnauthorized(): void;
  onChanged(): void;
}) {
  const es = locale === "es-MX";
  const [revision, setRevision] = useState<number | null>(null);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [title, setTitle] = useState(appointment.title);
  const [reason, setReason] = useState(appointment.reason);
  const [place, setPlace] = useState(appointment.place);
  const [justification, setJustification] = useState("");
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
  const path = `/api/v1/appointments/${civil ? "civil/" : ""}${encodeURIComponent(appointment.id)}/historical-corrections`;
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await getWithSession(path);
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Number.isInteger(data.historicalRevision) ||
        data.historicalRevision < 0 ||
        !Number.isInteger(data.version) ||
        typeof data.title !== "string" ||
        typeof data.reason !== "string" ||
        typeof data.place !== "string"
      )
        throw Error();
      setRevision(data.historicalRevision);
      setBaseVersion(data.version);
      setTitle(data.title);
      setReason(data.reason);
      setPlace(data.place);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo preparar la corrección."
            : "Could not prepare the correction.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function send(body: Record<string, unknown>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await post(path, body);
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        setPending(null);
        setRevision(null);
        setMessage(es ? "Corrección guardada." : "Correction saved.");
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        setRevision(null);
        setMessage(
          es
            ? "La cita cambió o la corrección no es válida. Vuelve a cargarla."
            : "The appointment changed or the correction is invalid. Reload it.",
        );
        return;
      }
      setMessage(
        es
          ? "Resultado no confirmado. Reintenta la misma solicitud."
          : "Result not confirmed. Retry the same request.",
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
  function submit() {
    if (
      revision === null ||
      baseVersion === null ||
      pending ||
      !globalThis.crypto?.randomUUID ||
      !title.trim() ||
      !reason.trim() ||
      !place.trim() ||
      !justification.trim()
    ) {
      setMessage(
        es
          ? "Completa los campos y el motivo de la corrección."
          : "Complete the fields and correction reason.",
      );
      return;
    }
    const body = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion,
      baseHistoricalRevision: revision,
      title,
      reason,
      place,
      justification,
      confirmed: true,
    };
    setPending(body);
    void send(body);
  }
  return (
    <section>
      <h3>
        {es
          ? "Corregir cita pasada o realizada"
          : "Correct past or completed appointment"}
      </h3>
      {busy && !pending && <LoadingSkeleton shape="detail" locale={locale} />}
      <p>
        {es
          ? "La corrección conserva el estado y los acuses; no reactiva recordatorios. El servidor comprueba la fecha."
          : "The correction preserves the status and acknowledgments; it does not reactivate reminders. The server checks the date."}
      </p>
      {message && <p role="status">{message}</p>}
      {revision === null && (
        <button type="button" disabled={busy} onClick={() => void load()}>
          {es ? "Preparar corrección" : "Prepare correction"}
        </button>
      )}
      {revision !== null && (
        <fieldset disabled={busy || !!pending}>
          <label>
            {es ? "Título" : "Title"}
            <input
              value={title}
              maxLength={4096}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            {es ? "Motivo" : "Reason"}
            <input
              value={reason}
              maxLength={4096}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <label>
            {es ? "Lugar" : "Place"}
            <input
              value={place}
              maxLength={4096}
              onChange={(e) => setPlace(e.target.value)}
            />
          </label>
          <label>
            {es ? "Justificación de la corrección" : "Correction justification"}
            <textarea
              value={justification}
              maxLength={4096}
              onChange={(e) => setJustification(e.target.value)}
            />
          </label>
          <button type="button" onClick={submit}>
            {es ? "Confirmar corrección" : "Confirm correction"}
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
