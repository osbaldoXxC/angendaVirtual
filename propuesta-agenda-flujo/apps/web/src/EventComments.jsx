import React, { useEffect, useState } from "react";

export default function EventComments({ calendarId, eventId, locale, onUnauthorized }) {
  const es = locale === "es-MX";
  const path = `/api/v1/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/comments`;
  const [page, setPage] = useState(1), [items, setItems] = useState(null), [token, setToken] = useState(null), [state, setState] = useState("loading"), [text, setText] = useState(""), [editing, setEditing] = useState(null), [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setItems(null); setToken(null); setState("loading");
    (async () => {
      try {
        const response = await fetch(`${path}?page=${page}`, { credentials: "include", cache: "no-store" });
        if (!active) return;
        if (response.status === 401) { onUnauthorized(); return; }
        if (!response.ok) throw new Error();
        const data = await response.json(); const proof = response.headers.get("X-Agenda-CSRF");
        if (!active) return;
        if (!/^[A-Za-z0-9_-]{43}$/.test(proof || "") || !Array.isArray(data.comments) || !data.comments.every(c => typeof c.id === "string" && typeof c.body === "string" && typeof c.isAuthor === "boolean" && Number.isSafeInteger(c.revision) && c.revision > 0)) throw new Error();
        setItems(data.comments); setToken(proof); setState("ready");
      } catch { if (active) setState("error"); }
    })();
    return () => { active = false; };
  }, [path, page, reload, onUnauthorized]);
  async function submit(mode, item) {
    if (!token || state === "loading" || (mode !== "delete" && !text.trim())) return;
    const headers = { "X-Agenda-CSRF": token };
    if (mode !== "delete") headers["Content-Type"] = "application/json";
    if (item) headers["If-Match"] = `"${item.revision}"`;
    setState("loading");
    try {
      const response = await fetch(path + (item ? `/${encodeURIComponent(item.id)}` : ""), { method: mode === "create" ? "POST" : mode === "edit" ? "PATCH" : "DELETE", credentials: "include", cache: "no-store", headers, ...(mode === "delete" ? {} : { body: JSON.stringify({ body: text }) }) });
      if (response.status === 401) { onUnauthorized(); return; }
      if (!response.ok) { setItems(null); setToken(null); setState(response.status === 412 ? "stale" : "error"); return; }
      setText(""); setEditing(null); setReload(n => n + 1);
    } catch { setItems(null); setToken(null); setState("error"); }
  }
  return <section aria-labelledby="comments-heading">
    <h4 id="comments-heading">{es ? "Comentarios" : "Comments"}</h4>
    <p>{es ? "Solo se muestran comentarios autorizados; algunos pueden no estar disponibles tras cambios de acceso." : "Only authorized comments are shown; some may be unavailable after access changes."}</p>
    <p role="status">{state === "loading" ? (es ? "Consultando…" : "Loading…") : state === "stale" ? (es ? "El comentario cambió. Vuelve a consultar." : "The comment changed. Reload it.") : state === "error" ? (es ? "No se pudieron consultar o guardar los comentarios." : "Comments could not be loaded or saved.") : ""}</p>
    {state === "error" || state === "stale" ? <button type="button" onClick={() => setReload(n => n + 1)}>{es ? "Volver a consultar" : "Reload"}</button> : null}
    {items && <><ul>{items.map(item => <li key={item.id}><p>{item.body}</p>{item.isAuthor && <><button type="button" disabled={state === "loading"} onClick={() => { setEditing(item); setText(item.body); }}>{es ? "Editar mi comentario" : "Edit my comment"}</button> <button type="button" disabled={state === "loading"} onClick={() => { if (window.confirm(es ? "¿Eliminar tu comentario?" : "Delete your comment?")) submit("delete", item); }}>{es ? "Eliminar mi comentario" : "Delete my comment"}</button></>}</li>)}</ul>
      <button type="button" disabled={page <= 1 || state === "loading"} onClick={() => { setEditing(null); setText(""); setPage(n => n - 1); }}>{es ? "Anterior" : "Previous"}</button> <span>{page}</span> <button type="button" disabled={items.length < 100 || state === "loading"} onClick={() => { setEditing(null); setText(""); setPage(n => n + 1); }}>{es ? "Siguiente" : "Next"}</button>
      <form onSubmit={e => { e.preventDefault(); submit(editing ? "edit" : "create", editing); }}><label>{editing ? (es ? "Editar comentario" : "Edit comment") : (es ? "Nuevo comentario" : "New comment")} <textarea required value={text} onChange={e => setText(e.target.value)} /></label> <button type="submit" disabled={state === "loading"}>{es ? "Guardar" : "Save"}</button> {editing && <button type="button" onClick={() => { setEditing(null); setText(""); }}>{es ? "Cancelar" : "Cancel"}</button>}</form></>}
  </section>;
}
