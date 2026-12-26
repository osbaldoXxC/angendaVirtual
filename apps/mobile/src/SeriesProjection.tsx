import { useNativeTheme } from "./native-theme";
import { ActionButton } from "./ui-primitives";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Occurrence = {
  ordinal: number;
  type: "DATE_ONLY" | "ALL_DAY";
  startDate: string;
  endDate?: string;
  busy?: boolean;
};
const date = /^\d{4}-\d{2}-\d{2}$/;
export function SeriesProjection({
  locale,
  draftId,
  draftVersion,
  session,
  onUnauthorized,
}: {
  locale: Locale;
  draftId: string;
  draftVersion: number;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
}) {
  const { scheme, themed, palette } = useNativeTheme();
  const es = locale === "es-MX",
    generation = useRef(0),
    flight = useRef(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [active, setActive] = useState<{ start: string; end: string } | null>(
    null,
  );
  const [items, setItems] = useState<Occurrence[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function clear() {
    generation.current++;
    setItems([]);
    setNext(null);
    setActive(null);
    setLoaded(false);
    setMessage("");
  }
  async function load(window: { start: string; end: string }, ordinal: number) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/civil-series-drafts/${encodeURIComponent(draftId)}/window`,
        {
          ...window,
          nextOrdinal: ordinal,
          maxOccurrences: 50,
          maxScanned: 1000,
        },
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        if (response.status === 422) {
          setMessage(
            es
              ? "Una ocurrencia excede el rango de fechas permitido."
              : "An occurrence exceeds the supported date range.",
          );
          return;
        }
        throw Error();
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (data?.version !== draftVersion) {
        setItems([]);
        setNext(null);
        setActive(null);
        setLoaded(false);
        setMessage(
          es
            ? "El borrador cambió. Cierra y vuelve a cargarlo."
            : "The draft changed. Close and reload it.",
        );
        return;
      }
      if (
        !data ||
        data.state !== "DRAFT" ||
        !Array.isArray(data.occurrences) ||
        !(
          data.nextOrdinal === null ||
          (Number.isInteger(data.nextOrdinal) && data.nextOrdinal > ordinal)
        ) ||
        !data.occurrences.every(
          (x: Occurrence) =>
            x &&
            Number.isInteger(x.ordinal) &&
            x.ordinal >= ordinal &&
            typeof x.startDate === "string" &&
            date.test(x.startDate) &&
            (x.type === "DATE_ONLY" ||
              (x.type === "ALL_DAY" &&
                typeof x.endDate === "string" &&
                date.test(x.endDate) &&
                typeof x.busy === "boolean")),
        )
      )
        throw Error();
      setItems((old) =>
        ordinal === 0 ? data.occurrences : [...old, ...data.occurrences],
      );
      setNext(data.nextOrdinal);
      setActive(window);
      setLoaded(true);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo calcular; revisa el rango."
            : "Could not calculate; check the range.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function submit() {
    if (!date.test(start) || !date.test(end) || start >= end) {
      setMessage(es ? "Revisa el rango de fechas." : "Check the date range.");
      return;
    }
    clear();
    void load({ start, end }, 0);
  }
  const button = (label: string, action: () => void) => (
    <ActionButton
      scheme={scheme}
      label={label}
      disabled={busy}
      onPress={action}
    />
  );
  return (
    <View>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Proyección del borrador" : "Draft projection"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Solo muestra fechas; no crea citas ni disponibilidad."
          : "Shows dates only; no appointments or availability are created."}
      </Text>
      <Text style={themed.text}>
        {es ? "Desde AAAA-MM-DD" : "From YYYY-MM-DD"}
      </Text>
      <TextInput
        placeholderTextColor={palette.muted}
        editable={!busy}
        value={start}
        onChangeText={(value) => {
          setStart(value);
          clear();
        }}
        accessibilityLabel={es ? "Desde" : "From"}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      <Text style={themed.text}>
        {es ? "Hasta exclusiva AAAA-MM-DD" : "Exclusive end YYYY-MM-DD"}
      </Text>
      <TextInput
        placeholderTextColor={palette.muted}
        editable={!busy}
        value={end}
        onChangeText={(value) => {
          setEnd(value);
          clear();
        }}
        accessibilityLabel={es ? "Hasta exclusiva" : "Exclusive end"}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      {button(es ? "Calcular fechas" : "Calculate dates", submit)}
      {message ? (
        <Text style={themed.text} accessibilityRole="alert">
          {message}
        </Text>
      ) : null}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {next === null
            ? es
              ? "Sin fechas en el rango."
              : "No dates in this range."
            : es
              ? "Hay más fechas por revisar."
              : "More dates remain to scan."}
        </Text>
      )}
      {items.map((item) => (
        <Text style={themed.text} key={item.ordinal}>
          {item.startDate}
          {item.endDate
            ? ` – ${item.endDate} (${es ? "fin exclusivo" : "exclusive end"})`
            : ""}
        </Text>
      ))}
      {active &&
        next !== null &&
        button(es ? "Más fechas" : "More dates", () => void load(active, next))}
    </View>
  );
}
