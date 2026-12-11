import React, { useEffect, useRef, useState } from "react";

export default function RecoveryRegeneration({ locale, onUnauthorized }) {
  const es = locale === "es-MX";
  const [phase, setPhase] = useState("closed"), [password, setPassword] = useState(""), [code, setCode] = useState(""), [challenge, setChallenge] = useState(null), [proof, setProof] = useState(null), [codes, setCodes] = useState(null);
  const generation = useRef(0), pending = useRef(false);
  function reset() { generation.current++; setPassword(""); setCode(""); setChallenge(null); setProof(null); setCodes(null); setPhase("closed"); }
  useEffect(() => {
    const hide = () => reset();
    const visibility = () => { if (document.visibilityState !== "visible") hide(); };
    window.addEventListener("blur", hide); document.addEventListener("visibilitychange", visibility);
    return () => { generation.current++; window.removeEventListener("blur", hide); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  async function post(path, payload) {
    const csrf = await fetch("/api/v1/auth/csrf", { credentials: "include", cache: "no-store" });
    if (csrf.status === 401) { onUnauthorized(); throw new Error(); }
    if (!csrf.ok) throw new Error();
    const data = await csrf.json();
    if (!/^[A-Za-z0-9_-]{43}$/.test(data?.csrfToken || "")) throw new Error();
    return fetch(`/api/v1/auth/${path}`, { method: "POST", credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json", "X-Agenda-CSRF": data.csrfToken }, body: JSON.stringify(payload) });
  }
  async function run(action) {
    if (pending.current) return;
    pending.current = true; const current = generation.current; setPhase("loading");
    try {
      const path = action === "start" ? "recovery-reauth/start" : action === "verify" ? "recovery-reauth/verify" : action === "resend" ? "recovery-reauth/resend" : "recovery-codes/regenerate";
      const payload = action === "start" ? { password } : action === "verify" ? { challengeId: challenge, code } : action === "resend" ? { challengeId: challenge, requestId: crypto.randomUUID() } : { proof };
      const response = await post(path, payload);
      if (current !== generation.current) return;
      setPassword(""); setCode("");
      if (response.status === 401) { onUnauthorized(); return; }
      if (!response.ok) { setProof(null); setPhase(action === "regenerate" && response.status >= 500 ? "uncertain" : "error"); return; }
      if (action === "resend") { setPhase("code"); return; }
      const body = await response.json();
      if (current !== generation.current) return;
      if (action === "start" && typeof body.challengeId === "string") { setChallenge(body.challengeId); setPhase("code"); }
      else if (action === "verify" && /^[A-Za-z0-9_-]{43}$/.test(body.proof || "")) { setProof(body.proof); setPhase("confirm"); }
      else if (action === "regenerate" && Array.isArray(body.codes) && body.codes.length === 10 && body.codes.every(c => typeof c === "string" && /^[A-Za-z0-9_-]{32}$/.test(c)) && new Set(body.codes).size === 10) { setProof(null); setCodes(body.codes); setPhase("delivered"); }
      else { setProof(null); setPhase(action === "regenerate" ? "uncertain" : "error"); }
    } catch { if (current === generation.current) { setProof(null); setPassword(""); setCode(""); setPhase(action === "regenerate" ? "uncertain" : "error"); } }
    finally { pending.current = false; }
  }
  return <section aria-label={es ? "Regenerar códigos de recuperación" : "Regenerate recovery codes"}>
    {phase === "closed" && <button type="button" onClick={() => setPhase("password")}>{es ? "Regenerar códigos" : "Regenerate codes"}</button>}
    {phase === "password" && <form onSubmit={e => { e.preventDefault(); run("start"); }}><p>{es ? "Necesitas tu contraseña y un código enviado por correo." : "Your password and an emailed code are required."}</p><label>{es ? "Contraseña" : "Password"} <input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label> <button type="submit">{es ? "Continuar" : "Continue"}</button></form>}
    {phase === "code" && <form onSubmit={e => { e.preventDefault(); run("verify"); }}><label>{es ? "Código del correo" : "Email code"} <input required autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.toUpperCase())} /></label> <button type="submit">{es ? "Verificar" : "Verify"}</button> <button type="button" onClick={() => run("resend")}>{es ? "Solicitar reenvío" : "Request resend"}</button><p>{es ? "El reenvío está sujeto a límites y puede no enviarse." : "Resending is subject to limits and may not be sent."}</p></form>}
    {phase === "confirm" && <><p>{es ? "Al confirmar se invalidarán todos tus códigos anteriores. Los nuevos se mostrarán una sola vez." : "Confirming invalidates all previous codes. New codes are shown only once."}</p><button type="button" onClick={() => run("regenerate")}>{es ? "Confirmar regeneración" : "Confirm regeneration"}</button></>}
    {phase === "loading" && <p role="status">{es ? "Procesando…" : "Processing…"}</p>}
    {phase === "error" && <p role="status">{es ? "No se pudo completar. Vuelve a iniciar la operación." : "Could not complete. Start the operation again."}</p>}
    {phase === "uncertain" && <p role="status">{es ? "No se pudo confirmar el resultado. Los códigos anteriores podrían haber sido invalidados; inicia de nuevo para generar otro conjunto." : "The result could not be confirmed. Previous codes may have been invalidated; start again to generate another set."}</p>}
    {phase === "delivered" && codes && <><p>{es ? "Guarda estos códigos ahora. No volverán a mostrarse." : "Save these codes now. They will not be shown again."}</p><ul>{codes.map(c => <li key={c}><code>{c}</code></li>)}</ul></>}
    {phase !== "closed" && phase !== "loading" && <button type="button" onClick={reset}>{phase === "delivered" ? (es ? "Ya los guardé" : "I saved them") : (es ? "Cancelar" : "Cancel")}</button>}
  </section>;
}
