import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Item = { id: string; name: string };
export function CustomModalitySelector({
  locale,
  session,
  ownerId,
  selected,
  onChange,
  disabled,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  ownerId?: string;
  selected: string;
  onChange(id: string): void;
  disabled: boolean;
  onUnauthorized(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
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
  async function load(next?: string) {
    if (flight.current || disabled) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/custom-modalities/${encodeURIComponent(ownerId || "me")}${next ? `/page/${encodeURIComponent(next)}` : ""}`,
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
          (x: Item) => typeof x.id === "string" && typeof x.name === "string",
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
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
      accessibilityState={{ disabled: disabled || busy }}
      disabled={disabled || busy}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Modalidad personalizada" : "Custom modality"}
      </Text>
      {button(es ? "Cargar modalidades" : "Load modalities", () => void load())}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudo cargar el catálogo."
            : "Could not load the catalog."}
        </Text>
      )}
      {items.map((item) => (
        <View key={item.id}>
          {button((selected === item.id ? "✓ " : "") + item.name, () =>
            onChange(item.id),
          )}
        </View>
      ))}
      {selected && !items.some((item) => item.id === selected) ? (
        <Text style={themed.text}>
          {es
            ? "Se conserva la modalidad existente."
            : "The existing modality is preserved."}
        </Text>
      ) : null}
      {cursor &&
        button(es ? "Cargar más" : "Load more", () => void load(cursor))}
    </View>
  );
}
