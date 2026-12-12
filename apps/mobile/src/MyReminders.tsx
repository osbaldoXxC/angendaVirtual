import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Item = { id: string; appointmentId: string; dueAt: string; revision: number };
export function MyReminders({ locale, session, onUnauthorized }: { locale: Locale; session: ReturnType<typeof createMobileSession>; onUnauthorized(): void }) {
  const es = locale === "es-MX"; const [items, setItems] = useState<Item[]>([]); const [cursor, setCursor] = useState<string | null>(null); const [loaded, setLoaded] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(false); const flight = useRef(false); const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  async function load(next?: string) {
    if (flight.current) return; flight.current = true; setBusy(true); setError(false); const turn = generation.current;
    try { const response = await session.read(next ? `/api/v1/reminders/mine/page/${encodeURIComponent(next)}` : "/api/v1/reminders/mine"); if (turn !== generation.current) return; if (!response || response.status === 401) { onUnauthorized(); return; } if (!response.ok) throw Error(); const data = await response.json(); if (turn !== generation.current) return; if (!Array.isArray(data.items) || !(data.nextCursor === null || typeof data.nextCursor === "string") || !data.items.every((item: Item) => typeof item.id === "string" && typeof item.appointmentId === "string" && typeof item.dueAt === "string" && Number.isFinite(Date.parse(item.dueAt)) && Number.isInteger(item.revision))) throw Error(); setItems(old => next ? [...old, ...data.items] : data.items); setCursor(data.nextCursor); setLoaded(true); }
    catch { if (turn === generation.current) setError(true); } finally { flight.current = false; if (turn === generation.current) setBusy(false); }
  }
  const button = (label: string, action: () => void) => <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={action} style={{ padding: 10, borderWidth: 1 }}><Text>{label}</Text></Pressable>;
  return <View style={{ gap: 8 }}><Text accessibilityRole="header">{es ? "Mis recordatorios propios" : "My own reminders"}</Text><Text>{es ? "Recordatorios pendientes para tus propias citas. El envío todavía no está habilitado." : "Pending reminders for your own appointments. Delivery is not enabled yet."}</Text>{button(es ? "Actualizar" : "Refresh", () => void load())}{error && <Text accessibilityRole="alert">{es ? "No se pudieron cargar los recordatorios." : "Could not load reminders."}</Text>}{loaded && !items.length && <Text>{es ? "No hay recordatorios pendientes." : "No pending reminders."}</Text>}{items.map(item => <Text key={item.id}>{new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", hour12: true }).format(new Date(item.dueAt))} · {es ? "Cita" : "Appointment"}: {item.appointmentId}</Text>)}{cursor && button(es ? "Cargar más" : "Load more", () => void load(cursor))}</View>;
}
