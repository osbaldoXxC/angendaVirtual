import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  logoutSession,
  markLoginSucceeded,
  refreshSession,
  resendLogin,
  startLogin,
  verifyLogin,
} from "./auth-client.js";
import "./style.css";
import "./auth.css";

const messages = {
  "es-MX": {
    language: "Idioma",
    skipToContent: "Ir al contenido principal",
    title: "Agenda Virtual",
    heading: "Tu agenda, en un solo lugar",
    notice:
      "La agenda estará disponible cuando se complete la conexión segura.",
    english: "English",
    spanish: "Español",
    signIn: "Iniciar sesión",
    email: "Correo electrónico",
    password: "Contraseña",
    continue: "Continuar",
    code: "Código de verificación",
    codeHelp: "Introduce los ocho caracteres del código enviado a tu correo.",
    verify: "Verificar código",
    resend: "Reenviar código",
    sent: "Si corresponde, recibirás un código en tu correo.",
    denied:
      "No se pudo verificar el código. Revisa los datos e inténtalo de nuevo.",
    sessionLimit:
      "Es necesario gestionar una sesión existente antes de continuar.",
    selectSession: "Selecciona una sesión que deseas cerrar",
    selectionHelp:
      "Para iniciar esta sesión se cerrará la sesión seleccionada.",
    unnamedSession: "Dispositivo sin nombre",
    lastActivity: "Última actividad",
    confirmSession: "Cerrar la sesión seleccionada y continuar",
    unavailable:
      "No se pudo completar la solicitud. Inténtalo de nuevo más tarde.",
    verified:
      "Sesión iniciada. La agenda estará disponible cuando se complete la conexión segura.",
    renew: "Renovar sesión",
    renewed: "Sesión renovada.",
    logout: "Cerrar sesión",
    loggedOut: "Sesión cerrada.",
    sessionExpired: "La sesión ya no está disponible. Inicia sesión de nuevo.",
    sessionUncertain:
      "No se pudo confirmar el estado de la sesión. Inicia sesión de nuevo.",
    coordinationUnavailable:
      "Este navegador no permite coordinar la renovación entre pestañas.",
    logoutUnconfirmed: "No se pudo confirmar el cierre en el servidor.",
    back: "Volver",
  },
  "en-US": {
    language: "Language",
    skipToContent: "Skip to main content",
    title: "Virtual Agenda",
    heading: "Your schedule, in one place",
    notice:
      "Your schedule will be available when the secure connection is complete.",
    english: "English",
    spanish: "Español",
    signIn: "Sign in",
    email: "Email address",
    password: "Password",
    continue: "Continue",
    code: "Verification code",
    codeHelp: "Enter the eight-character code sent to your email.",
    verify: "Verify code",
    resend: "Resend code",
    sent: "If applicable, a code will be sent to your email.",
    denied: "The code could not be verified. Check your details and try again.",
    sessionLimit: "An existing session must be managed before continuing.",
    selectSession: "Choose a session to close",
    selectionHelp: "The selected session will be closed when you sign in.",
    unnamedSession: "Unnamed device",
    lastActivity: "Last activity",
    confirmSession: "Close the selected session and continue",
    unavailable: "The request could not be completed. Please try again later.",
    verified:
      "Signed in. Your schedule will be available when the secure connection is complete.",
    renew: "Refresh session",
    renewed: "Session refreshed.",
    logout: "Sign out",
    loggedOut: "Signed out.",
    sessionExpired: "Your session is no longer available. Sign in again.",
    sessionUncertain:
      "Your session status could not be confirmed. Sign in again.",
    coordinationUnavailable:
      "This browser cannot coordinate session refresh across tabs.",
    logoutUnconfirmed: "Sign-out could not be confirmed by the server.",
    back: "Back",
  },
};

