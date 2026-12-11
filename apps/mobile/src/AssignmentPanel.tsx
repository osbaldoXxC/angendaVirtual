import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { acknowledgmentMessages } from "./acknowledgment-messages";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

type Item = { id: string; assigneeId: string; acknowledgment: "pending" | "acknowledged" | "unavailable"; acknowledgedAt: string | null; completedAt: string | null };
type Pending = { id: string; revision: number; action: "acknowledge" | "complete" };
type Notice = "success" | "conflict" | "uncertain" | "blocked" | "completionUncertain" | "completionBlocked" | "ownComplete" | "allComplete" | null;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function AssignmentPanel({ locale, session, onUnauthorized }: { locale: Locale; session: ReturnType<typeof createMobileSession>; onUnauthorized(): void }) {
  const t = acknowledgmentMessages[locale]; const [appointmentId, setAppointmentId] = useState(""); const [scope, setScope] = useState("");
  const [items, setItems] = useState<Item[]>([]); const [cursor, setCursor] = useState<string | null>(null); const [revision, setRevision] = useState<number | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle"); const [notice, setNotice] = useState<Notice>(null);
  const [pending, setPending] = useState<Pending | null>(null); const [busy, setBusy] = useState(false); const flight = useRef(false); const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  async function load(id: string, next?: string) {
    if (!uuid.test(id) || pending) { if (!uuid.test(id)) setState("error"); return; }
    const turn = ++generation.current; const oldRevision = revision; setState("loading"); setNotice(null);
    if (!next) { setItems([]); setCursor(null); setRevision(null); setScope(id); }
    try {
      const response = await session.read(next ? `/api/v1/appointments/${id}/assignments/page/${next}` : `/api/v1/appointments/${id}/assignments`);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) { setItems([]); onUnauthorized(); return; }
      if (!response.ok) { setItems([]); setCursor(null); setRevision(null); setState("error"); return; }
      const data = await response.json(); if (turn !== generation.current) return;
      if (!Number.isInteger(data.revision) || data.revision < 1 || !Array.isArray(data.items) || !data.items.every((item: Item) => typeof item?.id === "string" && uuid.test(item.id) && typeof item.assigneeId === "string" && uuid.test(item.assigneeId) && ["pending", "acknowledged", "unavailable"].includes(item.acknowledgment) && (item.acknowledgedAt === null || typeof item.acknowledgedAt === "string") && (item.completedAt === null || typeof item.completedAt === "string")) || !(data.nextCursor === null || typeof data.nextCursor === "string" && uuid.test(data.nextCursor)) || (next && oldRevision !== data.revision)) { setItems([]); setCursor(null); setRevision(null); setState("error"); return; }
      setItems((old) => next ? [...old, ...data.items] : data.items); setCursor(data.nextCursor); setRevision(data.revision); setScope(id); setState("ready");
    } catch { if (turn === generation.current) { setItems([]); setCursor(null); setRevision(null); setState("error"); } }
  }
  async function acknowledge(operation: Pending) {
    if (flight.current) return; flight.current = true; setBusy(true); setNotice(null); const turn = generation.current;
    try {
      const response = await session.write(`/api/v1/assignments/${operation.id}/${operation.action}`, operation.action === "complete" ? { revision: operation.revision, confirmed: true } : { revision: operation.revision });
      if (turn !== generation.current) return;
      if (!response || response.status === 401) { setItems([]); onUnauthorized(); return; }
      if (response.status === 200) {
        const data = await response.json(); if (turn !== generation.current) return;
        if (data.revision !== operation.revision || (operation.action === "acknowledge" ? typeof data.acknowledgedAt !== "string" : typeof data.completedAt !== "string" || typeof data.appointmentCompleted !== "boolean")) { setNotice(operation.action === "complete" ? "completionUncertain" : "uncertain"); return; }
        setPending(null); setItems([]); setCursor(null); setRevision(null); setState("idle"); setNotice(operation.action === "acknowledge" ? "success" : data.appointmentCompleted ? "allComplete" : "ownComplete"); return;
      }
      if ([400, 404, 409, 412].includes(response.status)) { setPending(null); setItems([]); setCursor(null); setRevision(null); setState("idle"); setNotice("conflict"); return; }
      setNotice(operation.action === "complete" ? (response.status === 503 ? "completionBlocked" : "completionUncertain") : (response.status === 503 ? "blocked" : "uncertain"));
    } catch { if (turn === generation.current) setNotice(operation.action === "complete" ? "completionUncertain" : "uncertain"); }
    finally { flight.current = false; if (turn === generation.current) setBusy(false); }
  }
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || disabled }} disabled={busy || disabled} onPress={action} style={[styles.button, (busy || disabled) && styles.disabled]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
  return <View style={styles.panel}><Text accessibilityRole="header" style={styles.heading}>{t.title}</Text><Text>{t.warning}</Text><Text>{t.appointment}</Text><TextInput accessibilityLabel={t.appointment} autoCapitalize="none" editable={!pending && !busy} value={appointmentId} onChangeText={setAppointmentId} style={styles.input} />{button(t.load, () => void load(appointmentId), Boolean(pending))}
    {state === "loading" && <Text accessibilityLiveRegion="polite">{t.loading}</Text>}{state === "error" && <Text accessibilityRole="alert">{t.error}</Text>}{state === "ready" && items.length === 0 && <Text>{t.empty}</Text>}{revision !== null && <Text>{t.revision}: {revision}</Text>}{notice && <Text accessibilityRole={(notice === "success" || notice === "ownComplete" || notice === "allComplete") ? "text" : "alert"} accessibilityLiveRegion="polite">{t[notice]}</Text>}
    {state === "ready" && items.map((item) => <View key={item.id} style={styles.item}><Text selectable>{t.person}: {item.assigneeId}</Text><Text>{t[item.acknowledgment]}{item.completedAt ? ` · ${t.completed}` : ""}</Text>{item.acknowledgment === "pending" && revision !== null && button(t.acknowledge, () => setPending({ id: item.id, revision, action: "acknowledge" }), Boolean(pending))}{item.acknowledgment === "acknowledged" && !item.completedAt && revision !== null && button(t.completeOwn, () => setPending({ id: item.id, revision, action: "complete" }), Boolean(pending))}</View>)}
    {cursor && state === "ready" && button(t.more, () => void load(scope, cursor), Boolean(pending))}
    {pending && !notice && <View><Text>{pending.action === "complete" ? t.completeWarning : t.warning}</Text>{button(pending.action === "complete" ? t.confirmComplete : t.confirm, () => void acknowledge(pending))}{button(t.back, () => setPending(null))}</View>}
    {pending && (notice === "uncertain" || notice === "blocked" || notice === "completionUncertain" || notice === "completionBlocked") && button(t.retryAction, () => void acknowledge(pending))}
  </View>;
}
const styles = StyleSheet.create({ panel: { backgroundColor: "#fff", borderColor: "#d9dce8", borderWidth: 1, borderRadius: 8, padding: 18, gap: 12 }, heading: { fontSize: 20, fontWeight: "700", color: "#1e1b4b" }, item: { borderTopWidth: 1, borderColor: "#d9dce8", paddingTop: 12, gap: 6 }, input: { borderWidth: 1, borderColor: "#9ca3b5", borderRadius: 6, minHeight: 48, paddingHorizontal: 12, color: "#1e1b4b" }, button: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 6, borderColor: "#4338ca", borderWidth: 1, justifyContent: "center" }, disabled: { opacity: .6 }, buttonText: { color: "#312e81", fontWeight: "600" } });


