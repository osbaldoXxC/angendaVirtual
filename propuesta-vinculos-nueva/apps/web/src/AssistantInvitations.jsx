import React, { useState } from "react";

/** Session and CSRF are revalidated by the server for each operation. */
export default function AssistantInvitations({ language = "es-MX", onAccepted }) {
  const english = language === "en-US";
  const [email, setEmail] = useState("");
  const [invitation, setInvitation] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(path, payload) {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      const context = await fetch("/api/v1/calendar-contexts", { credentials: "include", cache: "no-store" });
      const csrf = context.headers.get("X-Agenda-CSRF");
      if (!context.ok || !/^[A-Za-z0-9_-]{43}$/.test(csrf || "")) throw new Error();
      const response = await fetch(`/api/v1/assistant-invitations${path}`, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Agenda-CSRF": csrf },
        body: JSON.stringify(payload),
      });
      if (path && response.status === 410) {
        setMessage(english ? "This invitation has expired. Ask for a new one." : "Esta invitación venció. Solicita una nueva.");
        return;
      }
      if (!response.ok) throw new Error();
      setMessage(path ? (english ? "Invitation accepted." : "Invitación aceptada.") : (english ? "Invitation requested." : "Invitación solicitada."));
      if (path) { setInvitation(""); onAccepted?.(); } else setEmail("");
    } catch {
      setMessage(english ? "The request could not be completed. Please try again." : "No se pudo completar la solicitud. Inténtalo de nuevo.");
    } finally { setPending(false); }
  }
  return <section aria-labelledby="assistant-invitations-title">
    <h2 id="assistant-invitations-title">{english ? "Assistant invitations" : "Invitaciones de asistentes"}</h2>
    <form onSubmit={(event) => { event.preventDefault(); void submit("", { email }); }}>
      <label>{english ? "Assistant email" : "Correo del asistente"}<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <button disabled={pending}>{english ? "Send invitation" : "Enviar invitación"}</button>
    </form>
    <form onSubmit={(event) => { event.preventDefault(); void submit("/accept", { token: invitation }); }}>
      <label>{english ? "Invitation token" : "Token de invitación"}<input autoComplete="off" required value={invitation} onChange={(event) => setInvitation(event.target.value)} /></label>
      <button disabled={pending}>{english ? "Accept invitation" : "Aceptar invitación"}</button>
    </form>
    <p role="status">{message}</p>
  </section>;
}
