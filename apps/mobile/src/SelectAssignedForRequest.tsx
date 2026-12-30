import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Link = { id: string; ownerId: string; role: "OWNER" | "ASSISTANT" };
type Item = {
  id: string;
  assignmentId: string;
  ownerId: string;
  version: number;
  title: string;
};

export function SelectAssignedForRequest({
  locale,
  session,
  onUnauthorized,
  onSelect,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  onSelect(value: {
    appointmentId: string;
    assignmentId: string;
    version: number;
  }): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX",
    generation = useRef(0),
    flight = useRef(false);
  const [links, setLinks] = useState<Link[]>([]),
    [linkCursor, setLinkCursor] = useState<string | null>(null),
    [owner, setOwner] = useState("");
  const [items, setItems] = useState<Item[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function owners(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = ++generation.current;
    if (!next) {
      setLinks([]);
      setLinkCursor(null);
      setOwner("");
      setItems([]);
      setCursor(null);
    }
    try {
      const response = await session.read(
        next
          ? `/api/v1/assistant-links/page/${encodeURIComponent(next)}`
          : "/api/v1/assistant-links/",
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
          (item: Link) =>
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.ownerId === "string" &&
            uuid.test(item.ownerId) &&
            ["OWNER", "ASSISTANT"].includes(item.role),
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
      )
        throw Error();
      const eligible = data.items.filter(
        (item: Link) => item.role === "ASSISTANT",
      );
      setLinks((old) => (next ? [...old, ...eligible] : eligible));
      setLinkCursor(data.nextCursor);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function load(ownerId: string, next?: string) {
    if (flight.current || !uuid.test(ownerId)) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = ++generation.current;
    if (!next) {
      setOwner(ownerId);
      setItems([]);
      setCursor(null);
    }
    try {
      const base = `/api/v1/assigned-appointments/owner/${encodeURIComponent(ownerId)}`;
      const response = await session.read(
        next ? `${base}/page/${encodeURIComponent(next)}` : base,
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
          (item: Item) =>
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.assignmentId === "string" &&
            uuid.test(item.assignmentId) &&
            item.ownerId === ownerId &&
            Number.isInteger(item.version) &&
            item.version > 0 &&
            typeof item.title === "string",
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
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
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={action}
      style={[
        themed.outline,
        {
          minHeight: 44,
          padding: 10,
          borderWidth: 1,
          opacity: busy ? 0.6 : 1,
        },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text}>
        {es
          ? "Elige una de tus asignaciones vigentes para solicitar su reasignación."
          : "Choose one of your current assignments to request reassignment."}
      </Text>
      {button(es ? "Cargar propietarios" : "Load owners", () => void owners())}
      {links.map((link) => (
        <View key={link.id}>
          {button(link.ownerId, () => void load(link.ownerId))}
        </View>
      ))}
      {linkCursor &&
        button(
          es ? "Más propietarios" : "More owners",
          () => void owners(linkCursor),
        )}
      {items.map((item) => (
        <View key={item.assignmentId}>
          {button(item.title + " · " + item.assignmentId, () =>
            onSelect({
              appointmentId: item.id,
              assignmentId: item.assignmentId,
              version: item.version,
            }),
          )}
        </View>
      ))}
      {cursor &&
        owner &&
        button(
          es ? "Más citas asignadas" : "More assigned appointments",
          () => void load(owner, cursor),
        )}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudieron cargar las asignaciones. Puedes introducir los datos manualmente."
            : "Could not load assignments. You can enter the details manually."}
        </Text>
      )}
    </View>
  );
}
