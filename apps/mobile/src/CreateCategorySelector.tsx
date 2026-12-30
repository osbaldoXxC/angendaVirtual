import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Category = { id: string; name: string; color: string };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function CreateCategorySelector({
  locale,
  session,
  ownerId,
  selected,
  onChange,
  disabled,
  preserveSelection = false,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  ownerId?: string;
  selected: string[];
  onChange(ids: string[]): void;
  disabled: boolean;
  preserveSelection?: boolean;
  onUnauthorized(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [items, setItems] = useState<Category[]>([]);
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
    if (flight.current || disabled) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    if (!next) {
      setItems([]);
      setCursor(null);
      setLoaded(false);
      if (!preserveSelection) onChange([]);
    }
    const turn = generation.current;
    try {
      const base = ownerId
        ? `/api/v1/categories/owner/${encodeURIComponent(ownerId)}`
        : "/api/v1/categories";
      const response = await session.read(
        next
          ? `${base}/page/${encodeURIComponent(next)}`
          : ownerId
            ? base
            : `${base}/`,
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
        !data.items.every(
          (x: Category) =>
            typeof x.id === "string" &&
            uuid.test(x.id) &&
            typeof x.name === "string" &&
            typeof x.color === "string",
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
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
  function toggle(id: string) {
    if (disabled || busy) return;
    if (selected.includes(id)) onChange(selected.filter((x) => x !== id));
    else if (selected.length < 10) onChange([...selected, id]);
  }
  const button = (
    label: string,
    action: () => void,
    blocked = false,
    chosen = false,
  ) => (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{
        disabled: disabled || busy || blocked,
        checked: chosen,
      }}
      disabled={disabled || busy || blocked}
      onPress={action}
      style={[
        themed.outline,
        {
          padding: 10,
          borderWidth: 1,
          opacity: disabled || busy || blocked ? 0.6 : 1,
        },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  const actionButton = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy }}
      disabled={disabled || busy}
      onPress={action}
      style={[
        themed.outline,
        {
          padding: 10,
          borderWidth: 1,
          opacity: disabled || busy ? 0.6 : 1,
        },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es
          ? ownerId
            ? "Categorías del propietario (máximo 10)"
            : "Categorías propias opcionales (máximo 10)"
          : ownerId
            ? "Owner categories (up to 10)"
            : "Optional own categories (up to 10)"}
      </Text>
      {actionButton(
        es ? "Cargar categorías" : "Load categories",
        () => void load(),
      )}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudo cargar el catálogo."
            : "Could not load the catalog."}
        </Text>
      )}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {es ? "No hay categorías." : "No categories."}
        </Text>
      )}
      {items.map((item) => (
        <View key={item.id}>
          {button(
            item.name + " · " + item.color,
            () => toggle(item.id),
            !selected.includes(item.id) && selected.length >= 10,
            selected.includes(item.id),
          )}
        </View>
      ))}
      {cursor &&
        actionButton(
          es ? "Más categorías" : "More categories",
          () => void load(cursor),
        )}
    </View>
  );
}
