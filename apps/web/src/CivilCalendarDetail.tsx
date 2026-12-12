import { CivilEdit } from "./CivilEdit";
import { AppointmentRevisions } from "./AppointmentRevisions";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";

type Detail = { id: string; title: string; reason: string; place: string; address: string | null; modality: string; customModalityName: string | null; meetingLink: string | null; phoneNumber: string | null; priority: string; type: "DATE_ONLY" | "ALL_DAY"; startDate: string; endDate?: string; cancelledAt: string | null; completedAt: string | null; version: number };

/** Owner detail is always fetched again; the calendar list is not an authority. */
export function CivilCalendarDetail({ locale, appointmentId, onClose, onUnauthorized, onPendingChange, onChanged }: { locale: Locale; appointmentId: string; onClose(): void; onUnauthorized(): void; onPendingChange(value: boolean): void; onChanged(): void }) {
  const es = locale === "es-MX";
  const [pending, setPending] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null); const [error, setError] = useState(false); const [busy, setBusy] = useState(true); const turn = useRef(0); const unauthorized = useRef(onUnauthorized); unauthorized.current = onUnauthorized;
  async function load(current: number) {
    setDetail(null); setError(false); setBusy(true);
    try {
      const response = await getWithSession(`/api/v1/appointments/civil/${encodeURIComponent(appointmentId)}`);
      if (turn.current !== current) return;
      if (response.status === 401) { unauthorized.current(); return; }
      if (!response.ok) throw Error();
      const data = await response.json(); if (turn.current !== current) return;
      if (!data || data.id !== appointmentId || typeof data.title !== "string" || typeof data.reason !== "string" || typeof data.place !== "string" || typeof data.modality !== "string" || typeof data.priority !== "string" || !(data.address === null || typeof data.address === "string") || !(data.customModalityName === null || typeof data.customModalityName === "string") || !(data.meetingLink === null || typeof data.meetingLink === "string") || !(data.phoneNumber === null || typeof data.phoneNumber === "string") || !["DATE_ONLY", "ALL_DAY"].includes(data.type) || typeof data.startDate !== "string" || (data.type === "ALL_DAY" && typeof data.endDate !== "string") || !(data.cancelledAt === null || typeof data.cancelledAt === "string") || !(data.completedAt === null || typeof data.completedAt === "string") || !Number.isInteger(data.version)) throw Error();
      setDetail(data);
    } catch { if (turn.current === current) setError(true); }
    finally { if (turn.current === current) setBusy(false); }
  }
  useEffect(() => { const current = ++turn.current; void load(current); return () => { turn.current++; }; }, [appointmentId]);
  return <section aria-label={es ? "Detalle de cita sin hora" : "Appointment without a time"}><h3>{es ? "Detalle de cita sin hora" : "Appointment without a time"}</h3>{busy && <p role="status">{es ? "Cargando…" : "Loading…"}</p>}{error && <p role="alert">{es ? "La cita no está disponible." : "The appointment is unavailable."}</p>}{detail && <><p>{detail.title} · {detail.startDate}{detail.endDate ? ` – ${detail.endDate}` : ""}</p><p>{detail.reason} · {detail.place}{detail.address ? ` · ${detail.address}` : ""}</p><p>{es ? "Modalidad" : "Modality"}: {detail.customModalityName ?? detail.modality} · {es ? "Prioridad" : "Priority"}: {detail.priority}</p>{detail.meetingLink && <p>{es ? "Enlace de reunión" : "Meeting link"}: {detail.meetingLink}</p>}{detail.phoneNumber && <p>{es ? "Teléfono" : "Phone number"}: {detail.phoneNumber}</p>}{detail.cancelledAt && <p>{es ? "Cancelada" : "Cancelled"}</p>}{detail.completedAt && <p>{es ? "Realizada" : "Completed"}</p>}{!detail.cancelledAt && !detail.completedAt && <CivilEdit locale={locale} appointmentId={detail.id} onUnauthorized={onUnauthorized} onPendingChange={value => { setPending(value); onPendingChange(value); }} onChanged={() => { onChanged(); void load(++turn.current); }} />}<AppointmentRevisions civil locale={locale} appointmentId={detail.id} onUnauthorized={onUnauthorized} /></>}<button type="button" disabled={pending} onClick={onClose}>{es ? "Cerrar" : "Close"}</button></section>;
}
