import { forgetCalendar, unlockCalendar } from "./agenda-cache";
import {
  beginInitialData,
  cancelInitialData,
  initialDataReady,
} from "./preload-data";
import { PasswordReset } from "./PasswordReset";
import { UserProfile } from "./UserProfile";
import { ViewPositionContext, type ViewPosition } from "./view-position";
import { Collaboration, NotificationInbox, SharedAgenda } from "./sections";
import { readTheme, saveTheme, type ThemePreference } from "./theme-preference";
import { LoadingSkeleton, ShowSkeletons } from "./LoadingSkeleton";
import { ConnectionPanel } from "./ConnectionPanel";
import { AriLogin, LoginIcon, PasswordToggle } from "./AriLogin";
import { NluConversation, type NluTransport } from "./NluConversation";
import { Availability } from "./Availability";
import { CalendarViews } from "./CalendarViews";
import { AppointmentSearch } from "./AppointmentSearch";
import { DateRangeSearch } from "./DateRangeSearch";
import { Categories } from "./Categories";
import { CustomModalities } from "./CustomModalities";
import { RecoveryCodes } from "./RecoveryCodes";
import { ReminderPreferences } from "./ReminderPreferences";
import { ShareAppointment } from "./ShareAppointment";
import { CivilAppointments } from "./CivilAppointments";
import { ReminderPanel } from "./ReminderPanel";
import { AppointmentRevisions } from "./AppointmentRevisions";
import { AppointmentDetailDialog } from "./AppointmentDetailDialog";
import { AppointmentIcon, appointmentIconLabel } from "./AppointmentIcon";
import { AppointmentVisibilityButton } from "./AppointmentVisibilityButton";
import { HistoricalCorrection } from "./HistoricalCorrection";
import { PrivatizeAppointment } from "./PrivatizeAppointment";
import {
  Activity,
  Suspense,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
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
  timeZones,
  type EditableAppointment,
} from "./AppointmentEditor";
import { editorMessages } from "./editor-messages";
import { SessionManager } from "./SessionManager";
import { DeletedAppointments } from "./DeletedAppointments";
import { AssignResponsible } from "./AssignResponsible";
import { assignmentMessages } from "./assignment-messages";
import { AssignmentPanel } from "./AssignmentPanel";
import { Comments } from "./Comments";
import { Registration } from "./Registration";
import {
  Glyph,
  AgendaLogo,
  WorkspaceNavigation,
  PageHeading,
  type WorkspacePage,
  currentSection,
  navigateSection,
} from "./WorkspaceNavigation";
import "./agenda.css";
import "./loading.css";
import "./calendar-design.css";
import "./appointment-form.css";
import "./assistant-design.css";
import "./workspace-design.css";
import "./theme-tokens.css";
import "./ui-primitives.css";
import {
  AppearancePanel,
  AppointmentColor,
  PaletteContext,
  usePalette,
  useDarkTheme,
} from "./Appearance";
import "./appearance.css";
import "./connection.css";
import "./components/ui/dropdown.css";
import { Dropdown } from "./components/ui/dropdown";

type Stage =
  | "checking"
  | "login"
  | "register"
  | "reset"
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

// Prepare in the background without effects. After the first visit the
// surrounding hidden panel preserves the mounted view until session lock.
function PreparedView({
  visible,
  prepare,
  preload = false,
  children,
}: {
  visible: boolean;
  prepare: boolean;
  preload?: boolean;
  children: ReactNode;
}) {
  const [visited, setVisited] = useState(visible);
  useEffect(() => {
    if (visible) setVisited(true);
  }, [visible]);
  if (!visible && !visited && !prepare) return null;
  return (
    <Activity mode={visible || visited || preload ? "visible" : "hidden"}>
      {children}
    </Activity>
  );
}

