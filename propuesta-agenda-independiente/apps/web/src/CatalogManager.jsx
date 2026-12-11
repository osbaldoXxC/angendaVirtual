import React, { useEffect, useRef, useState } from "react";

const words = {
  "es-MX": { heading: "Catálogos", category: "Categorías", modality: "Modalidades", load: "Consultar catálogo", loading: "Consultando…", empty: "No hay entradas.", name: "Nombre", color: "Color admitido por el servidor", add: "Agregar", rename: "Renombrar", editColor: "Cambiar color", retire: "Retirar", restore: "Restaurar", retired: "Retirada", save: "Guardar", cancel: "Cancelar", confirm: "Confirmar", confirmRetire: "¿Retirar esta entrada?", success: "Operación completada. Consulta el catálogo actualizado.", error: "No se pudo completar la operación. Revisa el catálogo y los datos.", stale: "La entrada cambió o dejó de estar disponible. Consulta el catálogo de nuevo.", uncertain: "No se pudo confirmar el resultado. Consulta el catálogo antes de volver a intentar.", conflict: "El servidor rechazó la operación. Puede existir un nombre duplicado, un límite o una cita asociada.", close: "Cerrar catálogos" },
  "en-US": { heading: "Catalogs", category: "Categories", modality: "Modalities", load: "Load catalog", loading: "Loading…", empty: "There are no entries.", name: "Name", color: "Server-approved color", add: "Add", rename: "Rename", editColor: "Change color", retire: "Retire", restore: "Restore", retired: "Retired", save: "Save", cancel: "Cancel", confirm: "Confirm", confirmRetire: "Retire this entry?", success: "Operation completed. Load the updated catalog.", error: "The operation could not be completed. Check the catalog and your input.", stale: "The entry changed or is no longer available. Load the catalog again.", uncertain: "The result could not be confirmed. Load the catalog before trying again.", conflict: "The server rejected the operation. There may be a duplicate name, a limit, or an associated event.", close: "Close catalogs" },
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const csrf = /^[A-Za-z0-9_-]{43}$/;

export default function CatalogManager({ cache, calendarId, locale, onClose, onUnauthorized }) {
  const t = words[locale];
  const [kind, setKind] = useState("CATEGORY");
  const [entries, setEntries] = useState(null);
  const [token, setToken] = useState(null);
  const [state, setState] = useState("idle");
  const [name, setName] = useState("");
  const [color, setColor] = useState("");
  const [action, setAction] = useState(null);
  const [newName, setNewName] = useState("");
  const generation = useRef(0);
  const pending = useRef(false);
  const base = `/api/v1/calendars/${encodeURIComponent(calendarId)}/catalog/${kind}`;

  useEffect(() => {
    function discard() {
      generation.current += 1;
      setEntries(null); setToken(null); setAction(null); setName(""); setColor(""); setNewName(""); setState("uncertain");
    }
    function visibility() { if (document.visibilityState !== "visible") discard(); }
    window.addEventListener("blur", discard);
    document.addEventListener("visibilitychange", visibility);
    return () => { generation.current += 1; window.removeEventListener("blur", discard); document.removeEventListener("visibilitychange", visibility); };
  }, []);

  async function load() {
    if (pending.current) return;
    pending.current = true;
    const current = ++generation.current;
    setEntries(null); setToken(null); setAction(null); setState("loading");
    try {
      const response = await cache.get(`${base}?includeRetired=true`);
      if (current !== generation.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status !== 200) throw new Error();
      const proof = response.headers.get("X-Agenda-CSRF");
      const body = await response.json();
      if (current !== generation.current) return;
      if (!csrf.test(proof || "") || !Array.isArray(body.entries) || !body.entries.every((entry) => entry.kind === kind && uuid.test(entry.id) && typeof entry.name === "string" && Number.isSafeInteger(entry.revision) && entry.revision > 0 && (entry.retiredAt === null || typeof entry.retiredAt === "string"))) throw new Error();
      setEntries(body.entries); setToken(proof); setState("idle");
    } catch { if (current === generation.current) setState("error"); }
    finally { pending.current = false; }
  }

  async function mutate(mode, entry) {
    if (pending.current || !entries || !csrf.test(token || "")) return;
    const current = generation.current;
    const payload = mode === "add" ? (kind === "CATEGORY" ? { name: name.trim(), color: color.trim() } : { name: name.trim() }) : mode === "rename" ? { name: newName.trim() } : mode === "color" ? { color: color.trim() } : {};
    if ((mode === "add" || mode === "rename") && !payload.name) return;
    if (((mode === "add" && kind === "CATEGORY") || mode === "color") && !payload.color) return;
    const suffix = mode === "add" ? "" : `/${encodeURIComponent(entry.id)}${mode === "rename" ? "" : `/${mode}`}`;
    const headers = { "Content-Type": "application/json", "X-Agenda-CSRF": token };
    if (entry) headers["If-Match"] = `"${entry.revision}"`;
    cache.clear();
    pending.current = true; setState("loading");
    try {
      const response = await fetch(base + suffix, { method: mode === "rename" || mode === "color" ? "PATCH" : "POST", credentials: "include", cache: "no-store", headers, body: JSON.stringify(payload) });
      if (current !== generation.current) return;
      setEntries(null); setToken(null); setAction(null); setName(""); setColor(""); setNewName("");
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status === (mode === "add" ? 201 : 200)) setState("success");
      else if (response.status === 412 || response.status === 404) setState("stale");
      else if (response.status === 409) setState("conflict");
      else if (response.status >= 500) setState("uncertain");
      else setState("error");
    } catch { if (current === generation.current) { setEntries(null); setToken(null); setAction(null); setState("uncertain"); } }
    finally { pending.current = false; }
  }

  return <section aria-labelledby="catalog-heading">
    <h3 id="catalog-heading">{t.heading}</h3>
    <label>{t.heading} <select value={kind} disabled={state === "loading"} onChange={(e) => { generation.current += 1; cache.clear(); setKind(e.target.value); setEntries(null); setToken(null); setAction(null); setState("idle"); }}><option value="CATEGORY">{t.category}</option><option value="MODALITY">{t.modality}</option></select></label>{" "}
    <button type="button" disabled={state === "loading"} onClick={load}>{t.load}</button>{" "}
    <button type="button" disabled={state === "loading"} onClick={onClose}>{t.close}</button>
    <p role="status">{t[state] || ""}</p>
    {entries && <>
      {entries.length === 0 ? <p>{t.empty}</p> : <ul>{entries.map((entry) => <li key={entry.id}>{entry.name}{entry.color && ` (${entry.color})`}{entry.retiredAt && ` — ${t.retired}`} {entry.retiredAt === null && <button type="button" disabled={state === "loading"} onClick={() => { setAction({ mode: "rename", entry }); setNewName(entry.name); }} aria-label={`${t.rename}: ${entry.name}`}>{t.rename}</button>} {kind === "CATEGORY" && entry.retiredAt === null && <button type="button" disabled={state === "loading"} onClick={() => { setAction({ mode: "color", entry }); setColor(entry.color || ""); }} aria-label={`${t.editColor}: ${entry.name}`}>{t.editColor}</button>} {<button type="button" disabled={state === "loading"} onClick={() => setAction({ mode: entry.retiredAt === null ? "retire" : "restore", entry })} aria-label={`${entry.retiredAt === null ? t.retire : t.restore}: ${entry.name}`}>{entry.retiredAt === null ? t.retire : t.restore}</button>}</li>)}</ul>}
      {action ? <form onSubmit={(e) => { e.preventDefault(); mutate(action.mode, action.entry); }}>
        {action.mode === "rename" ? <label>{t.name} <input required value={newName} onChange={(e) => setNewName(e.target.value)} /></label> : action.mode === "color" ? <label>{t.color} <input required value={color} onChange={(e) => setColor(e.target.value)} /></label> : <p>{action.mode === "retire" ? t.confirmRetire : t.restore}: {action.entry.name}</p>}
        <button disabled={state === "loading"} type="submit">{action.mode === "rename" || action.mode === "color" ? t.save : t.confirm}</button>{" "}<button disabled={state === "loading"} type="button" onClick={() => setAction(null)}>{t.cancel}</button>
      </form> : <form onSubmit={(e) => { e.preventDefault(); mutate("add"); }}>
        <label>{t.name} <input required value={name} onChange={(e) => setName(e.target.value)} /></label>{" "}
        {kind === "CATEGORY" && <label>{t.color} <input required value={color} onChange={(e) => setColor(e.target.value)} /></label>}{" "}
        <button disabled={state === "loading"} type="submit">{t.add}</button>
      </form>}
    </>}
  </section>;
}
