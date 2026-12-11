import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import AgendaView from "./AgendaView.jsx";
import RecoveryCodes from "./RecoveryCodes.jsx";
import Registration from "./Registration.jsx";
import AssistantInvitations from "./AssistantInvitations.jsx";
import AssistantLinks from "./AssistantLinks.jsx";
import {
  clearLocalSession,
  listSessions,
  logoutSession,
  markLoginSucceeded,
  refreshSession,
  resendLogin,
  revokeSession,
  startLogin,
  verifyLogin,
} from "./auth-client.js";
import "./style.css";
import "./auth.css";
import "./theme.css";

const messages = {
  "es-MX": {
    language: "Idioma",
    theme: "Tema",
    themeAuto: "Automático",
    themeLight: "Claro",
    themeDark: "Oscuro",
    skipToContent: "Ir al contenido principal",
    title: "Agenda Virtual",
    heading: "Tu agenda, en un solo lugar",
    notice:
      "La agenda estará disponible cuando se complete la conexión segura.",
    english: "English",
    spanish: "Español",
    signIn: "Iniciar sesión",
    register: "Crear cuenta",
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
    verified: "Sesión iniciada.",
    restoreSession: "Recuperar sesión existente",
    restoreHelp: "Si ya iniciaste sesión en este navegador, puedes volver a abrirla.",
    renew: "Renovar sesión",
    renewed: "Sesión renovada.",
    logout: "Cerrar sesión",
    loggedOut: "Sesión cerrada.",
    sessionExpired: "La sesión ya no está disponible. Inicia sesión de nuevo.",
    sessionUncertain:
      "No se pudo confirmar el estado de la sesión. Inicia sesión de nuevo.",
    loginUncertain:
      "No se pudo confirmar el inicio de sesión. Vuelve a iniciar el proceso.",
    coordinationUnavailable:
      "Este navegador no permite coordinar la renovación entre pestañas.",
    logoutUnconfirmed: "No se pudo confirmar el cierre en el servidor; la sesión podría seguir activa.",
    offline: "No hay conexión. Vuelve a conectarte para consultar tu agenda.",
    reconnected: "Se interrumpió la conexión. Si estabas guardando, consulta el resultado antes de volver a intentarlo.",
    manageSessions: "Administrar sesiones",
    sessionsHeading: "Sesiones activas",
    noSessions: "No hay sesiones activas disponibles.",
    closeSession: "Cerrar esta sesión",
    confirmCloseSession: "¿Cerrar la sesión seleccionada?",
    confirmClose: "Confirmar cierre",
    cancel: "Cancelar",
    sessionClosed: "La sesión seleccionada se cerró.",
    sessionNotFound: "La sesión seleccionada ya no está disponible.",
    back: "Volver",
  },
  "en-US": {
    language: "Language",
    theme: "Theme",
    themeAuto: "System",
    themeLight: "Light",
    themeDark: "Dark",
    skipToContent: "Skip to main content",
    title: "Virtual Agenda",
    heading: "Your schedule, in one place",
    notice:
      "Your schedule will be available when the secure connection is complete.",
    english: "English",
    spanish: "Español",
    signIn: "Sign in",
    register: "Create account",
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
    verified: "Signed in.",
    restoreSession: "Restore existing session",
    restoreHelp: "If you already signed in on this browser, you can reopen your session.",
    renew: "Refresh session",
    renewed: "Session refreshed.",
    logout: "Sign out",
    loggedOut: "Signed out.",
    sessionExpired: "Your session is no longer available. Sign in again.",
    sessionUncertain:
      "Your session status could not be confirmed. Sign in again.",
    loginUncertain:
      "Sign-in could not be confirmed. Start the sign-in process again.",
    coordinationUnavailable:
      "This browser cannot coordinate session refresh across tabs.",
    logoutUnconfirmed: "Sign-out could not be confirmed; the server session may still be active.",
    offline: "You are offline. Reconnect to view your schedule.",
    reconnected: "The connection was interrupted. If you were saving, check the result before trying again.",
    manageSessions: "Manage sessions",
    sessionsHeading: "Active sessions",
    noSessions: "No active sessions are available.",
    closeSession: "Close this session",
    confirmCloseSession: "Close the selected session?",
    confirmClose: "Confirm sign-out",
    cancel: "Cancel",
    sessionClosed: "The selected session was closed.",
    sessionNotFound: "The selected session is no longer available.",
    back: "Back",
  },
};