export function AgendaApp({
  onSessionChecked,
  nluTransport,
  showPendingAgendaTools: previewTools = false,
}: {
  onSessionChecked?(checking: boolean): void;
  nluTransport?: NluTransport;
  showPendingAgendaTools?: boolean;
} = {}) {
  // Preview-only panels stay available to development and test harnesses.
  const showPendingAgendaTools = import.meta.env?.PROD ? false : previewTools;
  const [locale, setLocale] = useState<Locale>("es-MX");
  const [theme, updateTheme] = useState<ThemePreference>(readTheme);
  function setTheme(value: ThemePreference) {
    saveTheme(value);
    updateTheme(value);
  }
  const night = useDarkTheme(theme);
  const t: Messages = messages[locale];
  const [stage, setStage] = useState<Stage>("checking");
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (stage !== "ready" || !warm) {
      onSessionChecked?.(stage === "checking");
      return;
    }
    let current = true;
    void initialDataReady().then(
      () => {
        if (current) onSessionChecked?.(false);
      },
      () => {
        if (current) onSessionChecked?.(false);
      },
    );
    return () => {
      current = false;
    };
  }, [stage, warm, onSessionChecked]);
  const [email, setEmail] = useState("");
  const [visiblePassword, setVisiblePassword] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState("");
  const [currentSession, setCurrentSession] = useState("");
  const [position, setPosition] = useState<ViewPosition>({});
  const resume = useRef<{ session: string; position: ViewPosition } | null>(
    null,
  );
  const [page, setPage] = useState<WorkspacePage>(currentSection);
  const [agendaVisited, setAgendaVisited] = useState(false);
  const [colorsStarted, setColorsStarted] = useState(false);
  const showAgenda = page === "agenda" || agendaVisited || warm;
  const [preparedSession, setPreparedSession] = useState("");
  const prepareViews =
    !!currentSession && (warm || preparedSession === currentSession);
  useEffect(() => {
    if (stage !== "ready" || !currentSession || typeof window === "undefined")
      return;
    const prepare = () => setPreparedSession(currentSession);
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(prepare, { timeout: 1800 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout?.(prepare, 250);
    return () => window.clearTimeout?.(handle);
  }, [stage, currentSession]);
  const palette = usePalette(
    night,
    showAgenda || page === "settings" || colorsStarted ? currentSession : "",
  );
  useEffect(() => {
    if (stage === "ready" && (showAgenda || page === "settings"))
      setColorsStarted(true);
  }, [stage, showAgenda, page]);
  const { clearOverrides, resetLocal: resetPalette } = palette;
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
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [preferredZone, setPreferredZone] = useState("");
  const defaultZone = preferredZone || deviceZone;
  const scope = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLElement>(null);
  const [civilRevision, refreshCivil] = useState(0);
  const readIds = useRef(new Set<string>());
  const [unread, setUnread] = useState(0);
  const [alertTarget, setAlertTarget] = useState<{
    owner: string;
    id: string;
  } | null>(null);
  const [alertRequest, setAlertRequest] = useState<string>();
  const [sharedView, setSharedView] = useState(false);
  const [searchMode, setSearchMode] = useState("text");
  const [settingsPanel, setSettingsPanel] = useState<
    "general" | "profile" | "appearance" | "reminders" | "catalogs" | "security"
  >("general");
  const [selectedDay, setSelectedDay] = useState("");
  const actionPanel = useRef<HTMLDivElement>(null);

  const searchArea = useRef<HTMLDivElement>(null);
  function go(next: WorkspacePage, target?: HTMLElement | null) {
    if (next === page && !target && !(next === "agenda" && sharedView)) return;
    setAlertTarget(null);
    navigateSection(next);
    setPage(next);
    if (next === "agenda" && !target) setSharedView(false);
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
      setAlertTarget(null);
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
  const toolsGroup = useRef<HTMLDetailsElement>(null);
  function revealTools() {
    if (toolsGroup.current) toolsGroup.current.open = true;
  }
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const appointmentHeading = useRef<HTMLHeadingElement>(null);
  function openEditor(
    action: NonNullable<typeof editor>,
    trigger: HTMLButtonElement,
  ) {
    revealTools();
    editorTrigger.current = trigger;
    setEditor(action);
  }
  useEffect(() => {
    if (!editor && editorTrigger.current) {
      const trigger = editorTrigger.current;
      editorTrigger.current = null;
      if (trigger.isConnected && !trigger.disabled) {
        const collapsed = trigger.closest("details:not([open])");
        (collapsed?.querySelector("summary") ?? trigger).focus();
      } else detailHeading.current?.focus();
    }
  }, [editor]);
  const [identifier, setIdentifier] = useState("");
  const [searchEpoch, setSearchEpoch] = useState(0);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [openCalendarDetail, setOpenCalendarDetail] = useState(false);
  const calendarDetailTrigger = useRef<HTMLElement>(null);
  const showDetail = !!(
    openCalendarDetail ||
    editor ||
    appointment ||
    busy ||
    notice
  );
  const focusDetail = useRef(false);
  useEffect(() => {
    if (showDetail && focusDetail.current) {
      focusDetail.current = false;
      (appointment
        ? appointmentHeading.current
        : detailHeading.current
      )?.focus();
    }
  }, [showDetail, appointment]);
  useEffect(() => {
    const focused = document.activeElement;
    if (
      appointment &&
      (focused === detailHeading.current ||
        (openCalendarDetail &&
          focused?.matches?.(".av-appointment-dialog-header h2")))
    ) {
      appointmentHeading.current?.focus();
      appointmentHeading.current?.scrollIntoView({ block: "start" });
    }
  }, [appointment, openCalendarDetail]);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const sharedAppointment = appointment?.visibility === "SHARED";
  const appointmentLocked =
    editor !== null || assignOpen || privacyOpen || shareOpen || remindersOpen;
  useEffect(() => {
    if (openCalendarDetail && !editor && !appointment && !busy && !notice)
      setOpenCalendarDetail(false);
  }, [openCalendarDetail, editor, appointment, busy, notice]);
  useEffect(() => {
    if (assignOpen) {
      actionPanel.current?.focus();
      actionPanel.current?.scrollIntoView({ block: "start" });
    }
  }, [assignOpen]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [calendarId, setCalendarId] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [listStatus, setListStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  useEffect(() => {
    if (listStatus === "error") revealTools();
  }, [listStatus]);
  const generation = useRef(0);
  const [activeTurn, setActiveTurn] = useState(0);
  const listRequest = useRef(0);
  const detailCache = useRef(
    new Map<string, { etag: string; body: Appointment }>(),
  );
  const detailEpoch = useRef(0);
  const detailRequest = useRef(0);

  const clearPrivate = useCallback(() => {
    forgetCalendar();
    cancelInitialData();
    setWarm(false);
    generation.current++;
    setPage(currentSection());
    setAgendaVisited(false);
    setPreparedSession("");
    setColorsStarted(false);
    readIds.current = new Set();
    setUnread(0);
    setAlertTarget(null);
    setAlertRequest(undefined);
    setSharedView(false);
    setSettingsPanel("general");
    setPosition({});
    setSearchMode("text");
    setSelectedDay("");
    setPreferredZone("");
    setBusy(false);
    setNluOpen(false);
    detailEpoch.current++;
    detailCache.current.clear();
    clearOverrides();
    setAppointments([]);
    setCalendarId("");
    setCursor(null);
    setListStatus("loading");
    setAppointment(null);
    setOpenCalendarDetail(false);
    calendarDetailTrigger.current = null;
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
  }, [clearOverrides]);
  useEffect(() => {
    if (stage === "login") resetPalette();
    if (stage !== "checking") resume.current = null;
  }, [stage, resetPalette]);
  const checkSession = useCallback(async () => {
    clearPrivate();
    const turn = generation.current;
    setStage("checking");
    try {
      const response = await getWithSession("/api/v1/auth/sessions");
      if (turn !== generation.current || document.visibilityState !== "visible")
        return;
      if (response.status === 401) {
        forgetCalendar(true);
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
      if (resume.current?.session === data.currentSessionId) {
        setPosition(resume.current.position);
        setSettingsPanel(resume.current.position.settings ?? "general");
      }
      resume.current = null;
      await unlockCalendar(
        data.currentSessionId,
        "calendarKey" in data ? data.calendarKey : undefined,
      );
      if (turn !== generation.current || document.visibilityState !== "visible")
        return;
      setWarm(beginInitialData());
      setCurrentSession(data.currentSessionId);
      setNotice(null);
      setStage("ready");
    } catch {
      if (turn === generation.current) setStage("offline");
    }
  }, [clearPrivate]);
  const handleVisibility = useEffectEvent(() => {
    // Reading an email must not discard an in-memory form or its pending challenge.
    if (
      (stage === "login" && (email || password || busy)) ||
      stage === "register" ||
      stage === "reset" ||
      stage === "code" ||
      stage === "selection"
    ) {
      if (document.visibilityState !== "visible") setVisiblePassword(false);
      return;
    }
    if (document.visibilityState === "visible") {
      void checkSession();
    } else {
      if (stage === "ready")
        resume.current = {
          session: currentSession,
          position: { ...position, settings: settingsPanel },
        };
      clearPrivate();
      setStage("checking");
    }
  });
  useEffect(() => {
    void checkSession();
    const onVisibility = () => handleVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      generation.current++;
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [checkSession]);

  // Child operations can settle after revalidation, even for the same account.
  const expireSession = useCallback(() => {
    if (activeTurn !== generation.current) return;
    clearPrivate();
    setStage("login");
    forgetCalendar(true);
    setNotice("sessionExpired");
  }, [activeTurn, clearPrivate]);

  function forActiveSession<Args extends unknown[]>(
    action: (...args: Args) => void,
  ) {
    return (...args: Args) => {
      if (activeTurn === generation.current) action(...args);
    };
  }

  const [creation, setCreation] = useState<"timed" | "civil" | null>(null);
  const [rangeRevision, refreshRange] = useState(0);
  const loadAppointments = useCallback(
    async (
      next?: string,
      initial = false,
      created: "timed" | "civil" | null = null,
    ) => {
      if (activeTurn !== generation.current) return;
      if (!next) setCreation(created);
      if (!next && !initial) refreshRange((value) => value + 1);
      const request = ++listRequest.current;
      const current = () =>
        activeTurn === generation.current && request === listRequest.current;
      setListStatus("loading");
      if (!next) {
        if (!created) setAppointments([]);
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
    if (stage === "ready" && (page === "agenda" || warm) && !agendaVisited) {
      setAgendaVisited(true);
      void loadAppointments(undefined, true);
    }
  }, [stage, page, warm, agendaVisited, loadAppointments]);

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
  async function find(
    event: FormEvent | null,
    target = identifier,
    editReminders = false,
  ) {
    event?.preventDefault();
    revealTools();
    if (showDetail || showPendingAgendaTools) detailHeading.current?.focus();
    else focusDetail.current = true;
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
        if (editReminders) setRemindersOpen(true);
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
      if (editReminders) setRemindersOpen(true);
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
  function closeCalendarDetail() {
    detailRequest.current++;
    const target = calendarDetailTrigger.current;
    const displayedId = target?.dataset.calendarAppointment;
    calendarDetailTrigger.current = null;
    const turn = generation.current;
    requestAnimationFrame(() => {
      if (turn !== generation.current) return;
      const replacement = displayedId
        ? Array.from(
            document.querySelectorAll<HTMLButtonElement>(
              "button[data-calendar-appointment]",
            ),
          ).find((button) => button.dataset.calendarAppointment === displayedId)
        : undefined;
      const focus = target?.isConnected
        ? target
        : (replacement ?? document.getElementById("calendar-title"));
      focus?.focus();
    });
    setAppointment(null);
    setIdentifier("");
    setNotice(null);
    setBusy(false);
    setOpenCalendarDetail(false);
  }
  function refreshAppointmentVisibility(id: string) {
    setShareOpen(false);
    setPrivacyOpen(false);
    void find(null, id);
    void loadAppointments();
  }
  async function signOut() {
    forgetCalendar(true);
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
        {stage === "login" || (stage === "offline" && night) ? (
          <LoginIcon name="sun" />
        ) : (
          <Glyph name={stage === "offline" ? "moon" : "theme"} />
        )}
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
    </div>
  );
  const app = (
    <div
      className="agenda-app"
      ref={scope}
      style={palette.style}
      data-theme={theme}
      data-night={stage === "ready" && night ? true : undefined}
      data-login={stage === "login" || undefined}
      data-connection={stage === "offline" || undefined}
      data-ready={stage === "ready"}
      data-page={page}
      data-editing={editor !== null}
      lang={locale}
    >
      {stage === "ready" && (
        <>
          <a className="av-skip" href="#av-main">
            {es ? "Ir al contenido" : "Skip to content"}
          </a>
          <WorkspaceNavigation
            unread={unread}
            readIds={warm ? undefined : readIds.current}
            onCount={setUnread}
            onUnauthorized={expireSession}
            page={page}
            locale={locale}
            go={go}
            night={night}
            toggleNight={() => setTheme(night ? "light" : "dark")}
          />
        </>
      )}
      {stage !== "ready" && stage !== "checking" && (
        <header className="topbar">
          <div className="brand">
            <AgendaLogo />
          </div>
          {preferences}
        </header>
      )}
      <main
        ref={content}
        id="av-main"
        tabIndex={-1}
        className={stage === "ready" ? "workspace" : "auth-layout"}
      >
        {stage === "login" && <AriLogin />}
        {stage === "checking" && (
          <p role="status" className="av-skeleton-label">
            {t.checking}
          </p>
        )}
        {stage === "offline" && (
          <ConnectionPanel
            locale={locale}
            titleRef={authTitle}
            retry={() => void checkSession()}
            signIn={() => setStage("login")}
          />
        )}
        {stage === "reset" && (
          <PasswordReset
            locale={locale}
            initialEmail={email}
            back={(address) => {
              setEmail(address);
              setPassword("");
              setStage("login");
            }}
          />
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
                  <LoginIcon name="mail" />
                  <input
                    type="email"
                    placeholder={es ? "tu@correo.com" : "you@example.com"}
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <div className="ari-password">
                  <label>
                    {t.password}
                    <LoginIcon name="lock" />
                    <input
                      placeholder="••••••••"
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
                  {!busy && <LoginIcon name="arrow" />}
                </button>
                <p className="ari-register">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPassword("");
                      setVisiblePassword(false);
                      setNotice(null);
                      setStage("reset");
                    }}
                  >
                    {locale === "es-MX"
                      ? "¿Olvidaste tu contraseña?"
                      : "Forgot your password?"}
                  </button>
                </p>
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
            <div
              hidden={page !== "agenda" || sharedView}
              className="workspace-heading"
            >
              <div>
                <p className="eyebrow">{t.app}</p>
                <h1>{t.agenda}</h1>
                <nav className="agenda-shortcuts" aria-label={t.agenda}>
                  <a href="#calendar-title">{t.calendar}</a>
                  {showPendingAgendaTools && (
                    <a href="#list-title" onClick={revealTools}>
                      {t.listTitle}
                    </a>
                  )}
                  {(showPendingAgendaTools || showDetail) && (
                    <a href="#detail-title" onClick={revealTools}>
                      {t.detail}
                    </a>
                  )}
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
              <>
                {(nluOpen || prepareViews) && (
                  <div
                    className="av-assistant"
                    hidden={page !== "assistant" || !nluOpen}
                  >
                    <Activity mode={nluOpen || warm ? "visible" : "hidden"}>
                      <NluConversation
                        key={currentSession}
                        interaction="chat"
                        active={page === "assistant"}
                        transport={nluTransport}
                        sessionKey={currentSession}
                        defaultZone={defaultZone}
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
                    </Activity>
                  </div>
                )}
                {!nluOpen && page === "agenda" && (
                  <button
                    className="av-skip"
                    type="button"
                    onClick={() => go("assistant")}
                  >
                    {locale === "es-MX" ? "Abrir asistente" : "Open assistant"}
                  </button>
                )}
              </>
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
                  go("agenda", document.getElementById("editor-title"))
                }
              >
                {es ? "Volver al borrador" : "Return to draft"}
              </button>
            )}
            <div
              hidden={page !== "agenda" || !sharedView}
              className="av-tools av-shared"
            >
              <button type="button" onClick={() => go("agenda")}>
                <Glyph name="left" />
                {es ? "Volver a mi agenda" : "Back to my agenda"}
              </button>
              {sharedView && page === "agenda" && (
                <Suspense fallback={<LoadingSkeleton locale={locale} />}>
                  <SharedAgenda
                    initial={alertTarget}
                    locale={locale}
                    onUnauthorized={expireSession}
                  />
                </Suspense>
              )}
            </div>
            <div hidden={page !== "agenda" || sharedView} className="av-agenda">
              {(showAgenda || prepareViews) && (
                <Activity mode={showAgenda ? "visible" : "hidden"}>
                  <CalendarViews
                    key={currentSession}
                    creation={creation}
                    rangeRevision={rangeRevision}
                    civilRevision={civilRevision}
                    onAri={
                      nluTransport && currentSession
                        ? () => go("assistant")
                        : undefined
                    }
                    onShared={() => {
                      setSharedView(true);
                      go("agenda", content.current);
                    }}
                    onCreate={(date) => {
                      revealTools();
                      setSelectedDay(date);
                      if (document.activeElement instanceof HTMLButtonElement)
                        openEditor("create", document.activeElement);
                      else setEditor("create");
                    }}
                    onSearch={
                      showPendingAgendaTools
                        ? () => go("agenda", searchArea.current)
                        : undefined
                    }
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
                      const source =
                        document.activeElement as HTMLElement | null;
                      calendarDetailTrigger.current =
                        source?.tagName === "BUTTON" ? source : null;
                      setOpenCalendarDetail(true);
                      setIdentifier(id);
                      void find(null, id);
                    })}
                    onUnauthorized={expireSession}
                  />
                </Activity>
              )}
              <details
                className="av-disclosure av-loaded"
                ref={toolsGroup}
                hidden={!showPendingAgendaTools && !showDetail}
                open={showPendingAgendaTools ? undefined : true}
              >
                <summary hidden={!showPendingAgendaTools}>
                  {es
                    ? "Citas cargadas y consulta por identificador"
                    : "Loaded appointments and ID lookup"}
                </summary>
                <AppointmentDetailDialog
                  active={openCalendarDetail}
                  title={
                    editor
                      ? editorMessages[locale][editor]
                      : es
                        ? "Detalle de la cita"
                        : "Appointment details"
                  }
                  locale={locale}
                  onClose={closeCalendarDetail}
                  closeDisabled={
                    !!(
                      editor ||
                      assignOpen ||
                      privacyOpen ||
                      shareOpen ||
                      remindersOpen
                    )
                  }
                >
                  <div
                    className="av-secondary"
                    data-in-dialog={openCalendarDetail || undefined}
                  >
                    <section
                      className="agenda-list"
                      aria-labelledby="list-title"
                      hidden={!showPendingAgendaTools}
                    >
                      <h2 id="list-title" tabIndex={-1}>
                        {t.listTitle}
                      </h2>
                      {listStatus === "loading" && (
                        <p role="status">
                          <LoadingSkeleton
                            shape={creation || cursor ? "event" : "list"}
                          />
                          {t.loadingList}
                        </p>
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
                                listStatus === "loading" ||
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
                      <h2
                        id="detail-title"
                        ref={detailHeading}
                        tabIndex={-1}
                        hidden={openCalendarDetail}
                      >
                        {t.detail}
                      </h2>
                      <button
                        className="primary"
                        type="button"
                        hidden={!showPendingAgendaTools}
                        disabled={
                          editor !== null ||
                          assignOpen ||
                          privacyOpen ||
                          shareOpen ||
                          remindersOpen
                        }
                        onClick={(event) => {
                          setSelectedDay("");
                          openEditor("create", event.currentTarget);
                        }}
                      >
                        {editorMessages[locale].create}
                      </button>
                      <form
                        hidden={!showPendingAgendaTools}
                        onSubmit={(event) => void find(event)}
                      >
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
                      {openCalendarDetail && busy && (
                        <p role="status">
                          <LoadingSkeleton shape="detail" />
                          {t.searching}
                        </p>
                      )}
                      {appointment && (
                        <article className="appointment">
                          <h3 ref={appointmentHeading} tabIndex={-1}>
                            {appointment.title}
                          </h3>
                          <AppointmentColor
                            locale={locale}
                            id={appointment.id}
                            kind={
                              appointment.priority === "URGENT"
                                ? "urgent"
                                : sharedAppointment
                                  ? "shared"
                                  : "timed"
                            }
                          />
                          {(appointment.cancelledAt ||
                            appointment.completedAt) && (
                            <span className="av-visibility">
                              <AppointmentIcon
                                name={sharedAppointment ? "share" : "lock"}
                              />
                              {
                                editorMessages[locale][
                                  sharedAppointment ? "shared" : "private"
                                ]
                              }
                            </span>
                          )}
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
                                  {locale === "es-MX"
                                    ? "Modalidad"
                                    : "Modality"}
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
                                  {locale === "es-MX"
                                    ? "Teléfono"
                                    : "Phone number"}
                                </dt>
                                <dd>{appointment.phoneNumber}</dd>
                              </>
                            )}
                          </dl>
                          <AppointmentRevisions
                            key={appointment.id}
                            locale={locale}
                            appointmentId={appointment.id}
                            onUnauthorized={expireSession}
                          >
                            {!appointment.cancelledAt &&
                              !appointment.completedAt && (
                                <>
                                  <AppointmentVisibilityButton
                                    locale={locale}
                                    shared={sharedAppointment}
                                    disabled={
                                      appointmentLocked &&
                                      !privacyOpen &&
                                      !shareOpen
                                    }
                                    dialog
                                    onClick={() => {
                                      if (sharedAppointment)
                                        setPrivacyOpen(true);
                                      else setShareOpen(true);
                                    }}
                                  />
                                  <button
                                    className="av-detail-icon-button"
                                    type="button"
                                    title={editorMessages[locale].edit}
                                    disabled={appointmentLocked}
                                    onClick={(event) =>
                                      openEditor("edit", event.currentTarget)
                                    }
                                  >
                                    {appointmentIconLabel(
                                      "edit",
                                      editorMessages[locale].edit,
                                    )}
                                  </button>
                                  <button
                                    className="av-detail-icon-button"
                                    type="button"
                                    title={es ? "Recordatorios" : "Reminders"}
                                    aria-haspopup="dialog"
                                    disabled={
                                      appointmentLocked && !remindersOpen
                                    }
                                    onClick={() => setRemindersOpen(true)}
                                  >
                                    {appointmentIconLabel(
                                      "reminders",
                                      es ? "Recordatorios" : "Reminders",
                                    )}
                                  </button>
                                  <details className="av-detail-menu">
                                    <summary
                                      className="av-detail-icon-button"
                                      title={
                                        es ? "Más acciones" : "More actions"
                                      }
                                    >
                                      {appointmentIconLabel(
                                        "more",
                                        es ? "Más acciones" : "More actions",
                                      )}
                                    </summary>
                                    <div className="av-detail-menu-panel">
                                      <button
                                        type="button"
                                        disabled={appointmentLocked}
                                        onClick={() => setAssignOpen(true)}
                                      >
                                        <AppointmentIcon name="assign" />
                                        {assignmentMessages[locale].assign}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={appointmentLocked}
                                        onClick={(event) =>
                                          openEditor(
                                            "complete",
                                            event.currentTarget,
                                          )
                                        }
                                      >
                                        <AppointmentIcon name="complete" />
                                        {editorMessages[locale].complete}
                                      </button>

                                      <button
                                        type="button"
                                        disabled={appointmentLocked}
                                        onClick={(event) =>
                                          openEditor(
                                            "cancel",
                                            event.currentTarget,
                                          )
                                        }
                                      >
                                        <AppointmentIcon name="cancel" />
                                        {editorMessages[locale].cancel}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={appointmentLocked}
                                        onClick={(event) =>
                                          openEditor(
                                            "delete",
                                            event.currentTarget,
                                          )
                                        }
                                      >
                                        <AppointmentIcon name="delete" />
                                        {editorMessages[locale].delete}
                                      </button>
                                    </div>
                                  </details>
                                </>
                              )}
                          </AppointmentRevisions>
                          <AssignmentPanel
                            key={`assignments-${appointment.id}-${appointment.version}`}
                            appointmentId={appointment.id}
                            locale={locale}
                            onUnauthorized={expireSession}
                            readOnly={
                              appointmentLocked ||
                              !!appointment.completedAt ||
                              !!appointment.cancelledAt
                            }
                            onChanged={forActiveSession(() => {
                              setAppointment(null);
                              void loadAppointments();
                            })}
                          />
                          <Comments
                            key={`comments-${appointment.id}-${appointment.version}`}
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
                      <div
                        id="appointment-action-panel"
                        ref={actionPanel}
                        tabIndex={-1}
                        className="av-action-panel"
                      >
                        {remindersOpen && appointment && (
                          <ReminderPanel
                            key={appointment.id + "-" + appointment.version}
                            title={appointment.title}
                            startsAt={appointment.startsAt}
                            locale={locale}
                            appointmentId={appointment.id}
                            revision={appointment.version}
                            onClose={forActiveSession(() =>
                              setRemindersOpen(false),
                            )}
                            onUnauthorized={expireSession}
                          />
                        )}
                        {shareOpen && appointment && (
                          <ShareAppointment
                            key={appointment.id}
                            title={appointment.title}
                            locale={locale}
                            appointmentId={appointment.id}
                            version={appointment.version}
                            onClose={forActiveSession(() =>
                              setShareOpen(false),
                            )}
                            onUnauthorized={expireSession}
                            onChanged={forActiveSession(() =>
                              refreshAppointmentVisibility(appointment.id),
                            )}
                          />
                        )}
                        {privacyOpen && appointment && (
                          <PrivatizeAppointment
                            key={appointment.id}
                            title={appointment.title}
                            locale={locale}
                            appointmentId={appointment.id}
                            onClose={forActiveSession(() =>
                              setPrivacyOpen(false),
                            )}
                            onUnauthorized={expireSession}
                            onChanged={forActiveSession(() =>
                              refreshAppointmentVisibility(appointment.id),
                            )}
                          />
                        )}
                        {assignOpen && appointment && (
                          <AssignResponsible
                            locale={locale}
                            appointmentId={appointment.id}
                            baseVersion={appointment.version}
                            onClose={forActiveSession(() =>
                              setAssignOpen(false),
                            )}
                            onUnauthorized={expireSession}
                            onChanged={forActiveSession(() => {
                              setAssignOpen(false);
                              setAppointment(null);
                              setNotice("assignmentComplete");
                              void loadAppointments();
                            })}
                          />
                        )}
                      </div>
                      {editor && (
                        <AppointmentEditor
                          key={editor}
                          defaultZone={defaultZone}
                          selectedDay={selectedDay}
                          locale={locale}
                          mode={editor}
                          onBack={forActiveSession(() => setEditor(null))}
                          onCivilCreated={forActiveSession(() => {
                            refreshCivil((revision) => revision + 1);
                            setEditor(null);
                            void loadAppointments(undefined, false, "civil");
                          })}
                          onPeople={() => go("requests")}
                          calendarId={calendarId}
                          appointment={editor === "create" ? null : appointment}
                          onClose={forActiveSession(() => setEditor(null))}
                          onUnauthorized={expireSession}
                          onChanged={forActiveSession(() => {
                            setAppointment(null);
                            void loadAppointments(
                              undefined,
                              false,
                              editor === "create" ? "timed" : null,
                            );
                          })}
                        />
                      )}
                    </aside>
                  </div>
                </AppointmentDetailDialog>
              </details>
              {showPendingAgendaTools && (
                <>
                  <details className="av-disclosure">
                    <summary>
                      {es ? "Buscar citas" : "Search appointments"}
                    </summary>
                    <div
                      className="av-tools av-search"
                      ref={searchArea}
                      tabIndex={-1}
                    >
                      <div className="av-filters">
                        {[
                          ["text", es ? "Texto" : "Text"],
                          ["dates", es ? "Fechas" : "Dates"],
                        ].map(([mode, label]) => (
                          <button
                            type="button"
                            key={mode}
                            aria-pressed={searchMode === mode}
                            onClick={() => setSearchMode(mode)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div hidden={searchMode !== "text"}>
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
                      </div>
                      <div hidden={searchMode !== "dates"}>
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
                      </div>
                    </div>
                  </details>
                  <details className="av-disclosure">
                    <summary>{es ? "Disponibilidad" : "Availability"}</summary>
                    <div className="av-tools">
                      <Availability
                        locale={locale}
                        onUnauthorized={expireSession}
                      />
                    </div>
                  </details>
                  <details className="av-disclosure">
                    <summary>{es ? "Papelera" : "Trash"}</summary>
                    <div className="av-tools">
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
                    <div tabIndex={-1} className="av-tools av-civil">
                      <CivilAppointments
                        locale={locale}
                        calendarId={calendarId}
                        onUnauthorized={expireSession}
                      />
                    </div>
                  </details>
                </>
              )}
            </div>
            <PreparedView
              visible={page === "alerts"}
              prepare={prepareViews}
              preload={warm}
            >
              <div hidden={page !== "alerts"} className="av-tools av-alerts">
                <Suspense fallback={null}>
                  <NotificationInbox
                    visiblePage={page === "alerts"}
                    expectedUnread={unread}
                    active
                    readIds={readIds.current}
                    onCount={setUnread}
                    locked={busy || appointmentLocked}
                    onSettings={() => {
                      setSettingsPanel("reminders");
                      go("settings");
                    }}
                    onRequest={(id) => {
                      go("requests");
                      setAlertRequest(id);
                    }}
                    onOpen={(id, owner, edit) => {
                      if (busy || appointmentLocked) return;
                      go("agenda");
                      if (owner) {
                        setSharedView(true);
                        setAlertTarget({ owner, id });
                        return;
                      }
                      setOpenCalendarDetail(true);
                      setIdentifier(id);
                      void find(null, id, edit);
                    }}
                    locale={locale}
                    onUnauthorized={expireSession}
                  />
                </Suspense>
              </div>
            </PreparedView>
            <div
              hidden={page !== "settings"}
              className="av-tools av-configuration"
            >
              <nav
                className="av-subnav"
                aria-label={
                  es ? "Apartados de configuración" : "Settings sections"
                }
              >
                {(
                  [
                    ["general", "General"],
                    ["profile", es ? "Mi perfil" : "My profile"],
                    ["appearance", es ? "Apariencia" : "Appearance"],
                    ["reminders", es ? "Recordatorios" : "Reminders"],
                    ["catalogs", es ? "Organización" : "Organization"],
                    [
                      "security",
                      es ? "Cuenta y seguridad" : "Account and security",
                    ],
                  ] as const
                )
                  .filter(([id]) => id !== "catalogs" || showPendingAgendaTools)
                  .map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={settingsPanel === id}
                      onClick={() => setSettingsPanel(id)}
                    >
                      {label}
                    </button>
                  ))}
              </nav>
              <section
                className="av-general"
                hidden={settingsPanel !== "general"}
              >
                <h2>General</h2>
                {preferences}
                <label className="av-zone">
                  <span>
                    <Glyph name="clock" />
                    {es ? "Zona horaria" : "Time zone"}
                  </span>
                  <select
                    value={preferredZone}
                    onChange={(event) => setPreferredZone(event.target.value)}
                  >
                    <option value="">
                      {es ? "Dispositivo" : "Device"} ·{" "}
                      {deviceZone.replaceAll("_", " ")}
                    </option>
                    {timeZones.map((zone) => (
                      <option key={zone} value={zone}>
                        {zone.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  {es
                    ? "Se aplica a Ari y a las citas nuevas en esta pestaña."
                    : "Applies to Ari and new appointments in this tab."}
                </small>
              </section>
              <div hidden={settingsPanel !== "profile"}>
                <PreparedView
                  visible={settingsPanel === "profile" && page === "settings"}
                  prepare={warm}
                  preload={warm}
                  key={currentSession}
                >
                  <UserProfile
                    sessionId={currentSession}
                    locale={locale}
                    onUnauthorized={expireSession}
                  />
                </PreparedView>
              </div>
              {settingsPanel === "appearance" && (
                <AppearancePanel locale={locale} />
              )}
              <div hidden={settingsPanel !== "reminders"}>
                <PreparedView
                  visible={settingsPanel === "reminders"}
                  prepare={warm}
                  preload={warm}
                >
                  <ReminderPreferences
                    active
                    locale={locale}
                    onUnauthorized={expireSession}
                  />
                </PreparedView>
              </div>
              {showPendingAgendaTools && (
                <div hidden={settingsPanel !== "catalogs"}>
                  <details className="av-disclosure">
                    <summary>{es ? "Modalidades" : "Formats"}</summary>
                    <CustomModalities
                      locale={locale}
                      onUnauthorized={expireSession}
                    />
                  </details>
                  <details className="av-disclosure">
                    <summary>{es ? "Categorías" : "Categories"}</summary>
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
                  </details>
                </div>
              )}
            </div>
            <div
              className="av-tools av-profile"
              hidden={page !== "settings" || settingsPanel !== "security"}
            >
              <h2>{es ? "Cuenta y seguridad" : "Account and security"}</h2>
              <SessionManager
                locale={locale}
                onRevocation={forActiveSession(() => {
                  setNluOpen(false);
                  if (page !== "settings") {
                    navigateSection("agenda", true);
                    setPage("agenda");
                  }
                  detailEpoch.current++;
                  detailCache.current.clear();
                  setBusy(false);
                })}
                onUnauthorized={expireSession}
              />
              <RecoveryCodes locale={locale} onUnauthorized={expireSession} />
              <button type="button" className="av-logout" onClick={signOut}>
                <Glyph name="logout" />
                {t.signOut}
              </button>
            </div>
            <div className="av-tools av-requests" hidden={page !== "requests"}>
              <PreparedView
                visible={page === "requests"}
                prepare={prepareViews}
                preload={warm}
              >
                <Suspense fallback={<LoadingSkeleton locale={locale} />}>
                  <Collaboration
                    visible={page === "requests"}
                    key={alertRequest ?? "list"}
                    request={alertRequest}
                    onApplied={forActiveSession(() => {
                      detailCache.current.clear();
                      if (!appointmentLocked && !editor) setAppointment(null);
                      if (agendaVisited) void loadAppointments();
                    })}
                    locale={locale}
                    onUnauthorized={expireSession}
                  />
                </Suspense>
              </PreparedView>
            </div>
          </>
        )}
      </main>
      <Dropdown key={stage} scope={scope} />
    </div>
  );
  return (
    <PaletteContext.Provider value={palette}>
      <ViewPositionContext.Provider value={position}>
        <ShowSkeletons.Provider value={page === "agenda"}>
          {app}
        </ShowSkeletons.Provider>
      </ViewPositionContext.Provider>
    </PaletteContext.Provider>
  );
}
