import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Interval = { startDate: string; endDate: string };
export function CivilAvailability({
  locale,
  session,
  ownerId,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  ownerId: string;
  onUnauthorized(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [items, setItems] = useState<Interval[]>([]);
  const [coverage, setCoverage] = useState<"complete" | "incomplete" | null>(
    null,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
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
    setItems([]);
    setCoverage(null);
    setError("");
    if (!ownerId || !start || !end || start >= end) {
      setError(
        es
          ? "Revisa el propietario y el rango de fechas."
          : "Check the owner and date range.",
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    const turn = generation.current;
    try {
      const response = await session.write(
        `/api/v1/availability/${encodeURIComponent(ownerId)}/civil`,
        { startDate: start, endDate: end },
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
        !Array.isArray(data.intervals) ||
        !["complete", "incomplete"].includes(data.coverage) ||
        !data.intervals.every(
          (item: Interval) =>
            /^\d{4}-\d{2}-\d{2}$/.test(item.startDate) &&
            /^\d{4}-\d{2}-\d{2}$/.test(item.endDate) &&
            item.startDate < item.endDate,
        )
      )
        throw Error();
      setItems(data.intervals);
      setCoverage(data.coverage);
    } catch {
      if (turn === generation.current)
        setError(
          es
            ? "No se pudo consultar la disponibilidad."
            : "Could not check availability.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const field = (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => (
    <View>
      <Text style={themed.text}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        editable={!busy}
        value={value}
        onChangeText={(text) => {
          change(text);
          setCoverage(null);
          setItems([]);
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
    </View>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Días completos ocupados" : "Busy all-day dates"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Fechas AAAA-MM-DD; fin exclusivo. No incluye horarios ni citas de solo fecha."
          : "Dates YYYY-MM-DD; exclusive end. Timed and date-only appointments are not included."}
      </Text>
      {field(es ? "Fecha inicial" : "Start date", start, setStart)}
      {field(es ? "Fecha final exclusiva" : "Exclusive end date", end, setEnd)}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={() => void load()}
        style={[themed.outline, { padding: 10, borderWidth: 1 }]}
      >
        <Text style={themed.text}>{es ? "Consultar días" : "Check dates"}</Text>
      </Pressable>
      {error ? (
        <Text style={themed.text} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {coverage && (
        <Text style={themed.text}>
          {coverage === "incomplete"
            ? es
              ? "Cobertura incompleta: no interpretes los días sin resultados como libres."
              : "Incomplete coverage: do not treat dates without results as free."
            : es
              ? "No hay otros tipos de cita en la agenda consultada."
              : "There are no other appointment types in the queried agenda."}
        </Text>
      )}
      {items.map((item, index) => (
        <Text
          style={themed.text}
          key={`${item.startDate}-${item.endDate}-${index}`}
        >
          {item.startDate} – {item.endDate} (
          {es ? "fin exclusivo" : "exclusive end"})
        </Text>
      ))}
    </View>
  );
}