function App() {
  const [agendaGeneration, setAgendaGeneration] = useState(0);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [locale, setLocale] = useState("es-MX");
  const [theme, setTheme] = useState("auto");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState(null);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [connectionInterrupted, setConnectionInterrupted] = useState(false);
  const [sessions, setSessions] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [activeSessions, setActiveSessions] = useState(null);
  const [sessionToClose, setSessionToClose] = useState(null);
  const firstSessionInput = useRef(null);
  const confirmSessionClose = useRef(null);
  const sessionCloseTrigger = useRef(null);
  const activeSessionsTitle = useRef(null);
  const sessionListGeneration = useRef(0);
  const text = messages[locale];

  useEffect(() => {
    firstSessionInput.current?.focus();
  }, [sessions]);

  useEffect(() => {
    confirmSessionClose.current?.focus();
  }, [sessionToClose]);

  useEffect(() => {
    function discardSessionList() {
      sessionListGeneration.current += 1;
      setActiveSessions(null);
      setSessionToClose(null);
    }
    function onVisibilityChange() {
      if (document.visibilityState !== "visible") discardSessionList();
    }
    window.addEventListener("blur", discardSessionList);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("blur", discardSessionList);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    function updateConnection() {
      const connected = navigator.onLine;
      setOnline(connected);
      if (!connected) {
        setConnectionInterrupted(true);
        sessionListGeneration.current += 1;
        setActiveSessions(null);
        setSessionToClose(null);
      }
    }
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);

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
        setActiveSessions(null);
        setSessionToClose(null);
        setVerified(true);
      } else if (result.status === "selection-required") {
        setSessions(result.sessions);
      } else if (result.status === "uncertain") {
        clearLocalSession();
        setProof(null);
        setCode("");
        setStatus("loginUncertain");
      } else {
        setStatus(
          result.status === "session-limit" ? "sessionLimit" : result.status,
        );
      }
    } catch {
      setSessions(null);
      setSelectedSessionId("");
      clearLocalSession();
      setProof(null);
      setCode("");
      setStatus("loginUncertain");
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
  async function restoreSession() {
    if (busy || !online) return;
    setBusy(true);
    setStatus(null);
    setPassword("");
    try {
      const result = await refreshSession();
      if (result.status === "refreshed") {
        setEmail("");
        setActiveSessions(null);
        setSessionToClose(null);
        setVerified(true);
        setStatus("renewed");
      } else if (result.status === "unauthorized") {
        clearLocalSession();
        setStatus("sessionExpired");
      } else if (result.status === "uncertain") {
        clearLocalSession();
        setStatus("sessionUncertain");
      } else if (result.status === "coordination-unavailable") {
        setStatus("coordinationUnavailable");
      } else {
        setStatus("unavailable");
      }
    } catch {
      clearLocalSession();
      setStatus("sessionUncertain");
    } finally {
      setBusy(false);
    }
  }
  async function renewSession() {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await refreshSession();
      if (result.status === "refreshed") setStatus("renewed");
      else if (result.status === "unauthorized") {
        clearLocalSession();
        setVerified(false);
        setActiveSessions(null);
        setSessionToClose(null);
        setStatus("sessionExpired");
      } else if (result.status === "uncertain") {
        clearLocalSession();
        setVerified(false);
        setActiveSessions(null);
        setSessionToClose(null);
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
    setVerified(false);
    setActiveSessions(null);
    setSessionToClose(null);
    sessionListGeneration.current += 1;
    try {
      const result = await logoutSession();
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
  async function showSessions() {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    setSessionToClose(null);
    const generation = sessionListGeneration.current;
    try {
      let result = await listSessions();
      if (generation !== sessionListGeneration.current) {
        if (result.status === "unauthorized") {
          clearLocalSession();
          setVerified(false);
          setStatus("sessionExpired");
        }
        return;
      }
      if (result.status === "unauthorized") {
        const renewal = await refreshSession();
        if (renewal.status === "uncertain") {
          clearLocalSession();
          setVerified(false);
          setActiveSessions(null);
          setStatus("sessionUncertain");
          return;
        }
        if (renewal.status === "unauthorized") {
          clearLocalSession();
          setVerified(false);
          setActiveSessions(null);
          setStatus("sessionExpired");
          return;
        }
        if (generation !== sessionListGeneration.current) return;
        if (renewal.status === "refreshed") result = await listSessions();
        else if (renewal.status === "coordination-unavailable") {
          setActiveSessions(null);
          setStatus("coordinationUnavailable");
          return;
        } else {
          setActiveSessions(null);
          setStatus("unavailable");
          return;
        }
      }
      if (generation !== sessionListGeneration.current) {
        if (result.status === "unauthorized") {
          clearLocalSession();
          setVerified(false);
          setStatus("sessionExpired");
        }
        return;
      }
      if (result.status === "ok") setActiveSessions(result.sessions);
      else if (result.status === "unauthorized") {
        clearLocalSession();
        setVerified(false);
        setActiveSessions(null);
        setStatus("sessionExpired");
      } else {
        setActiveSessions(null);
        setStatus("unavailable");
      }
    } finally {
      setBusy(false);
    }
  }
  async function closeSelectedSession() {
    if (busy || !sessionToClose) return;
    setBusy(true);
    setStatus(null);
    const generation = sessionListGeneration.current;
    try {
      const result = await revokeSession(sessionToClose.id);
      setSessionToClose(null);
      if (result.status === "revoked") {
        if (generation === sessionListGeneration.current)
          setActiveSessions(result.sessions);
        setStatus("sessionClosed");
        activeSessionsTitle.current?.focus();
      } else if (
        result.status === "unauthorized" ||
        result.status === "actor-unavailable"
      ) {
        clearLocalSession();
        setVerified(false);
        setActiveSessions(null);
        setStatus("sessionExpired");
      } else if (result.status === "uncertain") {
        clearLocalSession();
        setVerified(false);
        setActiveSessions(null);
        setStatus("sessionUncertain");
      } else {
        setActiveSessions(null);
        setStatus(
          result.status === "not-found" ? "sessionNotFound" : "unavailable",
        );
      }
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
    <div className="page" data-theme={theme}>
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
        <label>
          {text.theme}
          <select
            value={theme}
            onChange={(event) => setTheme(event.target.value)}
          >
            <option value="auto">{text.themeAuto}</option>
            <option value="light">{text.themeLight}</option>
            <option value="dark">{text.themeDark}</option>
          </select>
        </label>
      </header>
      <main id="main-content" tabIndex={-1}>
        <h1>{text.heading}</h1>
        {verified ? (
          <div className="auth-form">
            <p>{text.verified}</p>
            <div className="auth-actions">
              <button type="button" disabled={busy || !online} onClick={renewSession}>
                {text.renew}
              </button>
              <button type="button" disabled={busy || !online} onClick={showSessions}>
                {text.manageSessions}
              </button>
              <button type="button" disabled={busy} onClick={signOut}>
                {text.logout}
              </button>
            </div>
            {!online && <p role="status">{text.offline}</p>}
            {online && connectionInterrupted && <p role="status">{text.reconnected}</p>}
            {online && <><RecoveryCodes locale={locale} onUnauthorized={() => {
              clearLocalSession();
              setVerified(false);
              setActiveSessions(null);
              setSessionToClose(null);
              setStatus("sessionExpired");
            }} />
            <AssistantInvitations language={locale} onAccepted={() => setAgendaGeneration((value) => value + 1)} />
            <AssistantLinks locale={locale} onRevoked={() => setAgendaGeneration((value) => value + 1)} />
            <AgendaView key={agendaGeneration} locale={locale} onUnauthorized={() => {
              clearLocalSession();
              setVerified(false);
              setActiveSessions(null);
              setSessionToClose(null);
              setStatus("sessionExpired");
            }} /></>}
            {activeSessions && (
              <section aria-labelledby="active-sessions-title">
                <h2
                  id="active-sessions-title"
                  ref={activeSessionsTitle}
                  tabIndex={-1}
                >
                  {text.sessionsHeading}
                </h2>
                {activeSessions.length === 0 ? (
                  <p>{text.noSessions}</p>
                ) : (
                  <ul>
                    {activeSessions.map((session) => (
                      <li key={session.id}>
                        {session.deviceLabel || text.unnamedSession} —{" "}
                        {text.lastActivity}{" "}
                        {new Intl.DateTimeFormat(locale, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        }).format(new Date(session.lastActivityAt))}{" "}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={(event) => {
                            sessionCloseTrigger.current = event.currentTarget;
                            setSessionToClose(session);
                          }}
                          aria-label={`${text.closeSession}: ${session.deviceLabel || text.unnamedSession}, ${text.lastActivity} ${new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(session.lastActivityAt))}`}
                        >
                          {text.closeSession}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {sessionToClose && (
                  <div role="group" aria-labelledby="confirm-session-close">
                    <p id="confirm-session-close">
                      {text.confirmCloseSession}{" "}
                      {sessionToClose.deviceLabel || text.unnamedSession}
                    </p>
                    <button
                      ref={confirmSessionClose}
                      type="button"
                      disabled={busy}
                      onClick={closeSelectedSession}
                    >
                      {text.confirmClose}
                    </button>{" "}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        sessionCloseTrigger.current?.focus();
                        setSessionToClose(null);
                      }}
                    >
                      {text.cancel}
                    </button>
                  </div>
                )}
              </section>
            )}
            {status && <p role="status">{text[status]}</p>}
          </div>
        ) : registrationOpen ? (
          <Registration locale={locale} onClose={() => { setRegistrationOpen(false); setStatus(null); }} />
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
            <button type="button" disabled={busy || !online} onClick={() => { setPassword(""); setStatus(null); setRegistrationOpen(true); }}>{text.register}</button>
            <p id="restore-session-help">{text.restoreHelp}</p>
            <button type="button" disabled={busy || !online} onClick={restoreSession} aria-describedby="restore-session-help">
              {text.restoreSession}
            </button>
            {!online && <p role="status">{text.offline}</p>}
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
