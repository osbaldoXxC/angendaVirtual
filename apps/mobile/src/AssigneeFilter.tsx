import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Link = { id: string; assistantId: string; role: "OWNER" | "ASSISTANT" };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Selection is a search filter. The server rechecks the assignment and link. */
export function AssigneeFilter({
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
    flight = useRef(false),
    unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const [items, setItems] = useState<Link[]>([]);
  const [owner, setOwner] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    setItems([]);
    setOwner("");
    setCursor(null);
    setLoaded(false);
    setError(false);
    flight.current = false;
    return () => {
      generation.current++;
    };
  }, [session]);
  async function load(next?: string) {
    if (flight.current || disabled) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      if (!next) {
        const own = await session.read("/api/v1/appointments/mine");
        if (turn !== generation.current) return;
        if (!own || own.status === 401) {
          unauthorized.current();
          return;
        }
        if (!own.ok) throw Error();
        const identity = await own.json();
        if (turn !== generation.current) return;
        if (
          !identity ||
          typeof identity.ownerId !== "string" ||
          !uuid.test(identity.ownerId)
        )
          throw Error();
        setOwner(identity.ownerId.toLowerCase());
      }
      const path = next
        ? `/api/v1/assistant-links/page/${encodeURIComponent(next)}`
        : "/api/v1/assistant-links/";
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
          (item: Link) =>
            item &&
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.assistantId === "string" &&
            uuid.test(item.assistantId) &&
            (item.role === "OWNER" || item.role === "ASSISTANT"),
        )
      )
        throw Error();
      const own: Link[] = data.items.filter(
        (item: Link) => item.role === "OWNER",
      );
      setItems((old) => (next ? [...old, ...own] : own));
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setOwner("");
        setCursor(null);
        setLoaded(false);
        setError(true);
      }
    } finally {
      if (turn === generation.current) {
        flight.current = false;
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
        {es ? "Filtrar por responsable" : "Filter by assignee"}
      </Text>
      {button(
        es ? "Cargar responsables disponibles" : "Load available assignees",
        () => void load(),
      )}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudieron cargar los responsables."
            : "Could not load assignees."}
        </Text>
      )}
      {owner &&
        button(
          es ? "Yo" : "Me",
          () => onChange(owner),
          selected.toLowerCase() === owner,
        )}
      {loaded && !items.length && !cursor && (
        <Text style={themed.text}>
          {es ? "No hay colaboradores activos." : "No active collaborators."}
        </Text>
      )}
      {items.map((item) => (
        <View key={item.id}>
          {button(
            item.assistantId,
            () => onChange(item.assistantId),
            selected.toLowerCase() === item.assistantId.toLowerCase(),
          )}
        </View>
      ))}
      {cursor &&
        button(
          es ? "Más colaboradores" : "More collaborators",
          () => void load(cursor),
        )}
      {selected &&
        button(
          es ? "Quitar filtro de responsable" : "Clear assignee filter",
          () => onChange(""),
        )}
    </View>
  );
}
