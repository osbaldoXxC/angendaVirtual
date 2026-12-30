import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Category = { id: string; name: string; color: string };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Selection is a filter only; the search endpoint revalidates ownership. */
export function CategoryFilter({
  locale,
  session,
  selected,
  onChange,
  disabled,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  selected: string;
  onChange(id: string): void;
  disabled: boolean;
  onUnauthorized(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX",
    generation = useRef(0),
    inFlight = useRef(false),
    unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const [items, setItems] = useState<Category[]>([]),
    [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  useEffect(() => {
    setItems([]);
    setCursor(null);
    setLoaded(false);
    setError(false);
    inFlight.current = false;
    return () => {
      generation.current++;
    };
  }, [session]);
  async function load(next?: string) {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const path = next
        ? `/api/v1/categories/page/${encodeURIComponent(next)}`
        : "/api/v1/categories/";
      const response = await session.read(path);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        unauthorized.current();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        ) ||
        !data.items.every(
          (item: Category) =>
            item &&
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.name === "string" &&
            typeof item.color === "string",
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      if (turn === generation.current) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }
  const button = (label: string, action: () => void, active = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, selected: active }}
      disabled={disabled || busy}
      onPress={action}
      style={[themed.outline, { padding: 8, borderWidth: 1 }]}
    >
      <Text style={themed.text}>
        {active ? "✓ " : ""}
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View>
      <Text style={themed.text}>
        {es ? "Filtrar por categoría activa" : "Filter by active category"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Para una categoría retirada, usa su identificador en el campo de búsqueda."
          : "For a retired category, enter its identifier in the search field."}
      </Text>
      {button(es ? "Cargar categorías" : "Load categories", () => void load())}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es ? "No se pudo cargar el catálogo." : "Could not load categories."}
        </Text>
      )}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {es ? "No hay categorías activas." : "No active categories."}
        </Text>
      )}
      {items.map((item) => (
        <View key={item.id}>
          {button(
            item.name + " · " + item.color,
            () => onChange(item.id),
            selected.toLowerCase() === item.id.toLowerCase(),
          )}
        </View>
      ))}
      {cursor &&
        button(
          es ? "Más categorías" : "More categories",
          () => void load(cursor),
        )}
      {selected &&
        button(
          es ? "Quitar filtro de categoría" : "Clear category filter",
          () => onChange(""),
        )}
    </View>
  );
}
