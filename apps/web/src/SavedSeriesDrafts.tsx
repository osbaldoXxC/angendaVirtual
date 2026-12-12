import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
type Draft = { id: string; state: "DRAFT"; template: { title: string; startDate: string }; rule: { frequency: string; interval: number } };
export function SavedSeriesDrafts({ locale, onUnauthorized }: { locale: Locale; onUnauthorized(): void }) {
 const es = locale === "es-MX", generation = useRef(0), flight = useRef(false); const [items,setItems] = useState<Draft[]>([]); const [cursor,setCursor] = useState<string | null>(null); const [busy,setBusy] = useState(false); const [loaded,setLoaded] = useState(false); const [error,setError] = useState(false);
 useEffect(() => () => { generation.current++; }, []);
 async function load(next?: string) { if (flight.current) return; flight.current = true; setBusy(true); setError(false); const turn = generation.current;
  try { const path = next ? `/api/v1/civil-series-drafts/list/${encodeURIComponent(next)}` : "/api/v1/civil-series-drafts/list"; const response = await getWithSession(path); if (turn !== generation.current) return; if (response.status === 401) { onUnauthorized(); return; } if (!response.ok) throw Error(); const data = await response.json(); if (turn !== generation.current) return;
   if (!Array.isArray(data.items) || !(data.nextCursor === null || typeof data.nextCursor === "string") || !data.items.every((item: Draft) => item && typeof item.id === "string" && item.state === "DRAFT" && item.template && typeof item.template.title === "string" && typeof item.template.startDate === "string" && item.rule && typeof item.rule.frequency === "string" && Number.isInteger(item.rule.interval))) throw Error();
   setItems(old => next ? [...old,...data.items] : data.items); setCursor(data.nextCursor); setLoaded(true);
  } catch { if(turn === generation.current) setError(true); } finally { flight.current = false; if(turn === generation.current) setBusy(false); }
 }
 return <section><h3>{es ? "Borradores de series (inactivos)" : "Series drafts (inactive)"}</h3><button type="button" disabled={busy} onClick={() => void load()}>{es ? "Consultar borradores" : "Load drafts"}</button>{error && <p role="alert">{es ? "No se pudieron cargar." : "Could not load drafts."}</p>}{loaded && !items.length && <p>{es ? "Sin borradores." : "No drafts."}</p>}<ul>{items.map(item => <li key={item.id}>{item.template.title} · {item.template.startDate} · {item.rule.frequency} / {item.rule.interval} · {item.id}</li>)}</ul>{cursor && <button type="button" disabled={busy} onClick={() => void load(cursor)}>{es ? "Más borradores" : "More drafts"}</button>}</section>;
}
