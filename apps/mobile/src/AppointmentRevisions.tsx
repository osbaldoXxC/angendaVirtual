import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
import { AppointmentEvents } from "./AppointmentEvents";
import { HistoricalCorrectionHistory } from "./HistoricalCorrectionHistory";
import { CivilCompletionHistory } from "./CivilCompletionHistory";
type Revision = {
  categoryNames: string[] | null;
  actorId: string;
  version: number;
  operation: string;
  occurredAt: string;
  snapshot: {
    title?: unknown;
    reason?: unknown;
    place?: unknown;
    custom_modality_name?: unknown;
  };
};
export function AppointmentRevisions({
  locale,
  session,
  appointmentId,
  civil = false,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  civil?: boolean;
  onUnauthorized(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [items, setItems] = useState<Revision[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(next?: number) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const base = `/api/v1/appointments/${civil ? "civil/" : ""}${encodeURIComponent(appointmentId)}/revisions`;
      const response = await session.read(next ? `${base}/page/${next}` : base);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(data.nextCursor === null || Number.isInteger(data.nextCursor)) ||
        !data.items.every(
          (item: Revision) =>
            Number.isInteger(item.version) &&
            typeof item.operation === "string" &&
            typeof item.occurredAt === "string" &&
            Number.isFinite(Date.parse(item.occurredAt)) &&
            item.snapshot &&
            typeof item.snapshot === "object" &&
            typeof item.actorId === "string" &&
            (item.categoryNames === null
              ? !civil
              : Array.isArray(item.categoryNames) &&
                item.categoryNames.every((name) => typeof name === "string")),
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const button = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      {!civil && (
        <>
          <HistoricalCorrectionHistory
            locale={locale}
            session={session}
            appointmentId={appointmentId}
            onUnauthorized={onUnauthorized}
          />
          <AppointmentEvents
            locale={locale}
            session={session}
            appointmentId={appointmentId}
            onUnauthorized={onUnauthorized}
          />
        </>
      )}
      {civil && (
        <HistoricalCorrectionHistory
          civil
          locale={locale}
          session={session}
          appointmentId={appointmentId}
          onUnauthorized={onUnauthorized}
        />
      )}
      {civil && (
        <CivilCompletionHistory
          locale={locale}
          session={session}
          appointmentId={appointmentId}
          onUnauthorized={onUnauthorized}
        />
      )}
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Revisiones de la cita" : "Appointment revisions"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Muestra versiones guardadas; no incluye todos los eventos de auditoría."
          : "Shows saved versions; not every audit event is included."}
      </Text>
      {button(
        es ? "Consultar revisiones" : "Load revisions",
        () => void load(),
      )}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudieron cargar las revisiones."
            : "Could not load revisions."}
        </Text>
      )}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {es ? "Sin revisiones." : "No revisions."}
        </Text>
      )}
      {items.map((item) => (
        <View key={item.version}>
          <Text style={themed.text}>
            {es ? "Versión" : "Version"} {item.version} · {item.operation} ·{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.occurredAt))}
          </Text>
          {typeof item.snapshot.title === "string" && (
            <Text style={themed.text}>{item.snapshot.title}</Text>
          )}
          {typeof item.snapshot.reason === "string" && (
            <Text style={themed.text}>{item.snapshot.reason}</Text>
          )}
          {typeof item.snapshot.place === "string" && (
            <Text style={themed.text}>{item.snapshot.place}</Text>
          )}
          {typeof item.snapshot.custom_modality_name === "string" && (
            <Text style={themed.text}>
              {es ? "Modalidad" : "Modality"}:{" "}
              {item.snapshot.custom_modality_name}
            </Text>
          )}
          <Text style={themed.text}>
            {es ? "Categorías" : "Categories"}:{" "}
            {item.categoryNames === null
              ? es
                ? "Historial no disponible"
                : "History unavailable"
              : item.categoryNames.join(", ") || "—"}{" "}
            · {es ? "Autor" : "Actor"}: {item.actorId}
          </Text>
        </View>
      ))}
      {cursor !== null &&
        button(es ? "Cargar más" : "Load more", () => void load(cursor))}
    </View>
  );
}
