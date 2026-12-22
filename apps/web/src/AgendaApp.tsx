import { AriLogin, PasswordToggle } from "./AriLogin";
import { NluConversation, type NluTransport } from "./NluConversation";
import { Availability } from "./Availability";
import { CalendarViews } from "./CalendarViews";
import { AppointmentSearch } from "./AppointmentSearch";
import { DateRangeSearch } from "./DateRangeSearch";
import { Categories } from "./Categories";
import { CustomModalities } from "./CustomModalities";
import { RecoveryCodes } from "./RecoveryCodes";
import { NotificationInbox } from "./NotificationInbox";
import { ReminderPreferences } from "./ReminderPreferences";
import { ShareAppointment } from "./ShareAppointment";
import { CivilAppointments, type CivilPreset } from "./CivilAppointments";
import { ReminderPanel } from "./ReminderPanel";
import { AppointmentRevisions } from "./AppointmentRevisions";
import { HistoricalCorrection } from "./HistoricalCorrection";
import { PrivatizeAppointment } from "./PrivatizeAppointment";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  getConditionalAppointment,
  getWithSession,
  listAppointments,
  post,
} from "./http";
import { messages, type Locale, type Messages } from "./messages";
import {
  AppointmentEditor,
  type EditableAppointment,
} from "./AppointmentEditor";
import { editorMessages } from "./editor-messages";
import { Collaboration } from "./Collaboration";
import { SessionManager } from "./SessionManager";
import { DeletedAppointments } from "./DeletedAppointments";
import { AssignResponsible } from "./AssignResponsible";
import { assignmentMessages } from "./assignment-messages";
import { AssignmentPanel } from "./AssignmentPanel";
import { SharedAgenda } from "./SharedAgenda";
import { Comments } from "./Comments";
import { Registration } from "./Registration";
import {
  Glyph,
  AgendaLogo,
  WorkspaceNavigation,
  LocationLabel,
  PageHeading,
  type WorkspacePage,
  currentSection,
  navigateSection,
} from "./WorkspaceNavigation";
import "./agenda.css";
import "./calendar-design.css";
import "./appointment-form.css";
import "./assistant-design.css";
import "./workspace-design.css";

type Stage =
  | "checking"
  | "login"
  | "register"
  | "code"
  | "selection"
  | "ready"
  | "offline";
type Session = {
  id: string;
  deviceLabel: string | null;
  createdAt: string;
  lastActivityAt: string;
};
type Appointment = EditableAppointment & {
  cancelledAt: string | null;
  completedAt: string | null;
  completionRevision: number;
};
type Challenge = { challengeId: string; attemptToken: string };