function App() {
  const [locale, setLocale] = useState("es-MX");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState(null);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const [sessions, setSessions] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const firstSessionInput = useRef(null);
  const text = messages[locale];

  useEffect(() => {
    firstSessionInput.current?.focus();
  }, [sessions]);

  async function submitCredentials(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await startLogin(email, password);
      setPassword("");
      if (result.status === "challenge") {
        setProof(result.proof);
        setStatus("sent");
      } else {
        setStatus("unavailable");
      }
    } catch {
      setPassword("");
      setStatus("unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function submitCode(event) {
    event.preventDefault();
    if (busy || !proof) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await verifyLogin(
        proof,
        code.trim().toUpperCase(),
        undefined,
        sessions ? selectedSessionId : undefined,
      );
      setSessions(null);
      setSelectedSessionId("");
      if (result.status === "verified") {
        markLoginSucceeded();
        setProof(null);
        setCode("");
        setEmail("");
        setVerified(true);
      } else if (result.status === "selection-required") {
        setSessions(result.sessions);
      } else {
        setStatus(
          result.status === "session-limit" ? "sessionLimit" : result.status,
        );
      }
    } catch {
      setSessions(null);
      setSelectedSessionId("");
      setStatus("unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function resendCode() {
    if (busy || !proof) return;
    setBusy(true);
    setStatus(null);
    setSessions(null);
    setSelectedSessionId("");
    try {
      const result = await resendLogin(proof, crypto.randomUUID());
      setStatus(result.status === "sent" ? "sent" : "unavailable");
    } catch {
      setStatus("unavailable");
    } finally {
      setBusy(false);
    }
  }
  function resetLogin() {
    setProof(null);
    setCode("");
    setPassword("");
    setStatus(null);
    setSessions(null);
    setSelectedSessionId("");
  }
  async function renewSession() {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await refreshSession();
      if (result.status === "refreshed") setStatus("renewed");
      else if (result.status === "unauthorized") {
        setVerified(false);
        setStatus("sessionExpired");
      } else if (result.status === "uncertain") {
        setVerified(false);
        setStatus("sessionUncertain");
      } else if (result.status === "coordination-unavailable") {
        setStatus("coordinationUnavailable");
      } else setStatus("unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await logoutSession();
      setVerified(false);
      setStatus(
        result.status === "logged-out"
          ? "loggedOut"
          : result.status === "unauthorized"
            ? "sessionExpired"
            : "logoutUnconfirmed",
      );
    } finally {
      setBusy(false);
    }
  }
  function changeLanguage(event) {
    const next = event.target.value;
    setLocale(next);
    document.documentElement.lang = next;
    document.title = messages[next].title;
  }
  return (
    <div className="page">
      <a href="#main-content">{text.skipToContent}</a>
      <header>
        <span className="brand">{text.title}</span>
        <label>
          {text.language}
          <select value={locale} onChange={changeLanguage}>
            <option value="es-MX" lang="es-MX">
              {text.spanish}
            </option>
            <option value="en-US" lang="en-US">
              {text.english}
            </option>
          </select>
        </label>
      </header>
      <main id="main-content" tabIndex={-1}>
        <h1>{text.heading}</h1>
        {verified ? (
          <div className="auth-form">
            <p>{text.verified}</p>
            <div className="auth-actions">
              <button type="button" disabled={busy} onClick={renewSession}>
                {text.renew}
              </button>
              <button type="button" disabled={busy} onClick={signOut}>
                {text.logout}
              </button>
            </div>
            {status && <p role="status">{text[status]}</p>}
          </div>
        ) : proof ? (
          <form className="auth-form" onSubmit={submitCode}>
            <h2>{text.signIn}</h2>
            <label htmlFor="login-code">{text.code}</label>
            <p id="login-code-help">{text.codeHelp}</p>
            <input
              id="login-code"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              pattern="[A-HJ-NP-Za-hj-np-z2-9]{8}"
              maxLength={8}
              required
              disabled={busy}
              aria-describedby="login-code-help"
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                setSessions(null);
                setSelectedSessionId("");
              }}
            />
            {sessions && (
              <fieldset aria-describedby="session-selection-help">
                <legend>{text.selectSession}</legend>
                <p id="session-selection-help">{text.selectionHelp}</p>
                {sessions.map((session, index) => (
                  <label key={session.id}>
                    <input
                      ref={index === 0 ? firstSessionInput : null}
                      type="radio"
                      name="selected-session"
                      value={session.id}
                      checked={selectedSessionId === session.id}
                      disabled={busy}
                      onChange={(event) =>
                        setSelectedSessionId(event.target.value)
                      }
                      required
                    />
                    {session.deviceLabel || text.unnamedSession} —{" "}
                    {text.lastActivity}{" "}
                    {new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(session.lastActivityAt))}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="auth-actions">
              <button
                type="submit"
                disabled={busy || (sessions && !selectedSessionId)}
              >
                {sessions ? text.confirmSession : text.verify}
              </button>
              <button type="button" disabled={busy} onClick={resendCode}>
                {text.resend}
              </button>
              <button type="button" disabled={busy} onClick={resetLogin}>
                {text.back}
              </button>
            </div>
            {status && (
              <p role="status" aria-live="polite">
                {text[status]}
              </p>
            )}
          </form>
        ) : (
          <form className="auth-form" onSubmit={submitCredentials}>
            <h2>{text.signIn}</h2>
            <label htmlFor="login-email">{text.email}</label>
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <label htmlFor="login-password">{text.password}</label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button type="submit" disabled={busy}>
              {text.continue}
            </button>
            {status && (
              <p role="status" aria-live="polite">
                {text[status]}
              </p>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
