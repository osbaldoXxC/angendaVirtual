import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type RecordOfCompletion = {
  actorId: string;
  version: number;
  completedAt: string;
};
export function CivilCompletionHistory({
  locale,
  session,
  appointmentId,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  onUnauthorized(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [item, setItem] = useState<RecordOfCompletion | null>(null);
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
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/appointments/civil/${encodeURIComponent(appointmentId)}/completion`,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      const value = data.completion;
      if (
        value !== null &&
        (!value ||
          typeof value.actorId !== "string" ||
          !Number.isInteger(value.version) ||
          typeof value.completedAt !== "string" ||
          !Number.isFinite(Date.parse(value.completedAt)))
      )
        throw Error();
      setItem(value);
      setLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Finalización" : "Completion"}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={() => void load()}
        style={[themed.outline, { padding: 10, borderWidth: 1 }]}
      >
        <Text style={themed.text}>
          {es ? "Consultar finalización" : "Load completion"}
        </Text>
      </Pressable>
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudo cargar la finalización."
            : "Could not load completion."}
        </Text>
      )}
      {loaded && !item && (
        <Text style={themed.text}>
          {es ? "Sin finalización registrada." : "No completion recorded."}
        </Text>
      )}
      {item && (
        <Text style={themed.text}>
          {es ? "Confirmada por" : "Confirmed by"}: {item.actorId} ·{" "}
          {new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeStyle: "short",
            hour12: true,
          }).format(new Date(item.completedAt))}{" "}
          · {es ? "Versión" : "Version"}: {item.version}
        </Text>
      )}
    </View>
  );
}
