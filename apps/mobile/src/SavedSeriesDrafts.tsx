import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Draft = { id: string; state: "DRAFT"; template: { title: string; startDate: string }; rule: { frequency: string; interval: number } };
export function SavedSeriesDrafts({ locale, session, onUnauthorized }: { locale: Locale; session: ReturnType<typeof createMobileSession>; onUnauthorized(): void }) {
 const es = locale === "es-MX", generation = useRef(0), flight = useRef(false); const [items,setItems] = useState<Draft[]>([]); const [cursor,setCursor] = useState<string | null>(null); const [busy,setBusy] = useState(false); const [loaded,setLoaded] = useState(false); const [error,setError] = useState(false);
 useEffect(() => () => { generation.current++; }, []);
 async function load(next?: string) { if (flight.current) return; flight.current = true; setBusy(true); setError(false); const turn = generation.current;
  try { const path = next ? `/api/v1/civil-series-drafts/list/${encodeURIComponent(next)}` : "/api/v1/civil-series-drafts/list"; const response = await session.read(path); if (turn !== generation.current) return; if (!response || response.status === 401) { onUnauthorized(); return; } if (!response.ok) throw Error(); const data = await response.json(); if (turn !== generation.current) return;
   if (!Array.isArray(data.items) || !(data.nextCursor === null || typeof data.nextCursor === "string") || !data.items.every((item: Draft) => item && typeof item.id === "string" && item.state === "DRAFT" && item.template && typeof item.template.title === "string" && typeof item.template.startDate === "string" && item.rule && typeof item.rule.frequency === "string" && Number.isInteger(item.rule.interval))) throw Error();
   setItems(old => next ? [...old,...data.items] : data.items); setCursor(data.nextCursor); setLoaded(true);
  } catch { if(turn === generation.current) setError(true); } finally { flight.current = false; if(turn === generation.current) setBusy(false); }
 }
 return <View><Text accessibilityRole="header">{es ? "Borradores de series (inactivos)" : "Series drafts (inactive)"}</Text><Pressable accessibilityRole="button" disabled={busy} onPress={() => void load()}><Text>{es ? "Consultar borradores" : "Load drafts"}</Text></Pressable>{error && <Text accessibilityRole="alert">{es ? "No se pudieron cargar." : "Could not load drafts."}</Text>}{loaded && !items.length && <Text>{es ? "Sin borradores." : "No drafts."}</Text>}{items.map(item => <Text key={item.id}>{item.template.title} · {item.template.startDate} · {item.rule.frequency} / {item.rule.interval} · {item.id}</Text>)}{cursor && <Pressable accessibilityRole="button" disabled={busy} onPress={() => void load(cursor)}><Text>{es ? "Más borradores" : "More drafts"}</Text></Pressable>}</View>;
}
