import { useNativeTheme } from "./native-theme";
import { ActionButton } from "./ui-primitives";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Item = {
  id: string;
  appointmentId: string;
  dueAt: string;
  revision: number;
};
export function MyReminders({
  locale,
  session,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
}) {
  const { scheme, themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [cancelMessage, setCancelMessage] = useState("");
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await session.read(
        next
          ? `/api/v1/reminders/mine/page/${encodeURIComponent(next)}`
          : "/api/v1/reminders/mine",
      );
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
        !(data.nextCursor === null || typeof data.nextCursor === "string") ||
        !data.items.every(
          (item: Item) =>
            typeof item.id === "string" &&
            typeof item.appointmentId === "string" &&
            typeof item.dueAt === "string" &&
            Number.isFinite(Date.parse(item.dueAt)) &&
            Number.isInteger(item.revision),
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
  async function cancel() {
    if (!pending || flight.current) return;
    flight.current = true;
    setBusy(true);
    setSent(true);
    setCancelMessage("");
    const turn = generation.current;
    try {
      const response = await session.write("/api/v1/reminders/cancel", {
        reminderId: pending,
      });
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 204) {
        setItems((old) => old.filter((item) => item.id !== pending));
        setPending(null);
        setSent(false);
        setCancelMessage(
          es ? "Recordatorio cancelado." : "Reminder cancelled.",
        );
        return;
      }
      if ([400, 403, 404].includes(response.status)) {
        setPending(null);
        setSent(false);
        setCancelMessage(
          es
            ? "El recordatorio ya no está disponible."
            : "The reminder is no longer available.",
        );
        return;
      }
      setCancelMessage(
        es
          ? "Cancelación no confirmada o no disponible. Puedes reintentar la misma solicitud."
          : "Cancellation unconfirmed or unavailable. You can retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setCancelMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma solicitud."
            : "Result unconfirmed. Retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const button = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || !!pending }}
      disabled={busy || !!pending}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Mis recordatorios propios" : "My own reminders"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Recordatorios pendientes para tus propias citas. El envío todavía no está habilitado."
          : "Pending reminders for your own appointments. Delivery is not enabled yet."}
      </Text>
      {button(es ? "Actualizar" : "Refresh", () => void load())}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudieron cargar los recordatorios."
            : "Could not load reminders."}
        </Text>
      )}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {es ? "No hay recordatorios pendientes." : "No pending reminders."}
        </Text>
      )}
      {items.map((item) => (
        <View key={item.id}>
          <Text style={themed.text}>
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.dueAt))}{" "}
            · {es ? "Cita" : "Appointment"}: {item.appointmentId}
          </Text>
          {button(es ? "Cancelar recordatorio" : "Cancel reminder", () => {
            setPending(item.id);
            setSent(false);
            setCancelMessage("");
          })}
        </View>
      ))}
      {cancelMessage ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {cancelMessage}
        </Text>
      ) : null}
      {pending && (
        <View>
          <Text style={themed.text}>
            {es ? "¿Cancelar este recordatorio?" : "Cancel this reminder?"}
          </Text>
          <ActionButton
            scheme={scheme}
            label={
              sent
                ? es
                  ? "Reintentar"
                  : "Retry"
                : es
                  ? "Confirmar cancelación"
                  : "Confirm cancellation"
            }
            disabled={busy}
            tone="primary"
            onPress={() => void cancel()}
          />
          {!sent && (
            <ActionButton
              scheme={scheme}
              label={es ? "Volver" : "Back"}
              disabled={busy}
              onPress={() => setPending(null)}
            />
          )}
        </View>
      )}
      {cursor &&
        button(es ? "Cargar más" : "Load more", () => void load(cursor))}
    </View>
  );
}
