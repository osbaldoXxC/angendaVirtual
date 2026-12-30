import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
type Detail = {
  id: string;
  address: string | null;
  modality: string;
  customModalityName?: string | null;
  meetingLink?: string | null;
  phoneNumber?: string | null;
  priority: string;
  version: number;
};
export function SharedCivilDetail({
  locale,
  ownerId,
  appointmentId,
  onUnauthorized,
  onScopeLost,
}: {
  locale: Locale;
  ownerId: string;
  appointmentId: string;
  onUnauthorized(): void;
  onScopeLost(): void;
}) {
  const es = locale === "es-MX";
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const flight = useRef(false),
    generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    setDetail(null);
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/shared-agendas/${encodeURIComponent(ownerId)}/civil/item/${encodeURIComponent(appointmentId)}`,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 404) {
        onScopeLost();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        data.id !== appointmentId ||
        !(data.address === null || typeof data.address === "string") ||
        !(data.meetingLink === null || typeof data.meetingLink === "string") ||
        !(data.phoneNumber === null || typeof data.phoneNumber === "string") ||
        typeof data.modality !== "string" ||
        typeof data.priority !== "string" ||
        !Number.isInteger(data.version)
      )
        throw Error();
      setDetail(data);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <span>
      <button type="button" disabled={busy} onClick={() => void load()}>
        {es ? "Consultar detalles" : "Load details"}
      </button>
      {busy && <LoadingSkeleton shape="detail" locale={locale} />}
      {error && (
        <span role="alert">
          {es
            ? "No se pudieron cargar los detalles."
            : "Could not load details."}
        </span>
      )}
      {detail && (
        <span>
          {" "}
          · {es ? "Modalidad" : "Modality"}:{" "}
          {detail.customModalityName ?? detail.modality} ·{" "}
          {es ? "Prioridad" : "Priority"}: {detail.priority}
          {detail.address ? ` · ${detail.address}` : ""}
          {detail.meetingLink
            ? ` · ${es ? "Enlace de reunión" : "Meeting link"}: ${detail.meetingLink}`
            : ""}
          {detail.phoneNumber
            ? ` · ${es ? "Teléfono" : "Phone number"}: ${detail.phoneNumber}`
            : ""}{" "}
          · {es ? "Revisión" : "Revision"}: {detail.version}
          <button type="button" onClick={() => setDetail(null)}>
            {es ? "Cerrar" : "Close"}
          </button>
        </span>
      )}
    </span>
  );
}
