import React, { useEffect, useState } from "react";

export default function AssistantLinks({ locale, onRevoked }) {
  const english = locale === "en-US";
  const [links, setLinks] = useState(null);
  const [csrf, setCsrf] = useState("");
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function load() {
    const response = await fetch("/api/v1/assistant-links", { credentials: "include", cache: "no-store" });
    if (!response.ok) throw new Error();
    const body = await response.json();
    const proof = response.headers.get("X-Agenda-CSRF");
    if (!Array.isArray(body.links) || !/^[A-Za-z0-9_-]{43}$/.test(proof || "") ||
      !body.links.every((link) => typeof link.id === "string" && typeof link.email === "string" && Number.isSafeInteger(link.revision) && link.revision > 0)) throw new Error();
    setLinks(body.links); setCsrf(proof);
  }
  useEffect(() => { let active = true; load().catch(() => { if (active) setMessage(english ? "Unable to load assistants." : "No se pudieron cargar los asistentes."); }); return () => { active = false; }; }, [english]);
  async function revoke() {
    if (!selected || busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/v1/assistant-links/revoke", {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Agenda-CSRF": csrf },
        body: JSON.stringify({ linkId: selected.id, revision: selected.revision }),
      });
      if (!response.ok) throw new Error();
      setSelected(null); await load(); onRevoked?.();
      setMessage(english ? "Access revoked." : "Acceso revocado.");
    } catch { setMessage(english ? "Unable to revoke access. Refresh the list and try again." : "No se pudo revocar el acceso. Actualiza la lista e inténtalo de nuevo."); }
    finally { setBusy(false); }
  }
  return <section aria-labelledby="assistant-links-title">
    <h2 id="assistant-links-title">{english ? "Assistants" : "Asistentes"}</h2>
    <button type="button" disabled={busy} onClick={() => { void load().catch(() => setMessage(english ? "Unable to load assistants." : "No se pudieron cargar los asistentes.")); }}>{english ? "Refresh" : "Actualizar"}</button>
    {links && <ul>{links.map((link) => <li key={link.id}>{link.email} <button type="button" disabled={busy} onClick={() => setSelected(link)}>{english ? "Revoke access" : "Revocar acceso"}</button></li>)}</ul>}
    {selected && <div role="group" aria-label={english ? "Confirm revocation" : "Confirmar revocación"}>
      <p>{english ? `Revoke access for ${selected.email}? Pending tasks return to you.` : `¿Revocar el acceso de ${selected.email}? Las diligencias pendientes volverán a ti.`}</p>
      <button type="button" disabled={busy} onClick={() => { void revoke(); }}>{english ? "Confirm" : "Confirmar"}</button>
      <button type="button" disabled={busy} onClick={() => setSelected(null)}>{english ? "Cancel" : "Cancelar"}</button>
    </div>}
    <p role="status">{message}</p>
  </section>;
}
