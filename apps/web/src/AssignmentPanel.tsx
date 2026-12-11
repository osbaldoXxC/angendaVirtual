import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import { acknowledgmentMessages } from "./acknowledgment-messages";
import type { Locale } from "./messages";

type Item = { id: string; assigneeId: string; acknowledgment: "pending" | "acknowledged" | "unavailable"; acknowledgedAt: string | null; completedAt: string | null };
type Pending = { id: string; revision: number; action: "acknowledge" | "complete" };
type Notice = "success" | "conflict" | "uncertain" | "blocked" | "completionUncertain" | "completionBlocked" | "ownComplete" | "allComplete" | null;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function AssignmentPanel({ locale, onUnauthorized }: { locale: Locale; onUnauthorized(): void }) {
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
      const response = await getWithSession(next ? `/api/v1/appointments/${id}/assignments/page/${next}` : `/api/v1/appointments/${id}/assignments`);
      if (turn !== generation.current) return;
      if (response.status === 401) { setItems([]); onUnauthorized(); return; }
      if (!response.ok) { setItems([]); setCursor(null); setRevision(null); setState("error"); return; }
      const data = await response.json(); if (turn !== generation.current) return;
      if (!Number.isInteger(data.revision) || data.revision < 1 || !Array.isArray(data.items) || !data.items.every((item: Item) => typeof item?.id === "string" && uuid.test(item.id) && typeof item.assigneeId === "string" && uuid.test(item.assigneeId) && ["pending", "acknowledged", "unavailable"].includes(item.acknowledgment) && (item.acknowledgedAt === null || typeof item.acknowledgedAt === "string") && (item.completedAt === null || typeof item.completedAt === "string")) || !(data.nextCursor === null || typeof data.nextCursor === "string" && uuid.test(data.nextCursor)) || (next && oldRevision !== data.revision)) { setItems([]); setCursor(null); setRevision(null); setState("error"); return; }
      setItems((old) => next ? [...old, ...data.items] : data.items); setCursor(data.nextCursor); setRevision(data.revision); setScope(id); setState("ready");
    } catch { if (turn === generation.current) { setItems([]); setCursor(null); setRevision(null); setState("error"); } }
  }
  async function acknowledge(operation: Pending) {
    if (flight.current) return; flight.current = true; setBusy(true); setNotice(null); const turn = generation.current;
    try {
      const response = await post(`/api/v1/assignments/${operation.id}/${operation.action}`, operation.action === "complete" ? { revision: operation.revision, confirmed: true } : { revision: operation.revision });
      if (turn !== generation.current) return;
      if (response.status === 401) { setItems([]); onUnauthorized(); return; }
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
  return <section className="assignment-panel" aria-labelledby="ack-title"><h2 id="ack-title">{t.title}</h2><p>{t.warning}</p>
    <form onSubmit={(event) => { event.preventDefault(); void load(appointmentId); }}><label>{t.appointment}<input required value={appointmentId} disabled={Boolean(pending) || busy} onChange={(event) => setAppointmentId(event.target.value)} /></label><button type="submit" disabled={Boolean(pending) || busy}>{t.load}</button></form>
    {state === "loading" && <p role="status">{t.loading}</p>}{state === "error" && <p role="alert">{t.error}</p>}{state === "ready" && items.length === 0 && <p>{t.empty}</p>}{revision !== null && <p>{t.revision}: {revision}</p>}{notice && <p role={(notice === "success" || notice === "ownComplete" || notice === "allComplete") ? "status" : "alert"}>{t[notice]}</p>}
    {state === "ready" && <ul>{items.map((item) => <li key={item.id}><p>{t.person}: <code>{item.assigneeId}</code> · {t[item.acknowledgment]}{item.completedAt && <> · {t.completed}</>}</p>{item.acknowledgment === "pending" && revision !== null && <button type="button" disabled={busy || Boolean(pending)} onClick={() => setPending({ id: item.id, revision, action: "acknowledge" })}>{t.acknowledge}</button>}{item.acknowledgment === "acknowledged" && !item.completedAt && revision !== null && <button type="button" disabled={busy || Boolean(pending)} onClick={() => setPending({ id: item.id, revision, action: "complete" })}>{t.completeOwn}</button>}</li>)}</ul>}
    {cursor && state === "ready" && <button type="button" disabled={busy || Boolean(pending)} onClick={() => void load(scope, cursor)}>{t.more}</button>}
    {pending && !notice && <div><p>{pending.action === "complete" ? t.completeWarning : t.warning}</p><button type="button" disabled={busy} onClick={() => void acknowledge(pending)}>{pending.action === "complete" ? t.confirmComplete : t.confirm}</button><button type="button" disabled={busy} onClick={() => setPending(null)}>{t.back}</button></div>}
    {pending && (notice === "uncertain" || notice === "blocked" || notice === "completionUncertain" || notice === "completionBlocked") && <button type="button" disabled={busy} onClick={() => void acknowledge(pending)}>{t.retryAction}</button>}
  </section>;
}


