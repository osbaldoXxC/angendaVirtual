import RecoveryRegeneration from "./RecoveryRegeneration.jsx";
import React, { useEffect, useRef, useState } from "react";

const copy = {
  "es-MX": {
    title: "Códigos de recuperación", open: "Consultar códigos de recuperación",
    loading: "Consultando…", unavailable: "No se pudo consultar el estado. Inténtalo de nuevo.",
    ready: "Aún no has generado tus códigos de recuperación.",
    initialized: "Tus códigos ya fueron generados. No pueden mostrarse de nuevo.",
    prompt: "Genera diez códigos de un solo uso. Se mostrarán una sola vez; guárdalos en un lugar seguro antes de cerrar esta vista.",
    generate: "Generar códigos", confirm: "Confirmar generación", cancel: "Cancelar",
    delivered: "Guarda estos códigos ahora. No volverán a mostrarse.",
    dismiss: "Ya los guardé", lost: "No se pudo confirmar la entrega. Consulta el estado antes de volver a intentarlo; si ya se generaron, no se pueden recuperar desde esta pantalla.",
    refresh: "Consultar estado", close: "Cerrar", regeneration: "La regeneración todavía no está disponible."
  },
  "en-US": {
    title: "Recovery codes", open: "View recovery code status",
    loading: "Loading…", unavailable: "Could not check the status. Please try again.",
    ready: "You have not generated recovery codes yet.",
    initialized: "Your codes have already been generated. They cannot be displayed again.",
    prompt: "Generate ten single-use codes. They will be shown once; save them somewhere secure before closing this view.",
    generate: "Generate codes", confirm: "Confirm generation", cancel: "Cancel",
    delivered: "Save these codes now. They will not be shown again.",
    dismiss: "I saved them", lost: "Delivery could not be confirmed. Check the status before trying again; if codes were generated, this screen cannot recover them.",
    refresh: "Check status", close: "Close", regeneration: "Regeneration is not yet available."
  },
};
const root = "/api/v1/auth/recovery-codes";

export default function RecoveryCodes({ locale, onUnauthorized }) {
  const text = copy[locale];
  const [state, setState] = useState("closed");
  const [codes, setCodes] = useState(null);
  const generation = useRef(0);
  const pending = useRef(false);

  useEffect(() => {
    const discard = () => {
      generation.current += 1;
      setCodes(null);
      setState("closed");
    };
    const visibility = () => { if (document.visibilityState !== "visible") discard(); };
    window.addEventListener("blur", discard);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      generation.current += 1;
      window.removeEventListener("blur", discard);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  async function status() {
    if (pending.current) return;
    pending.current = true;
    const current = generation.current;
    setCodes(null);
    setState("loading");
    try {
      const response = await fetch(`${root}/status`, { credentials: "include", cache: "no-store" });
      if (current !== generation.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status !== 200) { setState("unavailable"); return; }
      const body = await response.json();
      if (current !== generation.current) return;
      setState(typeof body?.initialized === "boolean" ? (body.initialized ? "initialized" : "ready") : "unavailable");
    } catch {
      if (current === generation.current) setState("unavailable");
    } finally { pending.current = false; }
  }

  async function initialize() {
    if (pending.current || state !== "confirm") return;
    pending.current = true;
    const current = generation.current;
    setState("loading");
    try {
      const response = await fetch(`${root}/initialize`, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Agenda-CSRF": "1" }, body: "{}",
      });
      if (current !== generation.current) return;
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status === 409) { setState("initialized"); return; }
      if (response.status !== 201) { setState("lost"); return; }
      const body = await response.json();
      if (current !== generation.current) return;
      if (!Array.isArray(body?.codes) || body.codes.length !== 10 ||
          !body.codes.every((code) => typeof code === "string" && /^[A-Za-z0-9_-]{32}$/.test(code)) ||
          new Set(body.codes).size !== 10) { setState("lost"); return; }
      setCodes(body.codes);
      setState("delivered");
    } catch {
      if (current === generation.current) setState("lost");
    } finally { pending.current = false; }
  }

  function close() {
    generation.current += 1;
    setCodes(null);
    setState("closed");
  }

  return <section aria-labelledby="recovery-title">
    <h2 id="recovery-title">{text.title}</h2>
    {state === "closed" ? <button type="button" onClick={status}>{text.open}</button> : <>
      {state === "loading" && <p role="status">{text.loading}</p>}
      {state === "ready" && <><p>{text.ready}</p><button type="button" onClick={() => setState("confirm")}>{text.generate}</button></>}
      {state === "confirm" && <div role="group" aria-labelledby="recovery-confirm"><p id="recovery-confirm">{text.prompt}</p><button type="button" onClick={initialize}>{text.confirm}</button>{" "}<button type="button" onClick={() => setState("ready")}>{text.cancel}</button></div>}
      {state === "initialized" && <><p>{text.initialized}</p><RecoveryRegeneration locale={locale} onUnauthorized={onUnauthorized} /></>}
      {state === "delivered" && codes && <><p>{text.delivered}</p><ul>{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul><button type="button" onClick={close}>{text.dismiss}</button></>}
      {(state === "lost" || state === "unavailable") && <><p role="status">{text[state]}</p><button type="button" onClick={status}>{text.refresh}</button></>}
      {state !== "loading" && state !== "delivered" && <button type="button" onClick={close}>{text.close}</button>}
    </>}
  </section>;
}

