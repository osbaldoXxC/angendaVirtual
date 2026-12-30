import { useNativeTheme } from "./native-theme";
import { ActionButton } from "./ui-primitives";
import { CivilDates } from "./CivilDates";
import { CivilCancellation } from "./CivilCancellation";
import { CivilCompletion } from "./CivilCompletion";
import { CivilVisibility } from "./CivilVisibility";
import { CivilDeletion } from "./CivilDeletion";
import { CivilEdit } from "./CivilEdit";
import { AppointmentRevisions } from "./AppointmentRevisions";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Detail = {
  id: string;
  title: string;
  reason: string;
  place: string;
  address: string | null;
  modality: string;
  customModalityName: string | null;
  meetingLink: string | null;
  phoneNumber: string | null;
  priority: string;
  type: "DATE_ONLY" | "ALL_DAY";
  startDate: string;
  endDate?: string;
  busy?: boolean;
  visibility: "PRIVATE" | "SHARED";
  cancelledAt: string | null;
  completedAt: string | null;
  version: number;
  recurrence: {
    seriesId: string;
    ordinal: number;
    nominalDate: string;
    sourceRevision: number;
  } | null;
};

/** Owner detail is always fetched again; the calendar list is not an authority. */
export function CivilCalendarDetail({
  locale,
  appointmentId,
  session,
  onClose,
  onUnauthorized,
  onPendingChange,
  onChanged,
}: {
  locale: Locale;
  appointmentId: string;
  session: ReturnType<typeof createMobileSession>;
  onClose(): void;
  onUnauthorized(): void;
  onPendingChange(value: boolean): void;
  onChanged(): void;
}) {
  const { scheme, themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [pending, setPending] = useState<
    "edit" | "dates" | "cancel" | "complete" | "visibility" | "delete" | null
  >(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(true);
  const turn = useRef(0);
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  async function load(current: number) {
    setDetail(null);
    setError(false);
    setBusy(true);
    try {
      const response = await session.read(
        `/api/v1/appointments/civil/${encodeURIComponent(appointmentId)}`,
      );
      if (turn.current !== current) return;
      if (!response || response.status === 401) {
        unauthorized.current();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn.current !== current) return;
      if (
        !data ||
        data.id !== appointmentId ||
        typeof data.title !== "string" ||
        typeof data.reason !== "string" ||
        typeof data.place !== "string" ||
        typeof data.modality !== "string" ||
        typeof data.priority !== "string" ||
        !(data.address === null || typeof data.address === "string") ||
        !(
          data.customModalityName === null ||
          typeof data.customModalityName === "string"
        ) ||
        !(data.meetingLink === null || typeof data.meetingLink === "string") ||
        !(data.phoneNumber === null || typeof data.phoneNumber === "string") ||
        !["DATE_ONLY", "ALL_DAY"].includes(data.type) ||
        typeof data.startDate !== "string" ||
        (data.type === "ALL_DAY" &&
          (typeof data.endDate !== "string" ||
            typeof data.busy !== "boolean")) ||
        !["PRIVATE", "SHARED"].includes(data.visibility) ||
        !(data.cancelledAt === null || typeof data.cancelledAt === "string") ||
        !(data.completedAt === null || typeof data.completedAt === "string") ||
        !Number.isInteger(data.version) ||
        !(
          data.recurrence === null ||
          (data.recurrence &&
            typeof data.recurrence.seriesId === "string" &&
            Number.isInteger(data.recurrence.ordinal) &&
            data.recurrence.ordinal >= 0 &&
            typeof data.recurrence.nominalDate === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(data.recurrence.nominalDate) &&
            Number.isInteger(data.recurrence.sourceRevision) &&
            data.recurrence.sourceRevision > 0)
        )
      )
        throw Error();
      setDetail(data);
    } catch {
      if (turn.current === current) setError(true);
    } finally {
      if (turn.current === current) setBusy(false);
    }
  }
  useEffect(() => {
    const current = ++turn.current;
    void load(current);
    return () => {
      turn.current++;
    };
  }, [appointmentId, session]);
  return (
    <View style={{ gap: 6 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Detalle de cita sin hora" : "Appointment without a time"}
      </Text>
      {busy && <Text style={themed.text}>{es ? "Cargando…" : "Loading…"}</Text>}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "La cita no está disponible."
            : "The appointment is unavailable."}
        </Text>
      )}
      {detail && (
        <>
          <Text style={themed.text}>
            {detail.title} · {detail.startDate}
            {detail.endDate ? ` – ${detail.endDate}` : ""}
          </Text>
          {detail.recurrence && (
            <Text style={themed.text}>
              {es ? "Ocurrencia de una serie" : "Series occurrence"} ·{" "}
              {es ? "Número" : "Number"}: {detail.recurrence.ordinal + 1} ·{" "}
              {es ? "Fecha original" : "Original date"}:{" "}
              {detail.recurrence.nominalDate}
            </Text>
          )}
          <Text style={themed.text}>
            {detail.reason} · {detail.place}
            {detail.address ? ` · ${detail.address}` : ""}
          </Text>
          <Text style={themed.text}>
            {es ? "Modalidad" : "Modality"}:{" "}
            {detail.customModalityName ?? detail.modality} ·{" "}
            {es ? "Prioridad" : "Priority"}: {detail.priority}
          </Text>
          {detail.meetingLink && (
            <Text style={themed.text}>
              {es ? "Enlace de reunión" : "Meeting link"}: {detail.meetingLink}
            </Text>
          )}
          {detail.phoneNumber && (
            <Text style={themed.text}>
              {es ? "Teléfono" : "Phone number"}: {detail.phoneNumber}
            </Text>
          )}
          {detail.cancelledAt && (
            <Text style={themed.text}>{es ? "Cancelada" : "Cancelled"}</Text>
          )}
          {detail.completedAt && (
            <Text style={themed.text}>{es ? "Realizada" : "Completed"}</Text>
          )}
          {!detail.cancelledAt && !detail.completedAt && (
            <>
              {(!pending || pending === "edit") && (
                <CivilEdit
                  key="edit"
                  locale={locale}
                  session={session}
                  onUnauthorized={onUnauthorized}
                  appointmentId={detail.id}
                  onPendingChange={(value) => {
                    setPending(value ? "edit" : null);
                    onPendingChange(value);
                  }}
                  onChanged={() => {
                    onChanged();
                    void load(++turn.current);
                  }}
                />
              )}
              {(!pending || pending === "dates") && (
                <CivilDates
                  key="dates"
                  locale={locale}
                  session={session}
                  onUnauthorized={onUnauthorized}
                  appointment={detail}
                  onPendingChange={(value) => {
                    setPending(value ? "dates" : null);
                    onPendingChange(value);
                  }}
                  onChanged={() => {
                    onChanged();
                    void load(++turn.current);
                  }}
                />
              )}
              {(!pending || pending === "cancel") && (
                <CivilCancellation
                  key="cancel"
                  locale={locale}
                  session={session}
                  onUnauthorized={onUnauthorized}
                  id={detail.id}
                  version={detail.version}
                  operation="cancel"
                  onPendingChange={(value) => {
                    setPending(value ? "cancel" : null);
                    onPendingChange(value);
                  }}
                  onChanged={() => {
                    onChanged();
                    void load(++turn.current);
                  }}
                />
              )}
              {(!pending || pending === "complete") && (
                <CivilCompletion
                  key="complete"
                  locale={locale}
                  session={session}
                  onUnauthorized={onUnauthorized}
                  id={detail.id}
                  version={detail.version}
                  operation="complete"
                  onPendingChange={(value) => {
                    setPending(value ? "complete" : null);
                    onPendingChange(value);
                  }}
                  onChanged={() => {
                    onChanged();
                    void load(++turn.current);
                  }}
                />
              )}
              {(!pending || pending === "visibility") && (
                <CivilVisibility
                  key="visibility"
                  locale={locale}
                  session={session}
                  onUnauthorized={onUnauthorized}
                  id={detail.id}
                  version={detail.version}
                  operation={
                    detail.visibility === "PRIVATE" ? "share" : "privatize"
                  }
                  onPendingChange={(value) => {
                    setPending(value ? "visibility" : null);
                    onPendingChange(value);
                  }}
                  onChanged={() => {
                    onChanged();
                    void load(++turn.current);
                  }}
                />
              )}
              {(!pending || pending === "delete") && (
                <CivilDeletion
                  key="delete"
                  locale={locale}
                  session={session}
                  onUnauthorized={onUnauthorized}
                  id={detail.id}
                  version={detail.version}
                  operation="delete"
                  onPendingChange={(value) => {
                    setPending(value ? "delete" : null);
                    onPendingChange(value);
                  }}
                  onChanged={() => {
                    onChanged();
                    void load(++turn.current);
                  }}
                />
              )}
            </>
          )}
          <AppointmentRevisions
            civil
            locale={locale}
            session={session}
            appointmentId={detail.id}
            onUnauthorized={onUnauthorized}
          />
        </>
      )}
      <ActionButton
        scheme={scheme}
        label={es ? "Cerrar" : "Close"}
        disabled={!!pending}
        onPress={onClose}
      />
    </View>
  );
}
