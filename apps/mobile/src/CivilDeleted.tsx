import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { CivilDeletion } from "./CivilDeletion";
import { AppointmentRevisions } from "./AppointmentRevisions";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Item = {
  id: string;
  title: string;
  startDate: string;
  deletedAt: string;
  restorableUntil: string;
  version: number;
};
export function CivilDeleted({
  locale,
  session,
  onUnauthorized,
  onChanged,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  onChanged(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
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
  async function load(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await session.read(
        next
          ? `/api/v1/appointments/civil/deleted/page/${encodeURIComponent(next)}`
          : "/api/v1/appointments/civil/deleted",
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
            typeof item.title === "string" &&
            typeof item.startDate === "string" &&
            typeof item.deletedAt === "string" &&
            typeof item.restorableUntil === "string" &&
            Number.isFinite(Date.parse(item.deletedAt)) &&
            Number.isFinite(Date.parse(item.restorableUntil)) &&
            Number.isInteger(item.version),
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
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Citas civiles eliminadas" : "Deleted civil appointments"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "La restauración puede no estar disponible por fecha, cruces o protección de recuperación."
          : "Restoration may be unavailable due to date, conflicts or recovery protection."}
      </Text>
      {button(es ? "Consultar eliminadas" : "Load deleted", () => void load())}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es ? "No se pudo cargar la lista." : "Could not load the list."}
        </Text>
      )}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {es ? "Sin citas en la lista." : "No appointments in the list."}
        </Text>
      )}
      {items.map((item) => (
        <View key={item.id}>
          <Text style={themed.text}>
            {item.title} · {item.startDate} · {es ? "Hasta" : "Until"}:{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.restorableUntil))}
          </Text>
          <AppointmentRevisions
            civil
            locale={locale}
            session={session}
            appointmentId={item.id}
            onUnauthorized={onUnauthorized}
          />
          <CivilDeletion
            locale={locale}
            session={session}
            id={item.id}
            version={item.version}
            operation="restore"
            onUnauthorized={onUnauthorized}
            onChanged={() => {
              void load();
              onChanged();
            }}
          />
        </View>
      ))}
      {cursor &&
        button(es ? "Cargar más" : "Load more", () => void load(cursor))}
    </View>
  );
}
