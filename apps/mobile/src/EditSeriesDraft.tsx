import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Draft = { id: string; version: number; template: { title: string; reason: string; place: string }; rule: { interval: number } };
type Payload = { requestKey: string; baseVersion: number; template: Draft["template"]; rule: Draft["rule"] };

export function EditSeriesDraft({ locale, draft, session, onUnauthorized, onLockChange, onUpdated }: { locale: Locale; draft: Draft; session: ReturnType<typeof createMobileSession>; onUnauthorized(): void; onLockChange(value: boolean): void; onUpdated(): void }) {
  const es = locale === "es-MX", live = useRef(true), inFlight = useRef(false);
  const [open, setOpen] = useState(false), [title, setTitle] = useState(draft.template.title), [reason, setReason] = useState(draft.template.reason), [place, setPlace] = useState(draft.template.place), [interval, setInterval] = useState(String(draft.rule.interval));
  const [pending, setPending] = useState<Payload | null>(null), [sent, setSent] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  function prepare() {
    const n = Number(interval), clean = [title.trim(), reason.trim(), place.trim()];
    if (!clean.every(value => value.length > 0 && value.length <= 4096) || !/^[0-9]+$/.test(interval) || !Number.isInteger(n) || n < 1 || n > 10000 || !globalThis.crypto?.randomUUID) { setMessage(es ? "Revisa los campos y el intervalo." : "Check the fields and interval."); return; }
    setMessage(""); setPending({ requestKey: globalThis.crypto.randomUUID(), baseVersion: draft.version, template: { ...draft.template, title: clean[0], reason: clean[1], place: clean[2] }, rule: { ...draft.rule, interval: n } }); onLockChange(true);
  }
  async function save() {
    if (!pending || inFlight.current) return; inFlight.current = true; setBusy(true); setSent(true); setMessage("");
    try {
      const response = await session.write(`/api/v1/civil-series-drafts/${encodeURIComponent(draft.id)}/edit`, pending);
      if (!live.current) return;
      if (!response || response.status === 401) { onUnauthorized(); return; }
      if (response.ok) { const data = await response.json(); if (!live.current) return; if (data?.state !== "DRAFT" || data.version !== pending.baseVersion + 1) throw Error(); onLockChange(false); onUpdated(); return; }
      if ([400, 404, 409].includes(response.status)) { setPending(null); setSent(false); onLockChange(false); setOpen(false); setMessage(es ? "El borrador cambió o la solicitud no es válida. Vuelve a cargarlo." : "The draft changed or the request is invalid. Reload it."); return; }
      throw Error();
    } catch { if (live.current) setMessage(es ? "Resultado no confirmado. Reintenta la misma solicitud." : "Result unconfirmed. Retry the same request."); }
    finally { inFlight.current = false; if (live.current) setBusy(false); }
  }
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={action}><Text>{label}</Text></Pressable>;
  return <View style={{ gap: 8 }}><Text accessibilityRole="header">{es ? "Editar borrador" : "Edit draft"}</Text>{message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}{!open && button(es ? "Editar título, motivo, lugar o intervalo" : "Edit title, reason, place or interval", () => { setMessage(""); setOpen(true); })}{open && <><Text>{es ? "Los demás datos permanecen iguales. La serie seguirá inactiva." : "Other details remain unchanged. The series remains inactive."}</Text><Text>{es ? "Título" : "Title"}</Text><TextInput accessibilityLabel={es ? "Título" : "Title"} value={title} editable={!pending} maxLength={4096} onChangeText={setTitle} style={{ borderWidth: 1, padding: 8 }} /><Text>{es ? "Motivo" : "Reason"}</Text><TextInput accessibilityLabel={es ? "Motivo" : "Reason"} value={reason} editable={!pending} maxLength={4096} onChangeText={setReason} style={{ borderWidth: 1, padding: 8 }} /><Text>{es ? "Lugar" : "Place"}</Text><TextInput accessibilityLabel={es ? "Lugar" : "Place"} value={place} editable={!pending} maxLength={4096} onChangeText={setPlace} style={{ borderWidth: 1, padding: 8 }} /><Text>{es ? "Intervalo" : "Interval"}</Text><TextInput accessibilityLabel={es ? "Intervalo" : "Interval"} value={interval} editable={!pending} keyboardType="number-pad" onChangeText={setInterval} style={{ borderWidth: 1, padding: 8 }} />{!pending ? <>{button(es ? "Revisar cambios" : "Review changes", prepare)}{button(es ? "Cancelar" : "Cancel", () => setOpen(false))}</> : <><Text>{es ? "Confirma los cambios al borrador inactivo." : "Confirm changes to the inactive draft."}</Text>{button(sent ? (es ? "Reintentar" : "Retry") : (es ? "Guardar cambios" : "Save changes"), () => void save(), busy)}{!sent && button(es ? "Volver" : "Back", () => { setPending(null); onLockChange(false); }, busy)}</>}</>}</View>;
}
