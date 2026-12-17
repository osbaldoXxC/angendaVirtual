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
import { CivilAppointments } from "./CivilAppointments";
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
import "./agenda.css";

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
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState("");
  const [currentSession, setCurrentSession] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<keyof Messages | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [nluOpen, setNluOpen] = useState(false);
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
  const detailCache = useRef(
    new Map<string, { etag: string; body: Appointment }>(),
  );
  const detailEpoch = useRef(0);
  const detailRequest = useRef(0);

  const clearPrivate = useCallback(() => {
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
    setPassword("");
    setCode("");
    setChallenge(null);
    setSessions([]);
    setSelected("");
  }, []);
  const checkSession = useCallback(async () => {
    const turn = ++generation.current;
    clearPrivate();
    setBusy(false);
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
        generation.current++;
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

  const loadAppointments = useCallback(
    async (next?: string) => {
      const turn = generation.current;
      setListStatus("loading");
      if (!next) {
        setAppointments([]);
        setCursor(null);
        setCalendarId("");
      }
      try {
        const response = await listAppointments(next);
        if (turn !== generation.current) return;
        if (response.status === 401) {
          clearPrivate();
          setStage("login");
          setNotice("sessionExpired");
          return;
        }
        if (!response.ok) {
          setAppointments([]);
          setAppointment(null);
          setCalendarId("");
          setCursor(null);
          setListStatus("error");
          return;
        }
        const data = await response.json();
        if (turn !== generation.current) return;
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
        if (turn === generation.current) {
          setAppointments([]);
          setAppointment(null);
          setCalendarId("");
          setCursor(null);
          setListStatus("error");
        }
      }
    },
    [clearPrivate],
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
      const response = await post("/api/v1/auth/login", { email, password });
      setPassword("");
      if (turn !== generation.current) return;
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
    if (!challenge) return;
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
        clearPrivate();
        setBusy(false);
        setStage("login");
        setNotice("sessionExpired");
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
    const turn = ++generation.current;
    clearPrivate();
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
  return (
    <div className="agenda-app" data-theme={theme} lang={locale}>
      <header className="topbar">
        <div className="brand">
          <span aria-hidden="true" className="brand-mark">
            A
          </span>
          <span>{t.app}</span>
        </div>
        <div className="settings">
          <label>
            {t.language}
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
            >
              <option value="es-MX">Español</option>
              <option value="en-US">English</option>
            </select>
          </label>
          <label>
            {t.theme}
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
            <button type="button" onClick={signOut}>
              {t.signOut}
            </button>
          )}
        </div>
      </header>
      <main className={stage === "ready" ? "workspace" : "auth-layout"}>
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
            <p className="eyebrow">{t.app}</p>
            <h1 id="auth-title">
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
                <label>
                  {t.password}
                  <input
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                <button className="primary" disabled={busy}>
                  {busy ? t.signingIn : t.signIn}
                </button>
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
            <div className="workspace-heading">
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
              <div>
                {nluOpen ? (
                  <NluConversation
                    key={currentSession}
                    transport={nluTransport}
                    sessionKey={currentSession}
                    locale={locale}
                    onClose={() => setNluOpen(false)}
                    onUnauthorized={() => {
                      clearPrivate();
                      setStage("login");
                      setNotice("sessionExpired");
                    }}
                  />
                ) : (
                  <button type="button" onClick={() => setNluOpen(true)}>
                    {locale === "es-MX" ? "Abrir asistente" : "Open assistant"}
                  </button>
                )}
              </div>
            )}
            <CalendarViews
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
              onOpen={(id) => {
                setIdentifier(id);
                void find(null, id);
              }}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <section className="agenda-list" aria-labelledby="list-title">
              <h2 id="list-title" tabIndex={-1}>
                {t.listTitle}
              </h2>
              {listStatus === "loading" && <p role="status">{t.loadingList}</p>}
              {listStatus === "error" && (
                <>
                  <p role="alert">{t.listError}</p>
                  <button type="button" onClick={() => void loadAppointments()}>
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
                onClick={(event) => openEditor("create", event.currentTarget)}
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
                        <dt>{locale === "es-MX" ? "Modalidad" : "Modality"}</dt>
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
                    onUnauthorized={() => {
                      clearPrivate();
                      setStage("login");
                      setNotice("sessionExpired");
                    }}
                    onScopeLost={() => {
                      detailEpoch.current++;
                      detailCache.current.clear();
                      setBusy(false);
                      setAppointment(null);
                      setNotice("noAccess");
                    }}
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
                    onChanged={() => {
                      setAppointment(null);
                      void loadAppointments();
                    }}
                    onUnauthorized={() => {
                      clearPrivate();
                      setStage("login");
                      setNotice("sessionExpired");
                    }}
                  />
                )}
              {appointment && (
                <AppointmentRevisions
                  key={appointment.id}
                  locale={locale}
                  appointmentId={appointment.id}
                  onUnauthorized={() => {
                    clearPrivate();
                    setStage("login");
                    setNotice("sessionExpired");
                  }}
                />
              )}
              {remindersOpen && appointment && (
                <ReminderPanel
                  key={appointment.id}
                  locale={locale}
                  appointmentId={appointment.id}
                  revision={appointment.version}
                  onClose={() => setRemindersOpen(false)}
                  onUnauthorized={() => {
                    clearPrivate();
                    setStage("login");
                    setNotice("sessionExpired");
                  }}
                />
              )}
              {shareOpen && appointment && (
                <ShareAppointment
                  key={appointment.id}
                  locale={locale}
                  appointmentId={appointment.id}
                  version={appointment.version}
                  onClose={() => setShareOpen(false)}
                  onUnauthorized={() => {
                    clearPrivate();
                    setStage("login");
                    setNotice("sessionExpired");
                  }}
                  onChanged={() => {
                    setShareOpen(false);
                    setAppointment(null);
                    void loadAppointments();
                  }}
                />
              )}
              {privacyOpen && appointment && (
                <PrivatizeAppointment
                  key={appointment.id}
                  locale={locale}
                  appointmentId={appointment.id}
                  onClose={() => setPrivacyOpen(false)}
                  onUnauthorized={() => {
                    clearPrivate();
                    setStage("login");
                    setNotice("sessionExpired");
                  }}
                  onChanged={() => {
                    setPrivacyOpen(false);
                    setAppointment(null);
                    void loadAppointments();
                  }}
                />
              )}
              {assignOpen && appointment && (
                <AssignResponsible
                  locale={locale}
                  appointmentId={appointment.id}
                  baseVersion={appointment.version}
                  onClose={() => setAssignOpen(false)}
                  onUnauthorized={() => {
                    clearPrivate();
                    setStage("login");
                    setNotice("sessionExpired");
                  }}
                  onChanged={() => {
                    setAssignOpen(false);
                    setAppointment(null);
                    setNotice("assignmentComplete");
                    void loadAppointments();
                  }}
                />
              )}
              {editor && (
                <AppointmentEditor
                  key={editor}
                  locale={locale}
                  mode={editor}
                  calendarId={calendarId}
                  appointment={editor === "create" ? null : appointment}
                  onClose={() => setEditor(null)}
                  onUnauthorized={() => {
                    clearPrivate();
                    setStage("login");
                    setNotice("sessionExpired");
                  }}
                  onChanged={() => {
                    setAppointment(null);
                    void loadAppointments();
                  }}
                />
              )}
            </aside>
            <AppointmentSearch
              locale={locale}
              openDisabled={
                busy ||
                editor !== null ||
                assignOpen ||
                privacyOpen ||
                shareOpen ||
                remindersOpen
              }
              onOpenTimed={(id) => {
                setIdentifier(id);
                void find(null, id);
              }}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <DateRangeSearch
              locale={locale}
              openDisabled={
                busy ||
                editor !== null ||
                assignOpen ||
                privacyOpen ||
                shareOpen ||
                remindersOpen
              }
              onOpenTimed={(id) => {
                setIdentifier(id);
                void find(null, id);
              }}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <CustomModalities
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <Categories
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
              onChanged={() => {
                if (
                  !editor &&
                  !assignOpen &&
                  !privacyOpen &&
                  !shareOpen &&
                  !remindersOpen
                )
                  setAppointment(null);
                void loadAppointments();
              }}
            />
            <CivilAppointments
              locale={locale}
              calendarId={calendarId}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <NotificationInbox
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <ReminderPreferences
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <Collaboration
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <RecoveryCodes
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <SessionManager
              locale={locale}
              onRevocation={() => {
                setNluOpen(false);
                detailEpoch.current++;
                detailCache.current.clear();
                setBusy(false);
              }}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <Availability
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <SharedAgenda
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
            />
            <AssignmentPanel
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
              onChanged={() => {
                if (
                  !editor &&
                  !assignOpen &&
                  !privacyOpen &&
                  !shareOpen &&
                  !remindersOpen
                )
                  setAppointment(null);
                void loadAppointments();
              }}
            />
            <DeletedAppointments
              locale={locale}
              onUnauthorized={() => {
                clearPrivate();
                setStage("login");
                setNotice("sessionExpired");
              }}
              onChanged={() => void loadAppointments()}
            />
          </>
        )}
      </main>
    </div>
  );
}
