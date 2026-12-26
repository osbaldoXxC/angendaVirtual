import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Item = {
  version: number;
  actorId: string;
  operation: string;
  occurredAt: string;
  name: string;
};
type Retired = { id: string; name: string; retiredAt: string };
export function CustomModalityHistory({
  locale,
  session,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [retired, setRetired] = useState<Retired[]>([]);
  const [retiredCursor, setRetiredCursor] = useState<string | null>(null);
  const [retiredLoaded, setRetiredLoaded] = useState(false);
  const [id, setId] = useState("");
  const [active, setActive] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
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
  async function loadRetired(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/custom-modalities/me/retired${next ? `/page/${encodeURIComponent(next)}` : ""}`,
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
          (x: Retired) =>
            typeof x.id === "string" &&
            typeof x.name === "string" &&
            typeof x.retiredAt === "string" &&
            Number.isFinite(Date.parse(x.retiredAt)),
        )
      )
        throw Error();
      setRetired((old) => (next ? [...old, ...data.items] : data.items));
      setRetiredCursor(data.nextCursor);
      setRetiredLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function load(target: string, next?: number) {
    if (flight.current || !target.trim()) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/custom-modalities/me/${encodeURIComponent(target)}/history${next ? `/page/${next}` : ""}`,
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
        !(data.nextCursor === null || Number.isInteger(data.nextCursor)) ||
        !data.items.every(
          (x: Item) =>
            Number.isInteger(x.version) &&
            typeof x.actorId === "string" &&
            typeof x.operation === "string" &&
            typeof x.name === "string" &&
            typeof x.occurredAt === "string" &&
            Number.isFinite(Date.parse(x.occurredAt)),
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setActive(target);
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setError(true);
      }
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
    <View>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Historial de modalidad propia" : "Own modality history"}
      </Text>
      {button(
        es ? "Consultar retiradas" : "Load retired",
        () => void loadRetired(),
      )}
      {retiredLoaded && !retired.length && (
        <Text style={themed.text}>
          {es ? "No hay modalidades retiradas." : "No retired modalities."}
        </Text>
      )}
      {retired.map((item) => (
        <View key={item.id}>
          {button(
            item.name +
              " · " +
              new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
                new Date(item.retiredAt),
              ),
            () => {
              setId(item.id);
              setItems([]);
              setCursor(null);
              void load(item.id);
            },
          )}
        </View>
      ))}
      {retiredCursor &&
        button(
          es ? "Más retiradas" : "More retired",
          () => void loadRetired(retiredCursor),
        )}
      <Text style={themed.text}>{es ? "Identificador" : "Identifier"}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={es ? "Identificador" : "Identifier"}
        editable={!busy}
        value={id}
        onChangeText={(value) => {
          setId(value);
          setItems([]);
          setCursor(null);
          setActive("");
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      {button(
        es ? "Consultar historial" : "Load history",
        () => void load(id.trim()),
      )}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudo consultar el historial."
            : "Could not load history."}
        </Text>
      )}
      {items.map((item) => (
        <Text style={themed.text} key={item.version}>
          {item.name} · {item.operation} ·{" "}
          {new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(new Date(item.occurredAt))}{" "}
          · {item.actorId}
        </Text>
      ))}
      {cursor !== null &&
        button(
          es ? "Cargar más" : "Load more",
          () => void load(active, cursor),
        )}
    </View>
  );
}