export function AgendaApp({
  nluTransport,
}: { nluTransport?: NluTransport } = {}) {
  const [locale, setLocale] = useState<Locale>("es-MX");
  const [theme, setTheme] = useState<"auto" | "light" | "dark">("auto");
  const t: Messages = messages[locale];
  const [stage, setStage] = useState<Stage>("checking");
  const [email, setEmail] = useState("");
  const [visiblePassword, setVisiblePassword] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState("");
  const [currentSession, setCurrentSession] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<keyof Messages | null>(null);
  const authTitle = useRef<HTMLHeadingElement>(null);
  const previousStage = useRef(stage);
  useEffect(() => {
    const previous = previousStage.current;
    previousStage.current = stage;
    if (previous !== stage && previous !== "checking")
      authTitle.current?.focus();
  }, [stage]);
  const [page, setPage] = useState<WorkspacePage>(currentSection);
  const content = useRef<HTMLElement>(null);
  const [civilRevision, refreshCivil] = useState(0);
  const [civilDraft, setCivilDraft] = useState<CivilPreset | null>(null);
  const civilArea = useRef<HTMLDivElement>(null);
  const sharedArea = useRef<HTMLDivElement>(null);
  const searchArea = useRef<HTMLDivElement>(null);
  function go(next: WorkspacePage, target?: HTMLElement | null) {
    navigateSection(next);
    setPage(next);
    if (next === "assistant") setNluOpen(true);
    if (content.current)
      window.requestAnimationFrame(() => {
        const el = target ?? content.current;
        const group = el?.closest("details");
        if (group) group.open = true;
        el?.focus({ preventScroll: true });
        if (target) target.scrollIntoView({ block: "start" });
        else window.scrollTo(0, 0);
      });
  }
  const es = locale === "es-MX";
  const [assignOpen, setAssignOpen] = useState(false);
  const [nluOpen, setNluOpen] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.addEventListener) return;
    const restore = () => {
      const next = currentSection();
      setPage(next);
      if (next === "assistant") setNluOpen(true);
      content.current?.focus({ preventScroll: true });
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const [editor, setEditor] = useState<
    "create" | "edit" | "cancel" | "complete" | "delete" | null
  >(null);
  const editorTrigger = useRef<HTMLButtonElement | null>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const appointmentHeading = useRef<HTMLHeadingElement>(null);
  function openEditor(
    action: NonNullable<typeof editor>,
    trigger: HTMLButtonElement,
  ) {
    editorTrigger.current = trigger;
    setEditor(action);
  }
  useEffect(() => {
    if (!editor && editorTrigger.current) {
      const trigger = editorTrigger.current;
      editorTrigger.current = null;
      if (trigger.isConnected && !trigger.disabled) trigger.focus();
      else detailHeading.current?.focus();
    }
  }, [editor]);
  const [identifier, setIdentifier] = useState("");
  const [searchEpoch, setSearchEpoch] = useState(0);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  useEffect(() => {
    if (appointment && document.activeElement === detailHeading.current)
      appointmentHeading.current?.focus();
  }, [appointment]);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [calendarId, setCalendarId] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [listStatus, setListStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const generation = useRef(0);
  const [activeTurn, setActiveTurn] = useState(0);
  const listRequest = useRef(0);
  const detailCache = useRef(
    new Map<string, { etag: string; body: Appointment }>(),
  );
  const detailEpoch = useRef(0);
  const detailRequest = useRef(0);

  const clearPrivate = useCallback(() => {
    generation.current++;
    setPage(currentSection());
    setCivilDraft(null);
    setBusy(false);
    setNluOpen(false);
    detailEpoch.current++;
    detailCache.current.clear();
    setAppointments([]);
    setCalendarId("");
    setCursor(null);
    setListStatus("loading");
    setAppointment(null);
    setEditor(null);
    setAssignOpen(false);
    setPrivacyOpen(false);
    setShareOpen(false);
    setRemindersOpen(false);
    setIdentifier("");
    setCurrentSession("");
    setEmail("");
    setVisiblePassword(false);
    setPassword("");
    setCode("");
    setChallenge(null);
    setSessions([]);
    setSelected("");
  }, []);
  const checkSession = useCallback(async () => {
    clearPrivate();
    const turn = generation.current;
    setStage("checking");
    try {
      const response = await getWithSession("/api/v1/auth/sessions");
      if (turn !== generation.current || document.visibilityState !== "visible")
        return;
      if (response.status === 401) {
        setStage("login");
        return;
      }
      if (!response.ok) {
        setStage("offline");
        return;
      }
      const data: unknown = await response.json();
      if (turn !== generation.current || document.visibilityState !== "visible")
        return;
      if (
        !data ||
        typeof data !== "object" ||
        !("currentSessionId" in data) ||
        typeof data.currentSessionId !== "string"
      ) {
        setStage("offline");
        return;
      }
      setPage(currentSection());
      setNluOpen(currentSection() === "assistant");
      setActiveTurn(turn);
      setCurrentSession(data.currentSessionId);
      setNotice(null);
      setStage("ready");
    } catch {
      if (turn === generation.current) setStage("offline");
    }
  }, [clearPrivate]);
  useEffect(() => {
    void checkSession();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void checkSession();
      else {
        clearPrivate();
        setStage("checking");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      generation.current++;
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [checkSession, clearPrivate]);

  // Child operations can settle after revalidation, even for the same account.
  const expireSession = useCallback(() => {
    if (activeTurn !== generation.current) return;
    clearPrivate();
    setStage("login");
    setNotice("sessionExpired");
  }, [activeTurn, clearPrivate]);

  function forActiveSession<Args extends unknown[]>(
    action: (...args: Args) => void,
  ) {
    return (...args: Args) => {
      if (activeTurn === generation.current) action(...args);
    };
  }

  const loadAppointments = useCallback(
    async (next?: string) => {
      if (activeTurn !== generation.current) return;
      const request = ++listRequest.current;
      const current = () =>
        activeTurn === generation.current && request === listRequest.current;
      setListStatus("loading");
      if (!next) {
        setAppointments([]);
        setCursor(null);
        setCalendarId("");
      }
      try {
        const response = await listAppointments(next);
        if (response.status === 401) return expireSession();
        if (!current()) return;
        if (!response.ok) {
          setAppointments([]);
          setAppointment(null);
          setCalendarId("");
          setCursor(null);
          setListStatus("error");
          return;
        }
        const data = await response.json();
        if (!current()) return;
        if (
          !Array.isArray(data.items) ||
          typeof data.calendarId !== "string" ||
          !(data.nextCursor === null || typeof data.nextCursor === "string")
        ) {
          setAppointments([]);
          setAppointment(null);
          setCalendarId("");
          setCursor(null);
          setListStatus("error");
          return;
        }
        setCalendarId(data.calendarId);
        setCursor(data.nextCursor);
        setAppointments((old) => (next ? [...old, ...data.items] : data.items));
        setListStatus("ready");
      } catch {
        if (current()) {
          setAppointments([]);
          setAppointment(null);
          setCalendarId("");
          setCursor(null);
          setListStatus("error");
        }
      }
    },
    [activeTurn, expireSession],
  );
  useEffect(() => {
    if (stage === "ready") void loadAppointments();
  }, [stage, loadAppointments]);

  async function start(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    try {
      const response = await post("/api/v1/auth/login", {
        email,
        password,
        ...(stage === "selection" && selected
          ? { selectedSessionId: selected }
          : {}),
      });
      if (turn !== generation.current) return;
      setVisiblePassword(false);
      if (response.status === 409) {
        const data = await response.json().catch(() => null);
        if (turn !== generation.current) return;
        if (
          data?.status === "selection-required" &&
          Array.isArray(data.sessions)
        ) {
          setChallenge(null);
          setSessions(data.sessions);
          setStage("selection");
          return;
        }
      }
      setPassword("");
      if (response.status === 204) {
        await checkSession();
        return;
      }
      if (response.status !== 202) {
        setNotice("invalid");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.challengeId !== "string" ||
        typeof data.attemptToken !== "string"
      ) {
        setNotice("error");
        return;
      }
      setChallenge({
        challengeId: data.challengeId,
        attemptToken: data.attemptToken,
      });
      setStage("code");
    } catch {
      if (turn === generation.current) setNotice("offline");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  async function verify(event: FormEvent) {
    event.preventDefault();
    if (!challenge) {
      if (stage === "selection" && selected) await start(event);
      return;
    }
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    try {
      const response = await post("/api/v1/auth/login/verify", {
        ...challenge,
        code,
        ...(stage === "selection" && selected
          ? { selectedSessionId: selected }
          : {}),
      });
      if (turn !== generation.current) return;
      if (response.status === 409) {
        const body = await response.json().catch(() => null);
        if (turn !== generation.current) return;
        if (
          body?.status === "selection-required" &&
          Array.isArray(body.sessions)
        ) {
          setSessions(body.sessions);
          setStage("selection");
          return;
        }
      }
      if (response.status !== 204) {
        setNotice("invalid");
        return;
      }
      setCode("");
      setChallenge(null);
      await checkSession();
    } catch {
      if (turn === generation.current) setNotice("offline");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  async function resend() {
    if (!challenge) return;
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    try {
      const response = await post("/api/v1/auth/login/resend", {
        ...challenge,
        requestId: crypto.randomUUID(),
      });
      if (turn === generation.current)
        setNotice(response.status === 202 ? "resent" : "error");
    } catch {
      if (turn === generation.current) setNotice("offline");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  async function find(event: FormEvent | null, target = identifier) {
    event?.preventDefault();
    detailHeading.current?.focus();
    setAppointment(null);
    setNotice(null);
    setBusy(true);
    const turn = generation.current;
    const epoch = detailEpoch.current;
    const sessionId = currentSession;
    const requestId = ++detailRequest.current;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        target,
      ) ||
      !sessionId
    ) {
      detailCache.current.clear();
      setNotice("invalid");
      setBusy(false);
      return;
    }
    const key = sessionId + ":" + target.toLowerCase();
    const snapshot = detailCache.current.get(key);
    const current = () =>
      turn === generation.current &&
      epoch === detailEpoch.current &&
      requestId === detailRequest.current;
    try {
      let response = await getConditionalAppointment(
        `/api/v1/appointments/${target}`,
        snapshot?.etag,
      );
      if (!current()) return;
      if (response.status === 304 && !snapshot) {
        response = await getConditionalAppointment(
          `/api/v1/appointments/${target}`,
        );
        if (!current()) return;
      }
      if (response.status === 401) {
        expireSession();
        return;
      }
      if (response.status === 403 || response.status === 404) {
        detailCache.current.clear();
        setNotice("noAccess");
        return;
      }
      if (response.status === 304) {
        const tag = response.headers.get("ETag");
        if (!snapshot || tag !== snapshot.etag)
          throw Error("Invalid cache validator");
        setAppointment(structuredClone(snapshot.body));
        return;
      }
      if (!response.ok || response.status !== 200) {
        detailCache.current.clear();
        setNotice("error");
        return;
      }
      const data: Appointment = await response.json();
      if (!current()) return;
      if (
        !data ||
        data.id.toLowerCase() !== target.toLowerCase() ||
        typeof data.title !== "string" ||
        typeof data.startsAt !== "string" ||
        !Number.isFinite(Date.parse(data.startsAt)) ||
        !Number.isInteger(data.version)
      )
        throw Error("Invalid appointment");
      const etag = response.headers.get("ETag");
      detailCache.current.delete(key);
      if (etag && /^"[a-f0-9]{64}"$/.test(etag)) {
        detailCache.current.set(key, { etag, body: structuredClone(data) });
        while (detailCache.current.size > 20) {
          const first = detailCache.current.keys().next().value;
          if (first === undefined) break;
          detailCache.current.delete(first);
        }
      }
      setAppointment(data);
    } catch {
      if (current()) {
        detailCache.current.clear();
        setAppointment(null);
        setNotice("offline");
      }
    } finally {
      if (current()) setBusy(false);
    }
  }
  async function signOut() {
    navigateSection("agenda", true);
    clearPrivate();
    const turn = generation.current;
    setStage("login");
    setNotice(null);
    try {
      const response = await post("/api/v1/auth/logout", {});
      if (turn === generation.current && response.status !== 204)
        setNotice("signOutUnconfirmed");
    } catch {
      if (turn === generation.current) setNotice("signOutUnconfirmed");
    }
  }
  const preferences = (
    <div className="settings">
      <label>
        <Glyph name="language" />
        <span>{t.language}</span>
        <select
          value={locale}
          onChange={(e) => setLocale(e.target.value as Locale)}
        >
          <option value="es-MX">Español</option>
          <option value="en-US">English</option>
        </select>
      </label>
      <label>
        <Glyph name="theme" />
        <span>{t.theme}</span>
        <select
          value={theme}
          onChange={(e) => setTheme(e.target.value as typeof theme)}
        >
          <option value="auto">{t.system}</option>
          <option value="light">{t.light}</option>
          <option value="dark">{t.dark}</option>
        </select>
      </label>
      {stage === "ready" && (
        <button type="button" title={t.signOut} onClick={signOut}>
          <Glyph name="logout" />
          <span>{t.signOut}</span>
        </button>
      )}
    </div>
  );
  return (
    <div
      className="agenda-app"
      data-theme={theme}
      data-login={stage === "login" || undefined}
      data-ready={stage === "ready"}
      data-page={page}
      data-editing={editor !== null}
      data-civil={!!civilDraft}
      lang={locale}
    >
      {stage === "ready" && (
        <>
          <a className="av-skip" href="#av-main">
            {es ? "Ir al contenido" : "Skip to content"}
          </a>
          <WorkspaceNavigation
            page={page}
            locale={locale}
            go={go}
            shared={() => go("agenda", sharedArea.current)}
          />
        </>
      )}
      <header className="topbar">
        <div className="brand">
          <AgendaLogo />
        </div>
        {stage === "ready" && (
          <LocationLabel
            page={page}
            locale={locale}
            configure={() => go("settings")}
          />
        )}
        {(stage !== "ready" || page !== "settings") && preferences}
      </header>
      <main
        ref={content}
        id="av-main"
        tabIndex={-1}
        className={stage === "ready" ? "workspace" : "auth-layout"}
      >
        {stage === "login" && <AriLogin />}
        {stage === "checking" && <p role="status">{t.checking}</p>}
        {stage === "offline" && (
          <section className="auth-panel">
            <p role="alert">{t.offline}</p>
            <button type="button" onClick={() => void checkSession()}>
              {t.continue}
            </button>
            <button type="button" onClick={() => setStage("login")}>
              {locale === "es-MX" ? "Ver inicio de sesión" : "View sign-in"}
            </button>
          </section>
        )}
        {stage === "register" && (
          <Registration
            locale={locale}
            onBack={() => {
              clearPrivate();
              setStage("login");
            }}
          />
        )}
        {(stage === "login" || stage === "code" || stage === "selection") && (
          <section className="auth-panel" aria-labelledby="auth-title">
            {stage !== "login" && <p className="eyebrow">{t.app}</p>}
            <h1 id="auth-title" ref={authTitle} tabIndex={-1}>
              {stage === "login"
                ? t.welcome
                : stage === "code"
                  ? t.verification
                  : t.sessionsTitle}
            </h1>
            <p className="muted">
              {stage === "login"
                ? t.intro
                : stage === "code"
                  ? t.verificationHint
                  : t.sessionsHint}
            </p>
            {notice && (
              <p role="alert" className="notice">
                {t[notice]}
              </p>
            )}
            {stage === "login" ? (
              <form onSubmit={start}>
                <label>
                  {t.email}
                  <input
                    type="email"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <div className="ari-password">
                  <label>
                    {t.password}
                    <input
                      type={visiblePassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                  <PasswordToggle
                    locale={locale}
                    visible={visiblePassword}
                    onToggle={() => setVisiblePassword(!visiblePassword)}
                  />
                </div>
                <button className="primary" disabled={busy}>
                  {busy ? t.signingIn : t.signIn}
                </button>
                <p className="ari-register">
                  {locale === "es-MX" ? "¿No tienes cuenta?" : "New here?"}{" "}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      clearPrivate();
                      setNotice(null);
                      setStage("register");
                    }}
                  >
                    {locale === "es-MX" ? "Crear cuenta" : "Create account"}
                  </button>
                </p>
              </form>
            ) : (
              <form onSubmit={verify}>
                {stage === "code" ? (
                  <label>
                    {t.code}
                    <input
                      autoComplete="one-time-code"
                      required
                      pattern="[A-HJ-NP-Z2-9]{8}"
                      maxLength={8}
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                    />
                  </label>
                ) : (
                  <label>
                    {t.chooseSession}
                    <select
                      required
                      value={selected}
                      onChange={(e) => setSelected(e.target.value)}
                    >
                      <option value="">—</option>
                      {sessions.map((session) => (
                        <option key={session.id} value={session.id}>
                          {session.deviceLabel || t.sessionFallback} ·{" "}
                          {new Intl.DateTimeFormat(locale, {
                            dateStyle: "medium",
                            timeStyle: "short",
                            hour12: true,
                          }).format(new Date(session.lastActivityAt))}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  className="primary"
                  disabled={busy || (stage === "selection" && !selected)}
                >
                  {busy
                    ? t.verifying
                    : stage === "selection"
                      ? t.continue
                      : t.verify}
                </button>
                {stage === "code" && (
                  <button type="button" disabled={busy} onClick={resend}>
                    {t.resend}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    clearPrivate();
                    setNotice(null);
                    setStage("login");
                  }}
                >
                  {t.back}
                </button>
              </form>
            )}
          </section>
        )}
        {stage === "ready" && (
          <>
            {page !== "agenda" && page !== "assistant" && (
              <PageHeading page={page} locale={locale} />
            )}
            <div hidden={page !== "agenda"} className="workspace-heading">
              <div>
                <p className="eyebrow">{t.app}</p>
                <h1>{t.agenda}</h1>
                <nav className="agenda-shortcuts" aria-label={t.agenda}>
                  <a href="#calendar-title">{t.calendar}</a>
                  <a href="#list-title">{t.listTitle}</a>
                  <a href="#detail-title">{t.detail}</a>
                  {editor && (
                    <a href="#editor-title">
                      {locale === "es-MX"
                        ? "Volver al editor"
                        : "Back to editor"}
                    </a>
                  )}
                </nav>
              </div>
              <p className="muted">{t.sessionProtected}</p>
            </div>
            {nluTransport && currentSession && (
              <div
                className="av-assistant"
                hidden={page !== "assistant" && (nluOpen || page !== "agenda")}
              >
                {nluOpen ? (
                  <NluConversation
                    key={currentSession}
                    interaction="chat"
                    transport={nluTransport}
                    sessionKey={currentSession}
                    defaultZone={
                      Intl.DateTimeFormat().resolvedOptions().timeZone
                    }
                    locale={locale}
                    onApplied={forActiveSession(() => {
                      refreshCivil((revision) => revision + 1);
                      detailCache.current.clear();
                      if (
                        !editor &&
                        !assignOpen &&
                        !privacyOpen &&
                        !shareOpen &&
                        !remindersOpen
                      )
                        setAppointment(null);
                      void loadAppointments();
                    })}
                    onClose={forActiveSession(() => {
                      setNluOpen(false);
                      go("agenda");
                    })}
                    onUnauthorized={expireSession}
                  />
                ) : (
                  <button
                    className="av-skip"
                    type="button"
                    onClick={() => go("assistant")}
                  >
                    {locale === "es-MX" ? "Abrir asistente" : "Open assistant"}
                  </button>
                )}
              </div>
            )}
            {page === "assistant" && (!nluTransport || !currentSession) && (
              <section className="av-panel">
                <PageHeading page={page} locale={locale} />
                <p role="status">
                  {es
                    ? "El asistente no está disponible en esta sesión."
                    : "The assistant is unavailable in this session."}
                </p>
                <button type="button" onClick={() => go("agenda")}>
                  {t.agenda}
                </button>
              </section>
            )}
            {editor && page !== "agenda" && (
              <button
                type="button"
                className="av-resume"
                onClick={() =>
                  go(
                    "agenda",
                    civilDraft
                      ? civilArea.current
                      : document.getElementById("editor-title"),
                  )
                }
              >
                {es ? "Volver al borrador" : "Return to draft"}
              </button>
            )}
            <div hidden={page !== "agenda"} className="av-agenda">
              <CalendarViews
                civilRevision={civilRevision}
                onCreate={() => {
                  if (document.activeElement instanceof HTMLButtonElement)
                    openEditor("create", document.activeElement);
                  else setEditor("create");
                }}
                onSearch={() => go("agenda", searchArea.current)}
                locale={locale}
                appointments={appointments}
                partial={listStatus !== "ready" || !!cursor}
                disabled={
                  busy ||
                  editor !== null ||
                  assignOpen ||
                  privacyOpen ||
                  shareOpen ||
                  remindersOpen
                }
                onOpen={forActiveSession((id) => {
                  setIdentifier(id);
                  void find(null, id);
                })}
                onUnauthorized={expireSession}
              />
              <div className="av-secondary">
                <section className="agenda-list" aria-labelledby="list-title">
                  <h2 id="list-title" tabIndex={-1}>
                    {t.listTitle}
                  </h2>
                  {listStatus === "loading" && (
                    <p role="status">{t.loadingList}</p>
                  )}
                  {listStatus === "error" && (
                    <>
                      <p role="alert">{t.listError}</p>
                      <button
                        type="button"
                        onClick={() => void loadAppointments()}
                      >
                        {t.continue}
                      </button>
                    </>
                  )}
                  {listStatus === "ready" && appointments.length === 0 && (
                    <p>{t.noAppointments}</p>
                  )}
                  <ul>
                    {appointments.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          disabled={
                            editor !== null ||
                            assignOpen ||
                            privacyOpen ||
                            shareOpen ||
                            remindersOpen
                          }
                          onClick={() => {
                            setIdentifier(item.id);
                            void find(null, item.id);
                          }}
                        >
                          {item.title} ·{" "}
                          {new Intl.DateTimeFormat(locale, {
                            dateStyle: "medium",
                            timeStyle: "short",
                            hour12: true,
                          }).format(new Date(item.startsAt))}
                          {item.cancelledAt ? ` · ${t.cancelled}` : ""}
                          {item.completedAt ? ` · ${t.completed}` : ""}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {cursor && listStatus === "ready" && (
                    <button
                      type="button"
                      disabled={
                        editor !== null ||
                        assignOpen ||
                        privacyOpen ||
                        shareOpen ||
                        remindersOpen
                      }
                      onClick={() => void loadAppointments(cursor)}
                    >
                      {t.loadMore}
                    </button>
                  )}
                </section>
                <aside className="detail" aria-labelledby="detail-title">
                  <h2 id="detail-title" ref={detailHeading} tabIndex={-1}>
                    {t.detail}
                  </h2>
                  <button
                    className="primary"
                    type="button"
                    disabled={
                      editor !== null ||
                      assignOpen ||
                      privacyOpen ||
                      shareOpen ||
                      remindersOpen
                    }
                    onClick={(event) =>
                      openEditor("create", event.currentTarget)
                    }
                  >
                    {editorMessages[locale].create}
                  </button>
                  <form onSubmit={(event) => void find(event)}>
                    <label>
                      {t.identifier}
                      <input
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        required
                      />
                    </label>
                    <button
                      className="primary"
                      disabled={
                        busy ||
                        editor !== null ||
                        assignOpen ||
                        privacyOpen ||
                        shareOpen ||
                        remindersOpen
                      }
                    >
                      {busy ? t.searching : t.search}
                    </button>
                  </form>
                  {notice && (
                    <p role="alert" className="notice">
                      {t[notice]}
                    </p>
                  )}
                  {appointment && (
                    <article className="appointment">
                      <h3 ref={appointmentHeading} tabIndex={-1}>
                        {appointment.title}
                      </h3>
                      {appointment.cancelledAt && <p>{t.cancelled}</p>}
                      {appointment.completedAt && <p>{t.completed}</p>}
                      <dl>
                        <dt>{t.start}</dt>
                        <dd>
                          {new Intl.DateTimeFormat(locale, {
                            dateStyle: "medium",
                            timeStyle: "short",
                            hour12: true,
                          }).format(new Date(appointment.startsAt))}
                        </dd>
                        <dt>{t.end}</dt>
                        <dd>
                          {appointment.endsAt
                            ? new Intl.DateTimeFormat(locale, {
                                dateStyle: "medium",
                                timeStyle: "short",
                                hour12: true,
                              }).format(new Date(appointment.endsAt))
                            : t.noEnd}
                        </dd>
                        <dt>{t.reason}</dt>
                        <dd>{appointment.reason}</dd>
                        <dt>{t.place}</dt>
                        <dd>{appointment.place}</dd>
                        {appointment.customModalityName && (
                          <>
                            <dt>
                              {locale === "es-MX" ? "Modalidad" : "Modality"}
                            </dt>
                            <dd>{appointment.customModalityName}</dd>
                          </>
                        )}
                        {appointment.address && (
                          <>
                            <dt>{t.address}</dt>
                            <dd>{appointment.address}</dd>
                          </>
                        )}
                        {appointment.meetingLink && (
                          <>
                            <dt>
                              {locale === "es-MX"
                                ? "Enlace de reunión"
                                : "Meeting link"}
                            </dt>
                            <dd>{appointment.meetingLink}</dd>
                          </>
                        )}
                        {appointment.phoneNumber && (
                          <>
                            <dt>
                              {locale === "es-MX" ? "Teléfono" : "Phone number"}
                            </dt>
                            <dd>{appointment.phoneNumber}</dd>
                          </>
                        )}
                      </dl>
                      {!appointment.cancelledAt && !appointment.completedAt && (
                        <div className="appointment-actions">
                          <button
                            type="button"
                            disabled={
                              editor !== null ||
                              assignOpen ||
                              privacyOpen ||
                              shareOpen ||
                              remindersOpen
                            }
                            onClick={() => setRemindersOpen(true)}
                          >
                            {locale === "es-MX" ? "Recordatorios" : "Reminders"}
                          </button>
                          {appointment.visibility === "PRIVATE" && (
                            <button
                              type="button"
                              disabled={
                                editor !== null ||
                                assignOpen ||
                                privacyOpen ||
                                shareOpen ||
                                remindersOpen
                              }
                              onClick={() => setShareOpen(true)}
                            >
                              {locale === "es-MX"
                                ? "Compartir cita"
                                : "Share appointment"}
                            </button>
                          )}
                          {appointment.visibility === "SHARED" && (
                            <button
                              type="button"
                              disabled={
                                editor !== null ||
                                assignOpen ||
                                privacyOpen ||
                                shareOpen ||
                                remindersOpen
                              }
                              onClick={() => setPrivacyOpen(true)}
                            >
                              {locale === "es-MX"
                                ? "Hacer privada"
                                : "Make private"}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={
                              editor !== null ||
                              assignOpen ||
                              privacyOpen ||
                              shareOpen ||
                              remindersOpen
                            }
                            onClick={() => setAssignOpen(true)}
                          >
                            {assignmentMessages[locale].assign}
                          </button>
                          <button
                            type="button"
                            disabled={
                              editor !== null ||
                              assignOpen ||
                              privacyOpen ||
                              shareOpen ||
                              remindersOpen
                            }
                            onClick={(event) =>
                              openEditor("complete", event.currentTarget)
                            }
                          >
                            {editorMessages[locale].complete}
                          </button>
                          <button
                            type="button"
                            disabled={
                              editor !== null ||
                              assignOpen ||
                              privacyOpen ||
                              shareOpen ||
                              remindersOpen
                            }
                            onClick={(event) =>
                              openEditor("edit", event.currentTarget)
                            }
                          >
                            {editorMessages[locale].edit}
                          </button>
                          <button
                            type="button"
                            disabled={
                              editor !== null ||
                              assignOpen ||
                              privacyOpen ||
                              shareOpen ||
                              remindersOpen
                            }
                            onClick={(event) =>
                              openEditor("cancel", event.currentTarget)
                            }
                          >
                            {editorMessages[locale].cancel}
                          </button>
                          <button
                            type="button"
                            disabled={
                              editor !== null ||
                              assignOpen ||
                              privacyOpen ||
                              shareOpen ||
                              remindersOpen
                            }
                            onClick={(event) =>
                              openEditor("delete", event.currentTarget)
                            }
                          >
                            {editorMessages[locale].delete}
                          </button>
                        </div>
                      )}
                      <Comments
                        key={`${appointment.id}-${appointment.version}`}
                        locale={locale}
                        appointmentId={appointment.id}
                        appointmentVersion={appointment.version}
                        onUnauthorized={expireSession}
                        onScopeLost={forActiveSession(() => {
                          detailEpoch.current++;
                          detailCache.current.clear();
                          setBusy(false);
                          setAppointment(null);
                          setIdentifier("");
                          setSearchEpoch((current) => current + 1);
                          setEditor((action) =>
                            action === "create" ? action : null,
                          );
                          setRemindersOpen(false);
                          setShareOpen(false);
                          setAssignOpen(false);
                          setPrivacyOpen(false);
                          setNotice("noAccess");
                          detailHeading.current?.focus();
                          void loadAppointments();
                        })}
                      />
                    </article>
                  )}
                  {appointment &&
                    !appointment.cancelledAt &&
                    (appointment.completedAt ||
                      (appointment.endsAt &&
                        Date.parse(appointment.endsAt) < Date.now())) && (
                      <HistoricalCorrection
                        key={appointment.id}
                        locale={locale}
                        appointment={appointment}
                        onChanged={forActiveSession(() => {
                          setAppointment(null);
                          void loadAppointments();
                        })}
                        onUnauthorized={expireSession}
                      />
                    )}
                  {appointment && (
                    <AppointmentRevisions
                      key={appointment.id}
                      locale={locale}
                      appointmentId={appointment.id}
                      onUnauthorized={expireSession}
                    />
                  )}
                  {remindersOpen && appointment && (
                    <ReminderPanel
                      key={appointment.id}
                      locale={locale}
                      appointmentId={appointment.id}
                      revision={appointment.version}
                      onClose={forActiveSession(() => setRemindersOpen(false))}
                      onUnauthorized={expireSession}
                    />
                  )}
                  {shareOpen && appointment && (
                    <ShareAppointment
                      key={appointment.id}
                      locale={locale}
                      appointmentId={appointment.id}
                      version={appointment.version}
                      onClose={forActiveSession(() => setShareOpen(false))}
                      onUnauthorized={expireSession}
                      onChanged={forActiveSession(() => {
                        setShareOpen(false);
                        setAppointment(null);
                        void loadAppointments();
                      })}
                    />
                  )}
                  {privacyOpen && appointment && (
                    <PrivatizeAppointment
                      key={appointment.id}
                      locale={locale}
                      appointmentId={appointment.id}
                      onClose={forActiveSession(() => setPrivacyOpen(false))}
                      onUnauthorized={expireSession}
                      onChanged={forActiveSession(() => {
                        setPrivacyOpen(false);
                        setAppointment(null);
                        void loadAppointments();
                      })}
                    />
                  )}
                  {assignOpen && appointment && (
                    <AssignResponsible
                      locale={locale}
                      appointmentId={appointment.id}
                      baseVersion={appointment.version}
                      onClose={forActiveSession(() => setAssignOpen(false))}
                      onUnauthorized={expireSession}
                      onChanged={forActiveSession(() => {
                        setAssignOpen(false);
                        setAppointment(null);
                        setNotice("assignmentComplete");
                        void loadAppointments();
                      })}
                    />
                  )}
                  {editor && (
                    <AppointmentEditor
                      key={editor}
                      locale={locale}
                      mode={editor}
                      onBack={forActiveSession(() => setEditor(null))}
                      onCivil={(seed) => {
                        setCivilDraft(seed);
                        go("agenda", civilArea.current);
                      }}
                      onPeople={() => go("requests")}
                      calendarId={calendarId}
                      appointment={editor === "create" ? null : appointment}
                      onClose={forActiveSession(() => setEditor(null))}
                      onUnauthorized={expireSession}
                      onChanged={forActiveSession(() => {
                        setAppointment(null);
                        void loadAppointments();
                      })}
                    />
                  )}
                </aside>
              </div>
              <details className="av-disclosure">
                <summary>
                  {es
                    ? "Buscar, consultar disponibilidad y recuperar citas"
                    : "Search, check availability and restore appointments"}
                </summary>
                <div className="av-tools" ref={searchArea} tabIndex={-1}>
                  <AppointmentSearch
                    key={`text-${searchEpoch}`}
                    locale={locale}
                    openDisabled={
                      busy ||
                      editor !== null ||
                      assignOpen ||
                      privacyOpen ||
                      shareOpen ||
                      remindersOpen
                    }
                    onOpenTimed={forActiveSession((id) => {
                      setIdentifier(id);
                      void find(null, id);
                    })}
                    onUnauthorized={expireSession}
                  />
                  <DateRangeSearch
                    key={`range-${searchEpoch}`}
                    locale={locale}
                    openDisabled={
                      busy ||
                      editor !== null ||
                      assignOpen ||
                      privacyOpen ||
                      shareOpen ||
                      remindersOpen
                    }
                    onOpenTimed={forActiveSession((id) => {
                      setIdentifier(id);
                      void find(null, id);
                    })}
                    onUnauthorized={expireSession}
                  />
                  <Availability
                    locale={locale}
                    onUnauthorized={expireSession}
                  />
                  <DeletedAppointments
                    locale={locale}
                    onUnauthorized={expireSession}
                    onChanged={() => void loadAppointments()}
                  />
                </div>
              </details>
              <details className="av-disclosure av-civil">
                <summary>
                  {es
                    ? "Citas sin hora, de día completo y series"
                    : "Date-only, all-day and recurring appointments"}
                </summary>
                <div
                  tabIndex={-1}
                  className="av-tools av-civil"
                  ref={civilArea}
                >
                  <CivilAppointments
                    key={civilDraft ? "new" : "normal"}
                    onReturn={
                      civilDraft
                        ? forActiveSession((created: boolean) => {
                            const group = civilArea.current?.closest("details");
                            if (group) group.open = false;
                            setCivilDraft(null);
                            if (created) {
                              refreshCivil((revision) => revision + 1);
                              setEditor(null);
                              void loadAppointments();
                            } else
                              go(
                                "agenda",
                                document.getElementById("editor-title"),
                              );
                          })
                        : undefined
                    }
                    preset={civilDraft ?? undefined}
                    locale={locale}
                    calendarId={calendarId}
                    onUnauthorized={expireSession}
                  />
                </div>
              </details>
              <details className="av-disclosure">
                <summary>
                  {es ? "Agenda compartida" : "Shared calendar"}
                </summary>
                <div tabIndex={-1} className="av-tools" ref={sharedArea}>
                  <SharedAgenda
                    locale={locale}
                    onUnauthorized={expireSession}
                  />
                </div>
              </details>
            </div>
            {page === "alerts" && (
              <div className="av-tools av-alerts">
                <NotificationInbox
                  active
                  locale={locale}
                  onUnauthorized={expireSession}
                />
              </div>
            )}
            <div
              hidden={page !== "settings"}
              className="av-tools av-configuration"
            >
              {page === "settings" && (
                <ReminderPreferences
                  active
                  locale={locale}
                  onUnauthorized={expireSession}
                />
              )}
              <section>
                <h2>
                  {es ? "Apariencia e idioma" : "Appearance and language"}
                </h2>
                {page === "settings" && preferences}
              </section>
              <section>
                <h2>{es ? "Zona horaria" : "Time zone"}</h2>
                <p>
                  {Intl.DateTimeFormat()
                    .resolvedOptions()
                    .timeZone.replaceAll("_", " ")}
                </p>
              </section>
              <CustomModalities
                locale={locale}
                onUnauthorized={expireSession}
              />
              <Categories
                locale={locale}
                onUnauthorized={expireSession}
                onChanged={forActiveSession(() => {
                  if (
                    !editor &&
                    !assignOpen &&
                    !privacyOpen &&
                    !shareOpen &&
                    !remindersOpen
                  )
                    setAppointment(null);
                  void loadAppointments();
                })}
              />
              <RecoveryCodes locale={locale} onUnauthorized={expireSession} />
            </div>
            <div
              className="av-tools av-profile"
              hidden={page !== "settings" && page !== "agenda"}
            >
              <SessionManager
                locale={locale}
                onRevocation={forActiveSession(() => {
                  setNluOpen(false);
                  navigateSection("agenda", true);
                  setPage("agenda");
                  detailEpoch.current++;
                  detailCache.current.clear();
                  setBusy(false);
                })}
                onUnauthorized={expireSession}
              />
            </div>
            <div className="av-tools av-requests" hidden={page !== "requests"}>
              {page === "requests" && (
                <Collaboration
                  active
                  locale={locale}
                  onUnauthorized={expireSession}
                />
              )}
              <AssignmentPanel
                locale={locale}
                onUnauthorized={expireSession}
                onChanged={forActiveSession(() => {
                  if (
                    !editor &&
                    !assignOpen &&
                    !privacyOpen &&
                    !shareOpen &&
                    !remindersOpen
                  )
                    setAppointment(null);
                  void loadAppointments();
                })}
              />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
