import { ConnectionScreen } from "./ConnectionScreen";
import { images } from "./brand-assets";
import { AgendaBanner } from "./AgendaBanner";
import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { ActionButton } from "./ui-primitives";
import { designTokens } from "./theme-tokens";
import { PushConsent } from "./PushConsent";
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
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  Image,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { randomUUID } from "expo-crypto";
import { createMobileSession } from "./session/mobile-session";
import { secureRefreshStore } from "./session/secure-refresh-store";
import { strings, type Locale } from "./strings";
import {
  AppointmentEditor,
  type EditableAppointment,
} from "./AppointmentEditor";
import { editorStrings } from "./editor-strings";
import { Collaboration } from "./Collaboration";
import { SessionManager } from "./SessionManager";
import { DeletedAppointments } from "./DeletedAppointments";
import { Registration } from "./Registration";
import { AssignResponsible } from "./AssignResponsible";
import { assignmentMessages } from "./assignment-messages";
import { AssignmentPanel } from "./AssignmentPanel";
import { SharedAgenda } from "./SharedAgenda";
import { Comments } from "./Comments";
import {
  createAndroidOfflineSnapshot,
  type OfflineAgendaItem,
  type OfflineOwnAssignment,
  type OfflineOwnedComment,
} from "./offline/sqlcipher-candidate";
import { createOwnAgendaScopeRevalidator } from "./offline/android-persistent-clock-candidate";
import {
  offlineEditableTextFields,
  readTimedPayload,
  type OfflineEditableText,
  type QueuedOwnedAction,
} from "./offline/sync-coordinator";
import { prepareManualTextProposal } from "./offline/conflict";
import {
  confirmOnlineApproval,
  readApprovalPreview,
  startOnlineApproval,
  type OfflineApproval,
} from "./offline/sync-approval";
import { OFFLINE_LEASE_MS, loadOwnAgendaSnapshot } from "./offline/policy";

type Stage =
  | "locked"
  | "registration"
  | "login"
  | "code"
  | "selection"
  | "agenda"
  | "offline-agenda"
  | "cleanup";
type Challenge = { challengeId: string; attemptToken: string };
type Session = { id: string; deviceLabel: string | null };
type Appointment = EditableAppointment;
type OfflineQueue = NonNullable<
  Awaited<ReturnType<ReturnType<typeof createAndroidOfflineSnapshot>["queue"]>>
>;
type QueueEntry = { id: string; action: QueuedOwnedAction };
type OfflinePreparation =
  | {
      action: "cancel" | "delete" | "createComment" | "edit";
      item: OfflineAgendaItem;
    }
  | {
      action: "editComment";
      item: OfflineAgendaItem;
      comment: OfflineOwnedComment;
    }
  | {
      action: "acknowledge" | "completeAssignment";
      item: OfflineAgendaItem;
      assignment: OfflineOwnAssignment;
    }
  | { action: "prepareDelegation"; item: OfflineAgendaItem }
  | { action: "prepareApproval"; item: OfflineAgendaItem; requestId: string }
  | { action: "create" };
type ConflictReview = {
  entry: QueueEntry;
  server: NonNullable<
    Awaited<ReturnType<OfflineQueue["coordinator"]["inspectConflict"]>>
  >;
};
type FieldChoices = Partial<
  Record<keyof OfflineEditableText, "draft" | "server">
>;
type DeletionReview = {
  id: string;
  preview: NonNullable<
    Awaited<ReturnType<OfflineQueue["coordinator"]["inspectDeletion"]>>
  >;
};
type ApprovalReview = {
  id: string;
  draft: OfflineApproval;
  changes: NonNullable<Awaited<ReturnType<typeof readApprovalPreview>>>;
  startKey: string;
  verifyKey: string;
  challengeId?: string;
  sentCode?: string;
};

function compareOfflineEdit(review: ConflictReview | null) {
  const action = review?.entry.action;
  if (
    action?.action !== "edit" ||
    !action.baseText ||
    !review?.server.appointment
  )
    return [];
  const server = readTimedPayload(review.server.appointment);
  if (!server) return [];
  const base = action.baseText;
  return offlineEditableTextFields.map((field) => ({
    field,
    base: base[field],
    server: server[field],
    draft: action.payload[field],
  }));
}

function todayInDeviceZone() {
  const now = new Date();
  return [
    now.getFullYear().toString().padStart(4, "0"),
    (now.getMonth() + 1).toString().padStart(2, "0"),
    now.getDate().toString().padStart(2, "0"),
  ].join("-");
}

async function loadOfflineItems(
  session: ReturnType<typeof createMobileSession>,
  actorId: string,
) {
  const items = await loadOwnAgendaSnapshot(
    (query) => session.read("/api/v1/appointment-search/", query),
    todayInDeviceZone(),
  );
  if (!items) return null;
  const ownerRequests = await loadOfflinePages(
    session,
    "/api/v1/change-requests/",
  );
  const result: OfflineAgendaItem[] = [];
  for (const item of items) {
    if (item.type !== "TIMED") {
      result.push(item);
      continue;
    }
    const response = await session.read(`/api/v1/appointments/${item.id}`);
    if (!response || response.status === 401) return null;
    if (response.status === 403 || response.status === 404) continue;
    if (!response.ok) return null;
    const detail = await response.json();
    if (detail.id !== item.id || detail.version !== item.version) continue;
    const draftBase = readTimedPayload(detail);
    const root = `/api/v1/appointments/${item.id}`;
    const [comments, assignments] = await Promise.all([
      loadOfflinePages(session, `${root}/comments`),
      loadOfflinePages(session, `${root}/assignments`, item.version),
    ]);
    const ownComments = comments.flatMap((row): OfflineOwnedComment[] =>
      typeof row.authorId === "string" &&
      row.authorId.toLowerCase() === actorId.toLowerCase() &&
      typeof row.id === "string" &&
      validOfflineId.test(row.id) &&
      typeof row.text === "string" &&
      row.text.length <= 4096 &&
      typeof row.version === "number" &&
      Number.isSafeInteger(row.version) &&
      row.version > 0
        ? [{ id: row.id, text: row.text, version: row.version }]
        : [],
    );
    const ownAssignments = assignments.flatMap((row): OfflineOwnAssignment[] =>
      typeof row.assigneeId === "string" &&
      row.assigneeId.toLowerCase() === actorId.toLowerCase() &&
      typeof row.id === "string" &&
      validOfflineId.test(row.id) &&
      row.completedAt === null &&
      (row.acknowledgment === "pending" ||
        row.acknowledgment === "acknowledged")
        ? [{ id: row.id, acknowledgment: row.acknowledgment }]
        : [],
    );
    result.push({
      ...item,
      draftBase: draftBase ?? undefined,
      ownComments,
      ownAssignments,
      pendingOwnerRequests: ownerRequests.flatMap((request) =>
        request.role === "OWNER" &&
        request.ownerId === actorId &&
        request.appointmentId === item.id &&
        request.baseVersion === item.version &&
        request.status === "PENDING" &&
        typeof request.id === "string" &&
        validOfflineId.test(request.id)
          ? [request.id]
          : [],
      ),
    });
  }
  return result;
}

const validOfflineId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function loadOfflinePages(
  session: ReturnType<typeof createMobileSession>,
  root: string,
  revision?: number,
): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < 100; page++) {
    const response = await session.read(
      cursor ? `${root.replace(/\/$/, "")}/page/${cursor}` : root,
    );
    if (!response?.ok) return [];
    const data = await response.json();
    if (
      !Array.isArray(data?.items) ||
      (revision !== undefined && data.revision !== revision)
    )
      return [];
    for (const item of data.items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      items.push(item);
    }
    if (data.nextCursor === null) return items;
    if (
      typeof data.nextCursor !== "string" ||
      !validOfflineId.test(data.nextCursor) ||
      cursors.has(data.nextCursor)
    )
      return [];
    cursor = data.nextCursor as string;
    cursors.add(cursor);
  }
  return [];
}

async function loadOwnOfflineAssignees(
  session: ReturnType<typeof createMobileSession>,
  ownerId: string,
) {
  const links = await loadOfflinePages(session, "/api/v1/assistant-links/");
  return links.flatMap((link) =>
    link.role === "OWNER" &&
    typeof link.ownerId === "string" &&
    link.ownerId.toLowerCase() === ownerId.toLowerCase() &&
    typeof link.assistantId === "string" &&
    validOfflineId.test(link.assistantId)
      ? [link.assistantId]
      : [],
  );
}

const emptyOfflineText = { title: "", reason: "", place: "" };

async function verifyOfflineQueueScope(
  scope: OfflineQueue["scope"],
  session: ReturnType<typeof createMobileSession>,
) {
  let revoked = false;
  const checked = await createOwnAgendaScopeRevalidator(scope, scope.origin, {
    async loadCurrentSession() {
      const current = await session.loadCurrentSession();
      if (
        current.status === "login" ||
        (current.status === "active" &&
          current.id.toLowerCase() !== scope.sessionId.toLowerCase())
      )
        revoked = true;
      return current;
    },
    async read(path) {
      const response = await session.read(path);
      if (!response || [401, 403, 404].includes(response.status))
        revoked = true;
      if (response?.ok) {
        const own = await response.clone().json();
        if (
          typeof own?.ownerId === "string" &&
          own.ownerId.toLowerCase() !== scope.ownerId.toLowerCase()
        )
          revoked = true;
      }
      return response;
    },
  })();
  return checked && !revoked ? "valid" : revoked ? "revoked" : "unavailable";
}

/** API origin is explicitly configured by the host; no production default. */
export function MobileApp({ apiOrigin }: { apiOrigin: string }) {
  const { scheme, themed, palette, preference, setPreference } =
    useNativeTheme();
  const styles = stylesByScheme[scheme];
  const transport = useMemo(() => {
    try {
      return createMobileSession(apiOrigin, secureRefreshStore);
    } catch {
      return null;
    }
  }, [apiOrigin]);
  const offline = useMemo(() => {
    if (!transport || Platform.OS !== "android") return null;
    try {
      return createAndroidOfflineSnapshot(apiOrigin, async () => {
        const result = await LocalAuthentication.authenticateAsync({
          disableDeviceFallback: false,
        });
        return result.success && AppState.currentState === "active";
      });
    } catch {
      return null;
    }
  }, [apiOrigin, transport]);
  const [locale, setLocale] = useState<Locale>("es-MX");
  const [page, setPage] = useState<
    "agenda" | "requests" | "notifications" | "assistant" | "settings"
  >("agenda");
  const t = strings[locale];
  const [stage, setStage] = useState<Stage>("locked");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<keyof (typeof strings)["es-MX"] | null>(
    null,
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentSession, setCurrentSession] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [detailActionsOpen, setDetailActionsOpen] = useState(false);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [calendarId, setCalendarId] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [listStatus, setListStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [assignOpen, setAssignOpen] = useState(false);
  const [editor, setEditor] = useState<
    "create" | "edit" | "cancel" | "complete" | "delete" | null
  >(null);
  const [settingsPanel, setSettingsPanel] = useState<
    "general" | "reminders" | "catalogs" | "security"
  >("general");
  const [teamPanel, setTeamPanel] = useState<
    "requests" | "links" | "appointments"
  >("requests");
  const [agendaTool, setAgendaTool] = useState<
    "none" | "text" | "dates" | "civil" | "deleted"
  >("none");
  const [createKind, setCreateKind] = useState<
    "TIMED" | "DATE_ONLY" | "ALL_DAY" | null
  >(null);
  const [civilRevision, setCivilRevision] = useState(0);
  const generation = useRef(0);
  const detailRequest = useRef(0);
  const cleanupRequired = useRef(false);
  const [offerOffline, setOfferOffline] = useState(false);
  const [offlineItems, setOfflineItems] = useState<OfflineAgendaItem[]>([]);
  const [offlineStatus, setOfflineStatus] = useState<
    "saved" | "existing" | "unavailable" | null
  >(null);
  const [offlineRemainingMs, setOfflineRemainingMs] = useState<number | null>(
    null,
  );
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueue | null>(null);
  const [queueEntries, setQueueEntries] = useState<QueueEntry[]>([]);
  const [queuedSelection, setQueuedSelection] =
    useState<OfflinePreparation | null>(null);
  const [offlineComment, setOfflineComment] = useState("");
  const [offlineText, setOfflineText] =
    useState<OfflineEditableText>(emptyOfflineText);
  const [offlineStart, setOfflineStart] = useState("");
  const [offlineModality, setOfflineModality] = useState<
    "VIRTUAL" | "PHONE" | "IN_PERSON" | null
  >(null);
  const [offlineAddress, setOfflineAddress] = useState("");
  const [offlineAssignee, setOfflineAssignee] = useState<string | null>(null);
  const [queueMessage, setQueueMessage] = useState<
    "saved" | "approved" | "rejected" | "unavailable" | null
  >(null);
  const [conflictReview, setConflictReview] = useState<ConflictReview | null>(
    null,
  );
  const [fieldChoices, setFieldChoices] = useState<FieldChoices>({});
  const [deletionReview, setDeletionReview] = useState<DeletionReview | null>(
    null,
  );
  const [approvalReview, setApprovalReview] = useState<ApprovalReview | null>(
    null,
  );
  const [approvalCode, setApprovalCode] = useState("");
  function clearPrivate() {
    detailRequest.current++;
    setOfferOffline(false);
    setOfflineItems([]);
    setOfflineStatus(null);
    setOfflineRemainingMs(null);
    offlineQueue?.coordinator.stop();
    setOfflineQueue(null);
    setQueueEntries([]);
    prepareOffline(null);
    setQueueMessage(null);
    setConflictReview(null);
    setFieldChoices({});
    setDeletionReview(null);
    setApprovalReview(null);
    setApprovalCode("");
    setEmail("");
    setPassword("");
    setCode("");
    setChallenge(null);
    setSessions([]);
    setCurrentSession("");
    setIdentifier("");
    setAppointment(null);
    setEditor(null);
    setDetailActionsOpen(false);
    setAgendaTool("none");
    setTeamPanel("requests");
    setSettingsPanel("general");
    setAssignOpen(false);
    setPrivacyOpen(false);
    setShareOpen(false);
    setRemindersOpen(false);
    setAppointments([]);
    setPage("agenda");
    setCalendarId("");
    setCursor(null);
    setListStatus("loading");
  }
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") {
        generation.current++;
        transport?.lock();
        offline?.lock();
        clearPrivate();
        setBusy(false);
        setStage(cleanupRequired.current ? "cleanup" : "locked");
      }
    });
    return () => {
      generation.current++;
      transport?.lock();
      offline?.lock();
      subscription.remove();
    };
  }, [transport, offline]);
  async function loadSession(turn: number) {
    if (!transport) return;
    const result = await transport.loadCurrentSession();
    if (turn !== generation.current || result.status === "stale") return;
    if (result.status !== "active") {
      clearPrivate();
      if (result.status === "login") {
        await discardRevokedOffline("login");
      } else {
        setNotice(result.status);
        setOfferOffline(result.status === "offline");
        setStage("locked");
      }
      return;
    }
    if (offline) {
      try {
        const opened = await offline.open({
          sessionId: result.id,
          verifyScope: async (scope) =>
            Boolean(
              await createOwnAgendaScopeRevalidator(
                scope,
                apiOrigin,
                transport,
              )(),
            ),
        });
        if (turn !== generation.current) return;
        if (opened) {
          const queue = await offline.queue(transport);
          if (turn !== generation.current) return;
          if (queue && !(await synchronizeQueue(queue, turn))) return;
          if (turn !== generation.current) return;
          setOfflineQueue(queue);
        }
      } catch {
        if (turn === generation.current) setQueueMessage("unavailable");
      }
    }
    if (turn !== generation.current) return;
    setCurrentSession(result.id);
    setStage("agenda");
  }
  async function loadAppointments(next?: string) {
    if (!transport) return;
    const turn = generation.current;
    setListStatus("loading");
    if (!next) {
      setAppointments([]);
      setCursor(null);
      setCalendarId("");
    }
    try {
      const response = await transport.read("/api/v1/appointments/list", {
        limit: 25,
        ...(next ? { cursor: next } : {}),
      });
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        await discardRevokedOffline();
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
      setAppointments((old) => (next ? [...old, ...data.items] : data.items));
      setCalendarId(data.calendarId);
      setCursor(data.nextCursor);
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
  }
  useEffect(() => {
    if (stage === "agenda") void loadAppointments();
  }, [stage, transport]);
  async function unlock() {
    if (AppState.currentState !== "active") return;
    if (!transport) {
      setNotice("config");
      return;
    }
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    try {
      const result = await LocalAuthentication.authenticateAsync({
        disableDeviceFallback: false,
      });
      if (turn !== generation.current || AppState.currentState !== "active")
        return;
      if (!result.success) {
        setNotice("unlockFailed");
        return;
      }
      const resumed = await transport.resumeAfterDeviceAuthentication();
      if (turn !== generation.current) return;
      if (!resumed) {
        await discardRevokedOffline("login");
        return;
      }
      await loadSession(turn);
    } catch {
      if (turn === generation.current) {
        transport.lock();
        setOfferOffline(true);
        setNotice("offline");
      }
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  async function start(selectedSessionId?: string) {
    if (!transport || !email || !password) return;
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    try {
      const response = selectedSessionId
        ? await transport.start(email, password, selectedSessionId)
        : await transport.start(email, password);
      if (turn !== generation.current) return;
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
      if (response.status === 200) {
        setPassword("");
        await loadSession(turn);
        return;
      }
      setPassword("");
      if (turn !== generation.current) return;
      if (response.status !== 202) {
        setNotice("error");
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
  async function verify(selectedSessionId?: string) {
    if (!transport || !challenge || !/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
      setNotice("error");
      return;
    }
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    try {
      const response = await transport.verify({
        ...challenge,
        code,
        ...(selectedSessionId ? { selectedSessionId } : {}),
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
      if (response.status !== 200) {
        setNotice("error");
        return;
      }
      setCode("");
      setChallenge(null);
      await loadSession(turn);
    } catch {
      if (turn === generation.current) setNotice("error");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  async function find(target = identifier) {
    setDetailActionsOpen(false);
    const requestId = ++detailRequest.current;
    if (
      !transport ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        target,
      )
    ) {
      setAppointment(null);
      setNotice("error");
      setBusy(false);
      return;
    }
    setAppointment(null);
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    const current = () =>
      turn === generation.current && requestId === detailRequest.current;
    try {
      const response = await transport.read(`/api/v1/appointments/${target}`);
      if (!current()) return;
      if (!response || response.status === 401) {
        await discardRevokedOffline();
        return;
      }
      if (response.status === 404) {
        setNotice("notFound");
        return;
      }
      if (!response.ok) {
        setNotice("error");
        return;
      }
      const data = await response.json();
      if (!current()) return;
      if (
        !data ||
        typeof data.id !== "string" ||
        data.id.toLowerCase() !== target.toLowerCase() ||
        typeof data.title !== "string" ||
        typeof data.startsAt !== "string" ||
        !Number.isFinite(Date.parse(data.startsAt)) ||
        !Number.isInteger(data.version)
      )
        throw Error();
      setAppointment(data);
    } catch {
      if (current()) setNotice("offline");
    } finally {
      if (current()) setBusy(false);
    }
  }
  async function discardRevokedOffline(next: "locked" | "login" = "locked") {
    generation.current++;
    transport?.lock();
    clearPrivate();
    setBusy(false);
    if (!offline) {
      setStage(next);
      return;
    }
    cleanupRequired.current = true;
    setStage("cleanup");
    setBusy(true);
    const cleaned = await offline.purge();
    setBusy(false);
    if (cleaned) {
      cleanupRequired.current = false;
      setStage(next);
    } else {
      setNotice("cleanup");
    }
  }
  async function saveOfflineAgenda() {
    if (!offline || !transport || !currentSession || busy) return;
    const turn = generation.current;
    setBusy(true);
    setOfflineStatus(null);
    try {
      const own = await transport.read("/api/v1/appointments/mine");
      if (turn !== generation.current) return;
      if (!own || own.status === 401 || own.status === 403) {
        await discardRevokedOffline();
        return;
      }
      if (!own.ok) throw new Error("Own agenda unavailable");
      const data: unknown = await own.json();
      if (turn !== generation.current) return;
      if (
        !data ||
        typeof data !== "object" ||
        !("ownerId" in data) ||
        typeof data.ownerId !== "string"
      )
        throw new Error("Own agenda scope unavailable");
      const scope = {
        origin: apiOrigin,
        actorId: data.ownerId,
        ownerId: data.ownerId,
        sessionId: currentSession,
      };
      const revalidate = createOwnAgendaScopeRevalidator(
        scope,
        apiOrigin,
        transport,
      );
      const result = await offline.capture(scope, async () => {
        const verified = await revalidate();
        if (!verified || turn !== generation.current) return null;
        const items = await loadOfflineItems(transport, scope.actorId);
        if (!items || turn !== generation.current) return null;
        const assignees = await loadOwnOfflineAssignees(
          transport,
          scope.ownerId,
        );
        const refreshed = await revalidate();
        return refreshed && turn === generation.current
          ? {
              scope: refreshed,
              items,
              assignees,
              calendarId:
                "calendarId" in data && typeof data.calendarId === "string"
                  ? data.calendarId
                  : undefined,
            }
          : null;
      });
      if (turn === generation.current) setOfflineStatus(result);
    } catch {
      if (turn === generation.current) setOfflineStatus("unavailable");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  async function openOfflineAgenda() {
    if (
      !offline ||
      !transport ||
      !offerOffline ||
      busy ||
      cleanupRequired.current
    )
      return;
    const turn = generation.current;
    setBusy(true);
    setNotice(null);
    const items = await offline.open();
    if (turn !== generation.current) return;
    if (!items) {
      setBusy(false);
      setOfflineStatus("unavailable");
      return;
    }
    setOfflineStatus(null);
    const queue = await offline.queue(transport);
    if (turn !== generation.current) return;
    setBusy(false);
    setOfflineItems(items);
    setOfflineQueue(queue);
    setStage("offline-agenda");
    if (queue) void readQueue(queue, turn);
  }

  async function readQueue(queue: OfflineQueue, turn: number) {
    const entries: QueueEntry[] = [];
    for (const id of await queue.coordinator.list()) {
      if (turn !== generation.current) return;
      const action = await queue.coordinator.get(id);
      if (action) entries.push({ id, action });
    }
    if (turn === generation.current) {
      setQueueEntries(entries);
      if (!entries.some(({ action }) => action.state === "queued"))
        setQueueMessage((message) => (message === "saved" ? null : message));
    }
  }

  async function synchronizeQueue(queue: OfflineQueue, turn: number) {
    if (!offline || !transport || turn !== generation.current) return false;
    const results = await queue.coordinator.syncPending();
    if (turn !== generation.current) return false;
    if (results.some(({ state }) => state === "rejected"))
      setQueueMessage("rejected");
    if ((await offline.checkLease())?.state !== "valid") {
      await discardRevokedOffline();
      return false;
    }
    if (turn !== generation.current) return false;
    if (results.some(({ state }) => state === "applied")) {
      const revalidate = createOwnAgendaScopeRevalidator(
        queue.scope,
        apiOrigin,
        transport,
      );
      try {
        if (!(await revalidate()) || turn !== generation.current) return false;
        const items = await loadOfflineItems(transport, queue.scope.actorId);
        if (turn !== generation.current) return false;
        if (
          !items ||
          !(await revalidate()) ||
          !(await offline.replaceSnapshot(items))
        ) {
          if (turn === generation.current) setQueueMessage("unavailable");
        }
      } catch {
        if (turn === generation.current) setQueueMessage("unavailable");
      }
    }
    await readQueue(queue, turn);
    return turn === generation.current;
  }

  async function saveOfflineAction() {
    if (!offlineQueue || !queuedSelection || busy) return;
    const { action } = queuedSelection;
    const text = offlineComment.trim();
    if ((action === "createComment" || action === "editComment") && !text)
      return;
    const turn = generation.current;
    const requestKey = randomUUID();
    const intent = {
      format: 1 as const,
      actorId: offlineQueue.scope.actorId,
      ownerId: offlineQueue.scope.ownerId,
      sessionId: offlineQueue.scope.sessionId,
      requestKey,
      state: "queued" as const,
    };
    let draft: QueuedOwnedAction;
    if (action === "create") {
      const payload = readTimedPayload({
        ...offlineText,
        startsAt: offlineStart.trim(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        modality: offlineModality,
        ...(offlineModality === "IN_PERSON" ? { address: offlineAddress } : {}),
        priority: "NORMAL",
        visibility: "PRIVATE",
      });
      if (!payload || !offlineQueue.calendarId) {
        setQueueMessage("unavailable");
        return;
      }
      draft = {
        ...intent,
        action,
        calendarId: offlineQueue.calendarId,
        payload,
      };
    } else {
      const { item } = queuedSelection;
      const target = {
        ...intent,
        appointmentId: item.id,
        baseVersion: item.version,
      };
      if (action === "edit") {
        const base = item.draftBase;
        const payload = base && readTimedPayload({ ...base, ...offlineText });
        if (
          !base ||
          !payload ||
          !offlineEditableTextFields.some(
            (field) => base[field] !== payload[field],
          )
        ) {
          setQueueMessage("unavailable");
          return;
        }
        draft = {
          ...target,
          action,
          payload,
          baseText: {
            title: base.title,
            reason: base.reason,
            place: base.place,
          },
        };
      } else if (queuedSelection.action === "editComment") {
        draft = {
          ...target,
          action: queuedSelection.action,
          text,
          commentId: queuedSelection.comment.id,
          commentVersion: queuedSelection.comment.version,
        };
      } else if (
        queuedSelection.action === "acknowledge" ||
        queuedSelection.action === "completeAssignment"
      ) {
        draft = {
          ...target,
          action: queuedSelection.action,
          assignmentId: queuedSelection.assignment.id,
        };
      } else if (queuedSelection.action === "prepareDelegation") {
        if (
          !offlineAssignee ||
          !offlineQueue.assignees.includes(offlineAssignee)
        )
          return;
        draft = {
          ...target,
          action: queuedSelection.action,
          assigneeId: offlineAssignee,
        };
      } else if (queuedSelection.action === "prepareApproval") {
        if (!item.pendingOwnerRequests?.includes(queuedSelection.requestId))
          return;
        draft = {
          ...target,
          action: queuedSelection.action,
          requestId: queuedSelection.requestId,
        };
      } else {
        draft =
          queuedSelection.action === "cancel" ||
          queuedSelection.action === "delete"
            ? { ...target, action: queuedSelection.action }
            : { ...target, action: "createComment", text };
      }
    }
    setBusy(true);
    try {
      const saved = await offlineQueue.coordinator.put(
        requestKey.replaceAll("-", ""),
        draft,
      );
      if (turn !== generation.current) return;
      setQueueMessage(saved ? "saved" : "unavailable");
      if (saved) {
        prepareOffline(null);
        await readQueue(offlineQueue, turn);
      }
    } catch {
      if (turn === generation.current) setQueueMessage("unavailable");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }

  function prepareOffline(preparation: OfflinePreparation | null) {
    setQueuedSelection(preparation);
    setOfflineComment(
      preparation?.action === "editComment" ? preparation.comment.text : "",
    );
    setOfflineStart("");
    setOfflineModality(null);
    setOfflineAddress("");
    setOfflineAssignee(null);
    const base =
      preparation?.action === "edit" ? preparation.item.draftBase : undefined;
    setOfflineText(
      base
        ? { title: base.title, reason: base.reason, place: base.place }
        : emptyOfflineText,
    );
  }

  useEffect(() => {
    if (
      stage !== "offline-agenda" ||
      !offlineQueue ||
      !transport ||
      queuedSelection
    )
      return;
    const queue = offlineQueue;
    const session = transport;
    const turn = generation.current;
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let probe: AbortController | undefined;
    const current = () => live && turn === generation.current;

    async function reconnect() {
      probe = new AbortController();
      const timeout = setTimeout(() => probe?.abort(), 5000);
      try {
        // An unauthenticated probe avoids reading the biometric refresh store
        // until the configured API is reachable. It authorizes no operation.
        const reachable = await fetch(`${apiOrigin}/api/v1/auth/sessions`, {
          method: "HEAD",
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          signal: probe.signal,
        });
        if (!current() || reachable.status >= 500) return;
        if (!(await session.resumeAfterDeviceAuthentication())) {
          if (current()) await discardRevokedOffline("login");
          return;
        }
        if (!current()) return;
        const verified = await verifyOfflineQueueScope(queue.scope, session);
        if (!current()) return;
        if (verified === "revoked") {
          await discardRevokedOffline("login");
          return;
        }
        if (verified !== "valid") return;
        if (!(await synchronizeQueue(queue, turn)) || !current()) return;
        setOfflineItems([]);
        prepareOffline(null);
        setCurrentSession(queue.scope.sessionId);
        setStage("agenda");
        live = false;
      } catch {
        // The queue stays encrypted and pending during a transient outage.
      } finally {
        clearTimeout(timeout);
        if (current()) retry = setTimeout(() => void reconnect(), 10_000);
      }
    }
    retry = setTimeout(() => void reconnect(), 3000);
    return () => {
      live = false;
      probe?.abort();
      clearTimeout(retry);
    };
  }, [stage, offlineQueue, transport, apiOrigin, offline, queuedSelection]);

  async function inspectQueueConflict(entry: QueueEntry) {
    if (!offlineQueue || busy) return;
    const turn = generation.current;
    setConflictReview(null);
    setFieldChoices({});
    setDeletionReview(null);
    setBusy(true);
    try {
      const server = await offlineQueue.coordinator.inspectConflict(entry.id);
      if (turn !== generation.current) return;
      if (server) setConflictReview({ entry, server });
      else setQueueMessage("unavailable");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }

  async function inspectQueuedDeletion(id: string) {
    if (!offlineQueue || busy) return;
    const turn = generation.current;
    setConflictReview(null);
    setDeletionReview(null);
    setBusy(true);
    try {
      const preview = await offlineQueue.coordinator.inspectDeletion(id);
      if (turn !== generation.current) return;
      if (preview) setDeletionReview({ id, preview });
      else setQueueMessage("unavailable");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }

  async function approveQueuedDeletion() {
    if (!offlineQueue || !deletionReview || busy) return;
    const turn = generation.current;
    const requestKey = randomUUID();
    setBusy(true);
    setDeletionReview(null);
    try {
      const approved = await offlineQueue.coordinator.confirmDeletion(
        deletionReview.id,
        {
          confirmed: true,
          version: deletionReview.preview.version,
          impactToken: deletionReview.preview.impactToken,
          successorId: requestKey.replaceAll("-", ""),
          requestKey,
        },
      );
      if (turn !== generation.current) return;
      if (!approved) {
        setQueueMessage("unavailable");
        return;
      }
      if (await synchronizeQueue(offlineQueue, turn)) await loadAppointments();
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }

  async function inspectQueuedApproval(entry: QueueEntry) {
    if (
      !transport ||
      !offlineQueue ||
      entry.action.action !== "prepareApproval" ||
      busy
    )
      return;
    const turn = generation.current;
    const draft = entry.action;
    setApprovalReview(null);
    setApprovalCode("");
    setBusy(true);
    try {
      const scope = await verifyOfflineQueueScope(
        offlineQueue.scope,
        transport,
      );
      if (turn !== generation.current) return;
      if (scope === "revoked") {
        await discardRevokedOffline("login");
        return;
      }
      const changes =
        scope === "valid" ? await readApprovalPreview(transport, draft) : null;
      if (turn !== generation.current) return;
      if (!changes) {
        setQueueMessage("unavailable");
        return;
      }
      setApprovalReview({
        id: entry.id,
        draft,
        changes,
        startKey: randomUUID(),
        verifyKey: randomUUID(),
      });
    } catch {
      if (turn === generation.current) setQueueMessage("unavailable");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }

  async function requestQueuedApprovalCode() {
    if (!transport || !approvalReview || busy || approvalReview.challengeId)
      return;
    const turn = generation.current;
    setBusy(true);
    try {
      const challengeId = await startOnlineApproval(
        transport,
        approvalReview.draft,
        approvalReview.startKey,
      );
      if (turn !== generation.current) return;
      if (challengeId) setApprovalReview({ ...approvalReview, challengeId });
      else setQueueMessage("unavailable");
    } catch {
      if (turn === generation.current) setQueueMessage("unavailable");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }

  async function applyQueuedApproval() {
    if (!transport || !offlineQueue || !approvalReview?.challengeId || busy)
      return;
    const code = approvalReview.sentCode ?? approvalCode.trim().toUpperCase();
    const turn = generation.current;
    setBusy(true);
    setApprovalReview({ ...approvalReview, sentCode: code });
    try {
      const applied = await confirmOnlineApproval(
        transport,
        approvalReview.draft,
        {
          challengeId: approvalReview.challengeId,
          requestKey: approvalReview.verifyKey,
          code,
        },
      );
      if (turn !== generation.current) return;
      if (applied === "applied") {
        setApprovalCode("");
        setApprovalReview(null);
        await offlineQueue.coordinator.discard(approvalReview.id);
        await readQueue(offlineQueue, turn);
        if (turn !== generation.current) return;
        setQueueMessage("approved");
        await loadAppointments();
      } else if (applied === "invalid") {
        setApprovalCode("");
        setApprovalReview({
          ...approvalReview,
          sentCode: undefined,
          verifyKey: randomUUID(),
        });
        setQueueMessage("unavailable");
      } else {
        setQueueMessage("unavailable");
      }
    } catch {
      if (turn === generation.current) setQueueMessage("unavailable");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }

  async function retryQueue() {
    if (!offlineQueue || !transport || busy) return;
    const turn = generation.current;
    setBusy(true);
    try {
      const verified = await verifyOfflineQueueScope(
        offlineQueue.scope,
        transport,
      );
      if (turn !== generation.current) return;
      if (verified === "revoked") {
        await discardRevokedOffline("login");
        return;
      }
      if (verified !== "valid") {
        if (turn === generation.current) setQueueMessage("unavailable");
        return;
      }
      setQueueMessage(null);
      if (await synchronizeQueue(offlineQueue, turn)) await loadAppointments();
    } catch {
      if (turn === generation.current) setQueueMessage("unavailable");
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }

  async function resolveQueueConflict(choice: "server" | "draft" | "combine") {
    if (!offlineQueue || !conflictReview || busy) return;
    const { entry, server } = conflictReview;
    const action = entry.action;
    const turn = generation.current;
    const requestKey = randomUUID();
    const keepServer = choice === "server";
    let successor: QueuedOwnedAction | null = null;
    if (!keepServer && server.version) {
      const identity = {
        requestKey,
        supersedes: undefined,
        state: "queued" as const,
        baseVersion: server.version,
      };
      if (action.action === "cancel" || action.action === "createComment") {
        successor = { ...action, ...identity };
      }
      if (action.action === "editComment" && server.commentVersion) {
        successor = {
          ...action,
          ...identity,
          commentVersion: server.commentVersion,
        };
      }
      if (
        action.action === "acknowledge" ||
        action.action === "completeAssignment" ||
        action.action === "prepareDelegation"
      ) {
        successor = { ...action, ...identity };
      }
      if (action.action === "edit" && server.appointment) {
        const current = readTimedPayload(server.appointment);
        const fields = compareOfflineEdit(conflictReview);
        const source =
          choice === "draft"
            ? fields.map(({ field, base, draft }) => ({
                field,
                source:
                  base === draft ? ("server" as const) : ("draft" as const),
              }))
            : fields.flatMap(({ field }) =>
                fieldChoices[field]
                  ? [{ field, source: fieldChoices[field] }]
                  : [],
              );
        const proposal = prepareManualTextProposal(
          fields,
          new Set(offlineEditableTextFields),
          source,
        );
        if (current && proposal) {
          const payload = readTimedPayload({
            ...current,
            ...Object.fromEntries(
              proposal.changes.map(({ field, value }) => [field, value]),
            ),
          });
          if (payload)
            successor = {
              ...action,
              ...identity,
              payload,
              baseText: {
                title: current.title,
                reason: current.reason,
                place: current.place,
              },
            };
        }
      }
    }
    if (!keepServer && !successor) {
      setQueueMessage("unavailable");
      return;
    }
    setBusy(true);
    try {
      const state = await offlineQueue.coordinator.resolveConflict(
        entry.id,
        successor
          ? {
              kind: "reprepare",
              confirmed: true,
              successorId: requestKey.replaceAll("-", ""),
              successor,
            }
          : { kind: "keepServer", confirmed: true },
      );
      if (turn !== generation.current) return;
      if (state !== "resolved") {
        setQueueMessage("unavailable");
        setConflictReview(null);
        return;
      }
      setConflictReview(null);
      if (keepServer) await readQueue(offlineQueue, turn);
      else if (!(await synchronizeQueue(offlineQueue, turn))) return;
      if (turn === generation.current) await loadAppointments();
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (stage !== "offline-agenda" || !offline) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let displayTimer: ReturnType<typeof setInterval> | undefined;
    async function inspect() {
      setOfflineRemainingMs(null);
      const lease = await offline?.checkLease();
      if (!live) return;
      if (lease?.state !== "valid") {
        offline?.lock();
        clearPrivate();
        setNotice("offline");
        setOfflineStatus("unavailable");
        setStage("locked");
        return;
      }
      const displayDeadline = performance.now() + lease.remainingMs;
      setOfflineRemainingMs(lease.remainingMs);
      displayTimer = setInterval(() => {
        setOfflineRemainingMs(Math.max(0, displayDeadline - performance.now()));
      }, 30_000);
      timer = setTimeout(() => {
        clearInterval(displayTimer);
        void inspect();
      }, Math.ceil(lease.remainingMs));
    }
    void inspect();
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(displayTimer);
    };
  }, [stage, offline]);
  async function signOut() {
    if (!transport) return;
    generation.current++;
    cleanupRequired.current = true;
    clearPrivate();
    setStage("cleanup");
    setBusy(true);
    setNotice(null);
    try {
      transport.lock();
      // The vault and refresh token both use Android's biometric prompt.
      // Finish the vault cleanup before asking SecureStore for the token.
      const clean = offline ? await offline.purge() : true;
      const revoked = await transport.signOut();
      if (!clean) {
        setNotice("cleanup");
        return;
      }
      cleanupRequired.current = false;
      setStage("login");
      if (!revoked) setNotice("logoutUnknown");
    } catch {
      setNotice("cleanup");
    } finally {
      setBusy(false);
    }
  }
  async function retryCleanup() {
    if (!transport) return;
    setBusy(true);
    try {
      await transport.purge();
      if (offline && !(await offline.purge())) {
        setNotice("cleanup");
        return;
      }
      cleanupRequired.current = false;
      setStage("login");
      setNotice("logoutUnknown");
    } catch {
      setNotice("cleanup");
    } finally {
      setBusy(false);
    }
  }
  const label = (key: string, value: string) => (
    <Text style={[themed.text, styles.meta]}>
      <Text style={styles.strong}>{key}: </Text>
      {value}
    </Text>
  );
  const button = (
    text: string,
    onPress: () => void,
    secondary = false,
    disabled = false,
    accessibleLabel?: string,
  ) => (
    <Pressable
      accessibilityLabel={accessibleLabel ?? text}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={onPress}
      style={[styles.button, secondary && styles.secondary]}
    >
      <Text
        style={[
          themed.text,
          secondary ? styles.secondaryText : styles.buttonText,
        ]}
      >
        {text}
      </Text>
    </Pressable>
  );
  const es = locale === "es-MX";
  const offlineMessage =
    offlineStatus === "saved"
      ? es
        ? "Copia cifrada guardada en este dispositivo."
        : "Encrypted copy saved on this device."
      : offlineStatus === "existing"
        ? es
          ? "Ya hay una copia cifrada en este dispositivo."
          : "An encrypted copy is already saved on this device."
        : offlineStatus === "unavailable"
          ? es
            ? "La copia local no está disponible. Conéctate para validar tu agenda."
            : "The local copy is unavailable. Connect to validate your agenda."
          : null;
  const fmt = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      hour12: true,
    }).format(new Date(value));
  const minutesRemaining = Math.floor((offlineRemainingMs ?? 0) / 60_000);
  const minutesSinceValidation = Math.floor(
    (OFFLINE_LEASE_MS - (offlineRemainingMs ?? 0)) / 60_000,
  );
  const expiryWarning = [1, 24, 48].find(
    (hours) => (offlineRemainingMs ?? Infinity) <= hours * 3_600_000,
  );
  const localCopyVisible =
    offlineRemainingMs !== null && offlineRemainingMs > 0;
  const duration = (minutes: number) => {
    if (minutes < 1) return es ? "menos de 1 min" : "less than 1 min";
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  };
  const queueState = {
    queued: es ? "Pendiente de sincronizar" : "Waiting to sync",
    sending: es ? "Enviando" : "Sending",
    uncertain: es ? "Confirmación pendiente" : "Waiting for confirmation",
    conflict: es ? "Conflicto por revisar" : "Conflict to review",
    rejected: es ? "Rechazado por el servidor" : "Rejected by the server",
    applied: es ? "Confirmado por el servidor" : "Confirmed by the server",
    submitted: es ? "Solicitud enviada" : "Request submitted",
    resolved: es ? "Conflicto resuelto" : "Conflict resolved",
  };
  const queueAction = {
    cancel: es ? "Cancelación" : "Cancellation",
    delete: es ? "Eliminación" : "Deletion",
    edit: es ? "Edición" : "Edit",
    create: es ? "Cita nueva" : "New appointment",
    acknowledge: es ? "Acuse" : "Acknowledgment",
    completeAssignment: es ? "Encargo realizado" : "Assignment completion",
    prepareDelegation: es ? "Delegación" : "Delegation",
    prepareApproval: es ? "Aprobación por revisar" : "Approval to review",
    createComment: es ? "Comentario nuevo" : "New comment",
    editComment: es ? "Edición de comentario" : "Comment edit",
    delegatedChange: es ? "Solicitud de cambio" : "Change request",
  };
  const offlineTextLabel = {
    title: es ? "Título" : "Title",
    reason: es ? "Motivo" : "Reason",
    place: es ? "Lugar" : "Place",
  };
  const conflictFields = compareOfflineEdit(conflictReview);
  const approvalCodeValid = /^[A-HJ-NP-Z2-9]{8}$/.test(
    approvalCode.trim().toUpperCase(),
  );
  const queuePanel = (online: boolean) =>
    (queueEntries.length > 0 || queueMessage) && (
      <View style={styles.panel}>
        <Text style={themed.text} accessibilityRole="header">
          {es ? "Cambios sin conexión" : "Offline changes"}
        </Text>
        {queueMessage && (
          <Text style={themed.text} accessibilityLiveRegion="polite">
            {queueMessage === "saved"
              ? es
                ? "Borrador cifrado pendiente de envío."
                : "Encrypted draft waiting to sync."
              : queueMessage === "rejected"
                ? es
                  ? "El servidor rechazó el cambio y se borró el borrador local."
                  : "The server rejected the change and the local draft was removed."
                : queueMessage === "approved"
                  ? es
                    ? "El servidor confirmó la aprobación."
                    : "The server confirmed the approval."
                  : es
                    ? "No se pudo comprobar o guardar el cambio."
                    : "Could not verify or save the change."}
          </Text>
        )}
        {queueEntries.map((entry) => (
          <View key={entry.id}>
            <Text style={themed.text}>
              {queueAction[entry.action.action]} ·{" "}
              {queueState[entry.action.state]}
            </Text>
            {online &&
              entry.action.action === "prepareApproval" &&
              entry.action.state === "queued" &&
              button(
                es ? "Revisar solicitud en línea" : "Review request online",
                () => void inspectQueuedApproval(entry),
                true,
              )}
            {online &&
              entry.action.action === "delete" &&
              ((entry.action.state === "queued" && !entry.action.impactToken) ||
                entry.action.state === "conflict") &&
              button(
                es
                  ? "Revisar impacto de eliminación"
                  : "Review deletion impact",
                () => void inspectQueuedDeletion(entry.id),
                true,
              )}
            {online &&
              entry.action.state === "conflict" &&
              button(
                es ? "Revisar conflicto" : "Review conflict",
                () => void inspectQueueConflict(entry),
                true,
                false,
                `${es ? "Revisar conflicto" : "Review conflict"} · ${queueAction[entry.action.action]}`,
              )}
          </View>
        ))}
        {online && approvalReview && (
          <View style={styles.panel}>
            <Text style={themed.text} accessibilityRole="header">
              {es ? "Revisar aprobación" : "Review approval"}
            </Text>
            {approvalReview.changes.map(({ field, current, proposed }) => (
              <View key={field}>
                <Text style={themed.text}>{offlineTextLabel[field]}</Text>
                <Text style={themed.text}>
                  {es ? "Valor actual" : "Current value"} · {current}
                </Text>
                <Text style={themed.text}>
                  {es ? "Valor solicitado" : "Requested value"} · {proposed}
                </Text>
              </View>
            ))}
            {approvalReview.challengeId ? (
              <>
                <TextInput
                  placeholderTextColor={palette.muted}
                  style={[themed.input, styles.input]}
                  accessibilityLabel={
                    es ? "Código de aprobación" : "Approval code"
                  }
                  value={approvalCode}
                  onChangeText={setApprovalCode}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  secureTextEntry
                  maxLength={8}
                  editable={!approvalReview.sentCode}
                />
                {button(
                  es ? "Confirmar aprobación" : "Confirm approval",
                  () => void applyQueuedApproval(),
                  false,
                  !approvalReview.sentCode && !approvalCodeValid,
                )}
              </>
            ) : (
              button(
                es ? "Solicitar código" : "Request code",
                () => void requestQueuedApprovalCode(),
              )
            )}
            {button(
              t.back,
              () => {
                setApprovalReview(null);
                setApprovalCode("");
              },
              true,
            )}
          </View>
        )}
        {online && deletionReview && (
          <View style={styles.panel}>
            <Text style={themed.text} accessibilityRole="header">
              {es ? "Confirmar eliminación" : "Confirm deletion"}
            </Text>
            {deletionReview.preview.title && (
              <Text style={themed.text}>{deletionReview.preview.title}</Text>
            )}
            <Text style={themed.text}>
              {es ? "Versión" : "Version"} {deletionReview.preview.version} ·{" "}
              {es ? "Encargos afectados" : "Affected assignments"}{" "}
              {deletionReview.preview.assignments}
            </Text>
            {button(
              es
                ? "Confirmar y enviar eliminación"
                : "Confirm and send deletion",
              () => void approveQueuedDeletion(),
            )}
            {button(t.back, () => setDeletionReview(null), true)}
          </View>
        )}
        {online &&
          queueEntries.some(({ action }) =>
            ["queued", "sending", "uncertain"].includes(action.state),
          ) &&
          button(
            es ? "Reintentar sincronización" : "Retry sync",
            () => void retryQueue(),
            true,
          )}
        {online && conflictReview && (
          <View style={styles.panel}>
            <Text style={themed.text} accessibilityRole="header">
              {es
                ? "Comparar con la versión actual"
                : "Compare with the current version"}
            </Text>
            <Text style={themed.text}>
              {queueAction[conflictReview.entry.action.action]}
            </Text>
            {typeof conflictReview.server.appointment?.title === "string" && (
              <Text style={themed.text}>
                {conflictReview.server.appointment.title}
              </Text>
            )}
            {"baseVersion" in conflictReview.entry.action && (
              <Text style={themed.text}>
                {es ? "Versión base" : "Base version"}{" "}
                {conflictReview.entry.action.baseVersion} ·{" "}
                {es ? "Versión actual" : "Current version"}{" "}
                {conflictReview.server.version ?? "—"}
              </Text>
            )}
            {(conflictReview.entry.action.action === "createComment" ||
              conflictReview.entry.action.action === "editComment") && (
              <Text style={themed.text}>
                {conflictReview.entry.action.text}
              </Text>
            )}
            {conflictReview.server.comment && (
              <Text style={themed.text}>
                {es ? "Comentario en el servidor" : "Server comment"} ·{" "}
                {conflictReview.server.comment.text}
              </Text>
            )}
            {conflictFields
              .filter(({ server, draft }) => server !== draft)
              .map(({ field, base, server, draft }) => (
                <View key={field}>
                  <Text style={[themed.text, styles.strong]}>
                    {offlineTextLabel[field]}
                  </Text>
                  <Text style={themed.text}>
                    {es ? "Valor base" : "Base value"} · {base}
                  </Text>
                  <Text style={themed.text}>
                    {es ? "Servidor" : "Server"} · {server}
                  </Text>
                  <Text style={themed.text}>
                    {es ? "Mi borrador" : "My draft"} · {draft}
                  </Text>
                  {button(
                    es ? "Usar valor del servidor" : "Use server value",
                    () =>
                      setFieldChoices({ ...fieldChoices, [field]: "server" }),
                    fieldChoices[field] !== "server",
                  )}
                  {button(
                    es ? "Usar valor de mi borrador" : "Use my draft value",
                    () =>
                      setFieldChoices({ ...fieldChoices, [field]: "draft" }),
                    fieldChoices[field] !== "draft",
                  )}
                </View>
              ))}
            {button(
              es ? "Conservar versión del servidor" : "Keep server version",
              () => void resolveQueueConflict("server"),
              true,
            )}
            {(conflictReview.entry.action.action === "cancel" ||
              conflictReview.entry.action.action === "createComment" ||
              conflictReview.entry.action.action === "editComment" ||
              conflictReview.entry.action.action === "acknowledge" ||
              conflictReview.entry.action.action === "completeAssignment" ||
              conflictReview.entry.action.action === "prepareDelegation" ||
              conflictFields.length > 0) &&
              button(
                es
                  ? "Proponer mi cambio en la versión actual"
                  : "Propose my change on the current version",
                () => void resolveQueueConflict("draft"),
                true,
              )}
            {conflictFields.length > 0 &&
              button(
                es
                  ? "Proponer combinación seleccionada"
                  : "Propose the selected combination",
                () => void resolveQueueConflict("combine"),
                true,
                !Object.values(fieldChoices).includes("draft"),
              )}
            {button(t.back, () => setConflictReview(null), true)}
          </View>
        )}
      </View>
    );
  if (
    stage === "locked" &&
    notice === "offline" &&
    offerOffline &&
    !busy &&
    !cleanupRequired.current
  ) {
    return (
      <ConnectionScreen
        locale={locale}
        scheme={scheme}
        changeLanguage={() => setLocale(es ? "en-US" : "es-MX")}
        toggleTheme={
          setPreference
            ? () => setPreference(scheme === "dark" ? "light" : "dark")
            : undefined
        }
        retry={unlock}
        openLocal={offline ? openOfflineAgenda : undefined}
        signIn={() => {
          generation.current++;
          transport?.lock();
          offline?.lock();
          clearPrivate();
          setNotice(null);
          setStage("login");
        }}
      />
    );
  }
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={styles.header}>
          <Image
            source={images.mark}
            style={styles.mark}
            resizeMode="contain"
            accessible={false}
            importantForAccessibility="no"
          />
          <View style={styles.brandBlock}>
            <Text
              accessibilityRole="header"
              style={[themed.text, styles.brand]}
            >
              {t.app}
            </Text>
            <Text style={[themed.text, styles.caption]}>
              {es ? "Tu agenda personal" : "Your personal agenda"}
            </Text>
          </View>
          {stage !== "agenda" && (
            <View style={styles.row}>
              {button("ES", () => setLocale("es-MX"), true)}
              {button("EN", () => setLocale("en-US"), true)}
            </View>
          )}
        </View>
        {notice && (
          <Text accessibilityRole="alert" style={[themed.text, styles.notice]}>
            {t[notice]}
          </Text>
        )}
        {busy && (
          <Text style={themed.text} accessibilityLiveRegion="polite">
            {t.busy}
          </Text>
        )}
        {offlineMessage && (
          <Text style={themed.text} accessibilityLiveRegion="polite">
            {offlineMessage}
          </Text>
        )}
        {stage === "cleanup" && (
          <View style={styles.panel}>
            <Text style={themed.text}>{t.cleanup}</Text>
            {button(t.retryCleanup, retryCleanup)}
          </View>
        )}
        {stage === "locked" && (
          <View style={styles.panel}>
            <Text style={[themed.text, styles.title]}>{t.locked}</Text>
            {!transport && <Text style={themed.text}>{t.config}</Text>}
            {button(t.unlock, unlock)}
            {offline &&
              offerOffline &&
              button(
                es ? "Abrir copia local" : "Open local copy",
                openOfflineAgenda,
                true,
              )}
          </View>
        )}
        {stage === "login" && (
          <View style={styles.panel}>
            <Text
              accessibilityRole="header"
              style={[themed.text, styles.title]}
            >
              {t.signIn}
            </Text>
            <Text style={themed.text}>{t.email}</Text>
            <TextInput
              placeholderTextColor={palette.muted}
              accessibilityLabel={t.email}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              style={[themed.input, styles.input]}
            />
            <Text style={themed.text}>{t.password}</Text>
            <TextInput
              placeholderTextColor={palette.muted}
              accessibilityLabel={t.password}
              secureTextEntry
              autoComplete="current-password"
              value={password}
              onChangeText={setPassword}
              style={[themed.input, styles.input]}
            />
            {button(t.signIn, () => start())}
            {button(
              t.registrationOpen,
              () => {
                clearPrivate();
                setNotice(null);
                setStage("registration");
              },
              true,
            )}
          </View>
        )}
        {stage === "registration" && transport && (
          <Registration
            locale={locale}
            session={transport}
            onBack={() => {
              clearPrivate();
              setNotice(null);
              setStage("login");
            }}
            onComplete={() => {
              clearPrivate();
              setNotice("registrationComplete");
              setStage("login");
            }}
            onInterrupted={() => setNotice("registrationUncertain")}
          />
        )}
        {stage === "code" && (
          <View style={styles.panel}>
            <Text
              accessibilityRole="header"
              style={[themed.text, styles.title]}
            >
              {t.verifyTitle}
            </Text>
            <Text style={themed.text}>{t.hint}</Text>
            <Text style={themed.text}>{t.code}</Text>
            <TextInput
              placeholderTextColor={palette.muted}
              accessibilityLabel={t.code}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={8}
              value={code}
              onChangeText={(value) => setCode(value.toUpperCase())}
              style={[themed.input, styles.input]}
            />
            {button(t.verify, () => verify())}
            {button(
              t.back,
              () => {
                clearPrivate();
                setStage("login");
              },
              true,
            )}
          </View>
        )}
        {stage === "selection" && (
          <View style={styles.panel}>
            <Text
              accessibilityRole="header"
              style={[themed.text, styles.title]}
            >
              {t.choose}
            </Text>
            {sessions.map((session) => (
              <View key={session.id}>
                {button(
                  session.deviceLabel || t.unnamed,
                  () => (challenge ? verify(session.id) : start(session.id)),
                  true,
                )}
              </View>
            ))}
            {button(
              t.back,
              () => {
                clearPrivate();
                setStage("login");
              },
              true,
            )}
          </View>
        )}
        {stage === "offline-agenda" && (
          <View style={styles.panel}>
            <Text
              accessibilityRole="header"
              style={[themed.text, styles.title]}
            >
              {es ? "Agenda sin conexión" : "Offline agenda"}
            </Text>
            <Text style={themed.text}>
              {es
                ? "Copia local sin verificación actual del servidor."
                : "Local copy without current server verification."}
            </Text>
            {localCopyVisible && (
              <Text style={themed.text}>
                {es
                  ? `Última validación hace ${duration(minutesSinceValidation)}. Quedan ${duration(minutesRemaining)}.`
                  : `Last validated ${duration(minutesSinceValidation)} ago. ${duration(minutesRemaining)} remaining.`}
              </Text>
            )}
            {localCopyVisible && expiryWarning !== undefined && (
              <Text style={themed.text} accessibilityLiveRegion="polite">
                {es
                  ? `La copia vence en ${expiryWarning} h o menos y se borrará de este dispositivo.`
                  : `This copy expires in ${expiryWarning} h or less and will be erased from this device.`}
              </Text>
            )}
            {localCopyVisible &&
              (offlineItems.length ? (
                offlineItems.map((item) => (
                  <View key={item.type + item.id}>
                    <Text style={themed.text}>
                      {item.title} ·{" "}
                      {item.type === "TIMED" ? fmt(item.starts) : item.starts}
                    </Text>
                    {offlineQueue && item.type === "TIMED" && (
                      <View style={[styles.row, styles.appointmentActions]}>
                        {button(
                          es ? "Preparar cancelación" : "Prepare cancellation",
                          () => prepareOffline({ item, action: "cancel" }),
                          true,
                          false,
                          `${es ? "Preparar cancelación" : "Prepare cancellation"} · ${item.title}`,
                        )}
                        {button(
                          es ? "Preparar eliminación" : "Prepare deletion",
                          () => prepareOffline({ item, action: "delete" }),
                          true,
                          false,
                          `${es ? "Preparar eliminación" : "Prepare deletion"} · ${item.title}`,
                        )}
                        {button(
                          es ? "Preparar comentario" : "Prepare comment",
                          () =>
                            prepareOffline({ item, action: "createComment" }),
                          true,
                          false,
                          `${es ? "Preparar comentario" : "Prepare comment"} · ${item.title}`,
                        )}
                        {item.draftBase &&
                          button(
                            es ? "Preparar edición" : "Prepare edit",
                            () => prepareOffline({ item, action: "edit" }),
                            true,
                            false,
                            `${es ? "Preparar edición" : "Prepare edit"} · ${item.title}`,
                          )}
                        {offlineQueue.assignees.length > 0 &&
                          button(
                            es ? "Preparar delegación" : "Prepare delegation",
                            () =>
                              prepareOffline({
                                item,
                                action: "prepareDelegation",
                              }),
                            true,
                          )}
                      </View>
                    )}
                    {offlineQueue &&
                      item.ownComments?.map((comment) => (
                        <View key={comment.id}>
                          <Text style={themed.text}>{comment.text}</Text>
                          {button(
                            es
                              ? "Preparar edición del comentario"
                              : "Prepare comment edit",
                            () =>
                              prepareOffline({
                                action: "editComment",
                                item,
                                comment,
                              }),
                            true,
                          )}
                        </View>
                      ))}
                    {offlineQueue &&
                      item.ownAssignments?.map((assignment) => (
                        <View key={assignment.id}>
                          {assignment.acknowledgment === "pending"
                            ? button(
                                es
                                  ? "Preparar acuse"
                                  : "Prepare acknowledgment",
                                () =>
                                  prepareOffline({
                                    action: "acknowledge",
                                    item,
                                    assignment,
                                  }),
                                true,
                              )
                            : button(
                                es
                                  ? "Preparar encargo realizado"
                                  : "Prepare assignment completion",
                                () =>
                                  prepareOffline({
                                    action: "completeAssignment",
                                    item,
                                    assignment,
                                  }),
                                true,
                              )}
                        </View>
                      ))}
                    {offlineQueue &&
                      item.pendingOwnerRequests?.map((requestId) => (
                        <View key={requestId}>
                          {button(
                            es ? "Preparar aprobación" : "Prepare approval",
                            () =>
                              prepareOffline({
                                action: "prepareApproval",
                                item,
                                requestId,
                              }),
                            true,
                          )}
                        </View>
                      ))}
                  </View>
                ))
              ) : (
                <Text style={themed.text}>{t.noAppointments}</Text>
              ))}
            {localCopyVisible &&
              offlineQueue?.calendarId &&
              button(
                es ? "Preparar cita privada" : "Prepare private appointment",
                () => prepareOffline({ action: "create" }),
                true,
              )}
            {localCopyVisible && queuedSelection && (
              <View style={styles.panel}>
                {queuedSelection.action !== "create" && (
                  <Text style={themed.text}>{queuedSelection.item.title}</Text>
                )}
                {queuedSelection.action === "delete" && (
                  <Text style={themed.text}>
                    {es
                      ? "Al conectar podrás revisar el impacto antes de enviar."
                      : "Review the impact after reconnecting before sending."}
                  </Text>
                )}
                {queuedSelection.action === "prepareApproval" && (
                  <Text style={themed.text}>
                    {es
                      ? "La solicitud requiere revisión y un código en línea antes de aprobar."
                      : "Review the request and enter a code online before approval."}
                  </Text>
                )}
                {queuedSelection.action === "prepareDelegation" &&
                  offlineQueue?.assignees.map((id) => (
                    <View key={id}>
                      {button(
                        id,
                        () => setOfflineAssignee(id),
                        offlineAssignee !== id,
                      )}
                    </View>
                  ))}
                {(queuedSelection.action === "create" ||
                  queuedSelection.action === "edit") &&
                  offlineEditableTextFields.map((field) => (
                    <View key={field}>
                      <Text style={themed.text}>{offlineTextLabel[field]}</Text>
                      <TextInput
                        placeholderTextColor={palette.muted}
                        accessibilityLabel={offlineTextLabel[field]}
                        style={[themed.input, styles.input]}
                        value={offlineText[field]}
                        maxLength={4096}
                        onChangeText={(value) =>
                          setOfflineText((draft) => ({
                            ...draft,
                            [field]: value,
                          }))
                        }
                      />
                    </View>
                  ))}
                {queuedSelection.action === "create" && (
                  <>
                    <Text style={themed.text}>
                      {es
                        ? "Inicio con zona horaria en formato ISO 8601"
                        : "Start with time zone in ISO 8601 format"}
                    </Text>
                    <TextInput
                      placeholderTextColor={palette.muted}
                      accessibilityLabel={
                        es ? "Inicio con zona horaria" : "Start with time zone"
                      }
                      style={[themed.input, styles.input]}
                      value={offlineStart}
                      onChangeText={setOfflineStart}
                      placeholder="2027-01-12T09:30:00-06:00"
                      autoCapitalize="none"
                    />
                    <View style={[styles.row, styles.appointmentActions]}>
                      {button(
                        "Virtual",
                        () => setOfflineModality("VIRTUAL"),
                        offlineModality !== "VIRTUAL",
                      )}
                      {button(
                        es ? "Teléfono" : "Phone",
                        () => setOfflineModality("PHONE"),
                        offlineModality !== "PHONE",
                      )}
                      {button(
                        es ? "Presencial" : "In person",
                        () => setOfflineModality("IN_PERSON"),
                        offlineModality !== "IN_PERSON",
                      )}
                    </View>
                    {offlineModality === "IN_PERSON" && (
                      <TextInput
                        placeholderTextColor={palette.muted}
                        accessibilityLabel={es ? "Dirección" : "Address"}
                        style={[themed.input, styles.input]}
                        value={offlineAddress}
                        onChangeText={setOfflineAddress}
                        maxLength={4096}
                      />
                    )}
                  </>
                )}
                {(queuedSelection.action === "createComment" ||
                  queuedSelection.action === "editComment") && (
                  <TextInput
                    placeholderTextColor={palette.muted}
                    accessibilityLabel={
                      es ? "Comentario local" : "Local comment"
                    }
                    style={[themed.input, styles.input]}
                    value={offlineComment}
                    onChangeText={setOfflineComment}
                    multiline
                    maxLength={4096}
                  />
                )}
                {button(
                  queuedSelection.action === "cancel"
                    ? es
                      ? "Guardar cancelación pendiente"
                      : "Save pending cancellation"
                    : queuedSelection.action === "createComment" ||
                        queuedSelection.action === "editComment"
                      ? es
                        ? "Guardar comentario pendiente"
                        : "Save pending comment"
                      : es
                        ? "Guardar borrador pendiente"
                        : "Save pending draft",
                  () => void saveOfflineAction(),
                  false,
                  (queuedSelection.action === "prepareDelegation" &&
                    !offlineAssignee) ||
                    ((queuedSelection.action === "createComment" ||
                      queuedSelection.action === "editComment") &&
                      !offlineComment.trim()),
                )}
                {button(t.back, () => prepareOffline(null), true)}
              </View>
            )}
            {localCopyVisible && queuePanel(false)}
            {button(
              t.unlock,
              () => {
                offline?.lock();
                clearPrivate();
                setStage("locked");
              },
              true,
            )}
            {button(t.signOut, signOut, true)}
          </View>
        )}
        {stage === "agenda" && (
          <>
            {editor === "create" && transport && (
              <View style={page === "agenda" ? styles.panel : styles.hidden}>
                {createKind === null && (
                  <>
                    <Text
                      accessibilityRole="header"
                      style={[themed.text, styles.subtitle]}
                    >
                      {es ? "Nueva cita" : "New appointment"}
                    </Text>
                    <ActionButton
                      scheme={scheme}
                      label={es ? "Con hora" : "Timed"}
                      tone="primary"
                      onPress={() => setCreateKind("TIMED")}
                    />
                    <ActionButton
                      scheme={scheme}
                      label={es ? "Solo fecha" : "Date only"}
                      onPress={() => setCreateKind("DATE_ONLY")}
                    />
                    <ActionButton
                      scheme={scheme}
                      label={es ? "Todo el día" : "All day"}
                      onPress={() => setCreateKind("ALL_DAY")}
                    />
                    <ActionButton
                      scheme={scheme}
                      label={es ? "Volver" : "Back"}
                      onPress={() => setEditor(null)}
                    />
                  </>
                )}
                {createKind === "TIMED" && (
                  <AppointmentEditor
                    locale={locale}
                    mode="create"
                    calendarId={calendarId}
                    appointment={null}
                    session={transport}
                    onClose={() => setEditor(null)}
                    onUnauthorized={() => void discardRevokedOffline()}
                    onChanged={() => {
                      setAppointment(null);
                      void loadAppointments();
                    }}
                  />
                )}
                {createKind !== null && createKind !== "TIMED" && (
                  <CivilAppointments
                    key={createKind}
                    locale={locale}
                    calendarId={calendarId}
                    createOnly={createKind}
                    session={transport}
                    onClose={() => setEditor(null)}
                    onCreated={() => {
                      setCivilRevision((revision) => revision + 1);
                      void loadAppointments();
                    }}
                    onUnauthorized={() => void discardRevokedOffline()}
                  />
                )}
              </View>
            )}
            <View
              style={
                page === "agenda" && editor !== "create"
                  ? styles.page
                  : styles.hidden
              }
            >
              <View style={styles.heading}>
                <View>
                  <Text
                    accessibilityRole="header"
                    style={[themed.text, styles.title]}
                  >
                    {es ? "Tu agenda" : "Your agenda"}
                  </Text>
                  <Text style={[themed.text, styles.caption]}>
                    {es ? "Agenda personal" : "Personal agenda"}
                  </Text>
                </View>
                {button(
                  `＋ ${es ? "Cita" : "Appointment"}`,
                  () => {
                    setCreateKind(null);
                    setEditor("create");
                  },
                  false,
                  editor !== null ||
                    assignOpen ||
                    privacyOpen ||
                    shareOpen ||
                    remindersOpen,
                )}
              </View>
              {page === "agenda" && editor !== "create" && (
                <AgendaBanner locale={locale} />
              )}
              {queuePanel(true)}
              {offline &&
                button(
                  es
                    ? "Guardar copia para usar sin conexión"
                    : "Save a copy for offline use",
                  saveOfflineAgenda,
                  true,
                )}
              {transport && (
                <CalendarViews
                  civilRevision={civilRevision}
                  locale={locale}
                  session={transport}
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
                    void find(id);
                  }}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
              )}
              <View style={styles.panel}>
                <Text
                  accessibilityRole="header"
                  style={[themed.text, styles.subtitle]}
                >
                  {t.listTitle}
                </Text>
                {listStatus === "loading" && (
                  <Text style={themed.text} accessibilityLiveRegion="polite">
                    {t.loadingList}
                  </Text>
                )}
                {listStatus === "error" && (
                  <>
                    <Text style={themed.text} accessibilityRole="alert">
                      {t.listError}
                    </Text>
                    {button(t.continue, () => void loadAppointments(), true)}
                  </>
                )}
                {listStatus === "ready" && appointments.length === 0 && (
                  <Text style={themed.text}>{t.noAppointments}</Text>
                )}
                {appointments.map((item) => (
                  <View key={item.id}>
                    {button(
                      `${item.title} · ${fmt(item.startsAt)}${item.cancelledAt ? ` · ${t.cancelled}` : ""}${item.completedAt ? ` · ${t.completed}` : ""}`,
                      () => {
                        setIdentifier(item.id);
                        void find(item.id);
                      },
                      true,
                      editor !== null ||
                        assignOpen ||
                        privacyOpen ||
                        shareOpen ||
                        remindersOpen,
                    )}
                  </View>
                ))}
                {cursor &&
                  listStatus === "ready" &&
                  button(
                    t.loadMore,
                    () => void loadAppointments(cursor),
                    true,
                    editor !== null ||
                      assignOpen ||
                      privacyOpen ||
                      shareOpen ||
                      remindersOpen,
                  )}
              </View>
              <View style={styles.panel}>
                <Text
                  accessibilityRole="header"
                  style={[themed.text, styles.subtitle]}
                >
                  {t.detail}
                </Text>
                {button(
                  editorStrings[locale].create,
                  () => {
                    setCreateKind(null);
                    setEditor("create");
                  },
                  false,
                  editor !== null ||
                    assignOpen ||
                    privacyOpen ||
                    shareOpen ||
                    remindersOpen,
                )}
                <Text style={themed.text}>{t.id}</Text>
                <TextInput
                  placeholderTextColor={palette.muted}
                  accessibilityLabel={t.id}
                  autoCapitalize="none"
                  value={identifier}
                  onChangeText={setIdentifier}
                  style={[themed.input, styles.input]}
                />
                {button(
                  t.search,
                  () => void find(),
                  false,
                  editor !== null ||
                    assignOpen ||
                    privacyOpen ||
                    shareOpen ||
                    remindersOpen,
                )}
                {appointment && (
                  <View>
                    <Text style={[themed.text, styles.subtitle]}>
                      {appointment.title}
                    </Text>
                    {appointment.cancelledAt && (
                      <Text style={themed.text}>{t.cancelled}</Text>
                    )}
                    {appointment.completedAt && (
                      <Text style={themed.text}>{t.completed}</Text>
                    )}
                    {label(t.start, fmt(appointment.startsAt))}
                    {label(
                      t.end,
                      appointment.endsAt ? fmt(appointment.endsAt) : t.noEnd,
                    )}
                    {label(t.reason, appointment.reason)}
                    {label(t.place, appointment.place)}
                    {appointment.meetingLink &&
                      label(
                        locale === "es-MX"
                          ? "Enlace de reunión"
                          : "Meeting link",
                        appointment.meetingLink,
                      )}
                    {appointment.phoneNumber &&
                      label(
                        locale === "es-MX" ? "Teléfono" : "Phone number",
                        appointment.phoneNumber,
                      )}
                    {appointment.customModalityName &&
                      label(
                        locale === "es-MX" ? "Modalidad" : "Modality",
                        appointment.customModalityName,
                      )}
                    {!appointment.cancelledAt && !appointment.completedAt && (
                      <View style={[styles.row, styles.appointmentActions]}>
                        {button(
                          locale === "es-MX" ? "Recordatorios" : "Reminders",
                          () => setRemindersOpen(true),
                          true,
                          editor !== null ||
                            assignOpen ||
                            privacyOpen ||
                            shareOpen ||
                            remindersOpen,
                        )}
                        {button(
                          editorStrings[locale].edit,
                          () => setEditor("edit"),
                          false,
                          editor !== null ||
                            assignOpen ||
                            privacyOpen ||
                            shareOpen ||
                            remindersOpen,
                        )}
                        {button(
                          es ? "Más acciones" : "More actions",
                          () => setDetailActionsOpen((open) => !open),
                          true,
                          editor !== null ||
                            assignOpen ||
                            privacyOpen ||
                            shareOpen ||
                            remindersOpen,
                        )}
                        {detailActionsOpen && (
                          <View style={styles.actionGroup}>
                            {appointment.visibility === "PRIVATE" &&
                              button(
                                locale === "es-MX"
                                  ? "Compartir cita"
                                  : "Share appointment",
                                () => {
                                  setDetailActionsOpen(false);
                                  setShareOpen(true);
                                },
                                true,
                                editor !== null ||
                                  assignOpen ||
                                  privacyOpen ||
                                  shareOpen ||
                                  remindersOpen,
                              )}
                            {appointment.visibility === "SHARED" &&
                              button(
                                locale === "es-MX"
                                  ? "Hacer privada"
                                  : "Make private",
                                () => {
                                  setDetailActionsOpen(false);
                                  setPrivacyOpen(true);
                                },
                                true,
                                editor !== null ||
                                  assignOpen ||
                                  privacyOpen ||
                                  shareOpen ||
                                  remindersOpen,
                              )}
                            {button(
                              assignmentMessages[locale].assign,
                              () => {
                                setDetailActionsOpen(false);
                                setAssignOpen(true);
                              },
                              true,
                              editor !== null ||
                                assignOpen ||
                                privacyOpen ||
                                shareOpen ||
                                remindersOpen,
                            )}
                            {button(
                              editorStrings[locale].complete,
                              () => {
                                setDetailActionsOpen(false);
                                setEditor("complete");
                              },
                              true,
                              editor !== null ||
                                assignOpen ||
                                privacyOpen ||
                                shareOpen ||
                                remindersOpen,
                            )}
                            {button(
                              editorStrings[locale].cancel,
                              () => {
                                setDetailActionsOpen(false);
                                setEditor("cancel");
                              },
                              true,
                              editor !== null ||
                                assignOpen ||
                                privacyOpen ||
                                shareOpen ||
                                remindersOpen,
                            )}
                            {button(
                              editorStrings[locale].delete,
                              () => {
                                setDetailActionsOpen(false);
                                setEditor("delete");
                              },
                              true,
                              editor !== null ||
                                assignOpen ||
                                privacyOpen ||
                                shareOpen ||
                                remindersOpen,
                            )}
                          </View>
                        )}
                      </View>
                    )}
                    {transport && (
                      <Comments
                        key={`${appointment.id}-${appointment.version}`}
                        locale={locale}
                        session={transport}
                        appointmentId={appointment.id}
                        appointmentVersion={appointment.version}
                        onUnauthorized={() => void discardRevokedOffline()}
                        onScopeLost={() => {
                          setAppointment(null);
                          setNotice("notFound");
                        }}
                      />
                    )}
                  </View>
                )}
                {appointment &&
                  !appointment.cancelledAt &&
                  (appointment.completedAt ||
                    (appointment.endsAt &&
                      Date.parse(appointment.endsAt) < Date.now())) &&
                  transport && (
                    <HistoricalCorrection
                      key={appointment.id}
                      locale={locale}
                      session={transport}
                      appointment={appointment}
                      onChanged={() => {
                        setAppointment(null);
                        void loadAppointments();
                      }}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                  )}
                {appointment && transport && (
                  <AppointmentRevisions
                    key={appointment.id}
                    locale={locale}
                    session={transport}
                    appointmentId={appointment.id}
                    onUnauthorized={() => void discardRevokedOffline()}
                  />
                )}
                {remindersOpen && appointment && transport && (
                  <ReminderPanel
                    key={appointment.id}
                    locale={locale}
                    session={transport}
                    appointmentId={appointment.id}
                    revision={appointment.version}
                    onClose={() => setRemindersOpen(false)}
                    onUnauthorized={() => void discardRevokedOffline()}
                  />
                )}
                {shareOpen && appointment && transport && (
                  <ShareAppointment
                    key={appointment.id}
                    locale={locale}
                    session={transport}
                    appointmentId={appointment.id}
                    version={appointment.version}
                    onClose={() => setShareOpen(false)}
                    onUnauthorized={() => void discardRevokedOffline()}
                    onChanged={() => {
                      setShareOpen(false);
                      setAppointment(null);
                      void loadAppointments();
                    }}
                  />
                )}
                {privacyOpen && appointment && transport && (
                  <PrivatizeAppointment
                    key={appointment.id}
                    locale={locale}
                    session={transport}
                    appointmentId={appointment.id}
                    onClose={() => setPrivacyOpen(false)}
                    onUnauthorized={() => void discardRevokedOffline()}
                    onChanged={() => {
                      setPrivacyOpen(false);
                      setAppointment(null);
                      void loadAppointments();
                    }}
                  />
                )}
                {assignOpen && appointment && transport && (
                  <AssignResponsible
                    locale={locale}
                    session={transport}
                    appointmentId={appointment.id}
                    baseVersion={appointment.version}
                    onClose={() => setAssignOpen(false)}
                    onUnauthorized={() => void discardRevokedOffline()}
                    onChanged={() => {
                      setAssignOpen(false);
                      setAppointment(null);
                      setNotice("assignmentComplete");
                      void loadAppointments();
                    }}
                  />
                )}
                {editor && editor !== "create" && transport && (
                  <AppointmentEditor
                    key={editor}
                    locale={locale}
                    mode={editor}
                    calendarId={calendarId}
                    appointment={appointment}
                    session={transport}
                    onClose={() => setEditor(null)}
                    onUnauthorized={() => void discardRevokedOffline()}
                    onChanged={() => {
                      setAppointment(null);
                      void loadAppointments();
                    }}
                  />
                )}
              </View>
            </View>
            {transport && (
              <>
                <View
                  style={
                    page === "agenda" && editor !== "create"
                      ? styles.page
                      : styles.hidden
                  }
                >
                  <Text
                    accessibilityRole="header"
                    style={[themed.text, styles.subtitle]}
                  >
                    {es ? "Herramientas de agenda" : "Agenda tools"}
                  </Text>
                  <View style={[styles.row, styles.appointmentActions]}>
                    {(
                      [
                        ["text", es ? "Buscar por texto" : "Search by text"],
                        ["dates", es ? "Buscar por fechas" : "Search by date"],
                        [
                          "civil",
                          es
                            ? "Citas sin hora y series"
                            : "Date-only appointments and series",
                        ],
                        ["deleted", es ? "Papelera" : "Trash"],
                      ] as const
                    ).map(([value, label]) => (
                      <ActionButton
                        scheme={scheme}
                        key={value}
                        label={label}
                        tone={agendaTool === value ? "primary" : "secondary"}
                        onPress={() =>
                          setAgendaTool((current) =>
                            current === value ? "none" : value,
                          )
                        }
                      />
                    ))}
                  </View>
                  <View
                    style={agendaTool === "text" ? styles.page : styles.hidden}
                  >
                    <AppointmentSearch
                      locale={locale}
                      session={transport}
                      openDisabled={
                        busy ||
                        editor !== null ||
                        assignOpen ||
                        privacyOpen ||
                        shareOpen ||
                        remindersOpen
                      }
                      onOpenTimed={(id) => {
                        setAgendaTool("none");
                        setIdentifier(id);
                        void find(id);
                      }}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                  </View>
                  <View
                    style={agendaTool === "dates" ? styles.page : styles.hidden}
                  >
                    <DateRangeSearch
                      locale={locale}
                      session={transport}
                      openDisabled={
                        busy ||
                        editor !== null ||
                        assignOpen ||
                        privacyOpen ||
                        shareOpen ||
                        remindersOpen
                      }
                      onOpenTimed={(id) => {
                        setAgendaTool("none");
                        setIdentifier(id);
                        void find(id);
                      }}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                  </View>
                  <View
                    style={agendaTool === "civil" ? styles.page : styles.hidden}
                  >
                    <CivilAppointments
                      locale={locale}
                      calendarId={calendarId}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                  </View>
                  <View
                    style={
                      agendaTool === "deleted" ? styles.page : styles.hidden
                    }
                  >
                    <DeletedAppointments
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                      onChanged={() => {
                        setAppointment(null);
                        void loadAppointments();
                      }}
                    />
                  </View>
                </View>
                <View style={page === "requests" ? styles.page : styles.hidden}>
                  <Text
                    accessibilityRole="header"
                    style={[themed.text, styles.title]}
                  >
                    {es ? "Equipo" : "Team"}
                  </Text>
                  <Text style={[themed.text, styles.caption]}>
                    {es
                      ? "Revisa las propuestas de cambio."
                      : "Review change proposals."}
                  </Text>
                  <View style={[styles.row, styles.appointmentActions]}>
                    <ActionButton
                      scheme={scheme}
                      label={
                        es
                          ? "Solicitudes y colaboración"
                          : "Requests and collaboration"
                      }
                      tone={teamPanel === "requests" ? "primary" : "secondary"}
                      onPress={() => setTeamPanel("requests")}
                    />
                    <ActionButton
                      scheme={scheme}
                      label={es ? "Colaboración" : "Collaboration"}
                      tone={teamPanel === "links" ? "primary" : "secondary"}
                      onPress={() => setTeamPanel("links")}
                    />
                    <ActionButton
                      scheme={scheme}
                      label={es ? "Citas de equipo" : "Team appointments"}
                      tone={
                        teamPanel === "appointments" ? "primary" : "secondary"
                      }
                      onPress={() => setTeamPanel("appointments")}
                    />
                  </View>
                  <View
                    style={
                      teamPanel === "requests" ? styles.page : styles.hidden
                    }
                  >
                    <Collaboration
                      area="requests"
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                  </View>
                  <View
                    style={teamPanel === "links" ? styles.page : styles.hidden}
                  >
                    <Collaboration
                      area="links"
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                  </View>
                  <View
                    style={
                      teamPanel === "appointments" ? styles.page : styles.hidden
                    }
                  >
                    <SharedAgenda
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                    <AssignmentPanel
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                      onChanged={() => {
                        setAppointment(null);
                        void loadAppointments();
                      }}
                    />
                  </View>
                </View>
                <View
                  style={page === "notifications" ? styles.page : styles.hidden}
                >
                  <Text
                    accessibilityRole="header"
                    style={[themed.text, styles.title]}
                  >
                    {es ? "Avisos" : "Notifications"}
                  </Text>
                  <Text style={[themed.text, styles.caption]}>
                    {es
                      ? "Recordatorios y novedades de tu agenda."
                      : "Reminders and updates from your agenda."}
                  </Text>
                  <NotificationInbox
                    locale={locale}
                    session={transport}
                    onUnauthorized={() => void discardRevokedOffline()}
                  />
                </View>
                <View style={page === "settings" ? styles.page : styles.hidden}>
                  <Text
                    accessibilityRole="header"
                    style={[themed.text, styles.title]}
                  >
                    {es ? "Configuración" : "Settings"}
                  </Text>
                  <Text style={[themed.text, styles.caption]}>
                    {es
                      ? "Ajusta tu experiencia en este dispositivo."
                      : "Adjust your experience on this device."}
                  </Text>
                  <View
                    accessibilityRole="tablist"
                    style={[styles.row, styles.appointmentActions]}
                  >
                    {(
                      [
                        ["general", "General"],
                        ["reminders", es ? "Recordatorios" : "Reminders"],
                        ["catalogs", es ? "Organización" : "Organization"],
                        [
                          "security",
                          es ? "Cuenta y seguridad" : "Account and security",
                        ],
                      ] as const
                    ).map(([id, label]) => (
                      <Pressable
                        key={id}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: settingsPanel === id }}
                        onPress={() => setSettingsPanel(id)}
                        style={[
                          styles.button,
                          styles.secondary,
                          settingsPanel === id && styles.navItemSelected,
                        ]}
                      >
                        <Text style={[themed.text, styles.secondaryText]}>
                          {label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <View
                    style={
                      settingsPanel === "general" ? styles.page : styles.hidden
                    }
                  >
                    <View style={styles.panel}>
                      <Text style={[themed.text, styles.subtitle]}>
                        {t.language}
                      </Text>
                      <View style={styles.row}>
                        {button("Español", () => setLocale("es-MX"), true)}
                        {button("English", () => setLocale("en-US"), true)}
                      </View>
                      {setPreference && (
                        <>
                          <Text
                            accessibilityRole="header"
                            style={styles.subtitle}
                          >
                            {es ? "Apariencia" : "Appearance"}
                          </Text>
                          <View style={[styles.row, styles.appointmentActions]}>
                            {(
                              [
                                ["system", es ? "Sistema" : "System"],
                                ["light", es ? "Claro" : "Light"],
                                ["dark", es ? "Oscuro" : "Dark"],
                              ] as const
                            ).map(([value, label]) => (
                              <Pressable
                                key={value}
                                accessibilityRole="radio"
                                accessibilityState={{
                                  checked: preference === value,
                                }}
                                onPress={() => setPreference(value)}
                                style={[
                                  styles.button,
                                  styles.secondary,
                                  value === preference &&
                                    styles.navItemSelected,
                                ]}
                              >
                                <Text style={styles.secondaryText}>
                                  {label}
                                </Text>
                              </Pressable>
                            ))}
                          </View>
                        </>
                      )}
                    </View>
                    <Availability
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                  </View>
                  <View
                    style={
                      settingsPanel === "reminders"
                        ? styles.page
                        : styles.hidden
                    }
                  >
                    <ReminderPreferences
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                  </View>
                  <View
                    style={
                      settingsPanel === "catalogs" ? styles.page : styles.hidden
                    }
                  >
                    <CustomModalities
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                    <Categories
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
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
                  </View>
                  <View
                    style={
                      settingsPanel === "security" ? styles.page : styles.hidden
                    }
                  >
                    <PushConsent
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                    <SessionManager
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                    <RecoveryCodes
                      locale={locale}
                      session={transport}
                      onUnauthorized={() => void discardRevokedOffline()}
                    />
                    {button(t.signOut, signOut, true)}
                  </View>
                </View>
              </>
            )}
            <View style={page === "assistant" ? styles.page : styles.hidden}>
              <Text
                accessibilityRole="header"
                style={[themed.text, styles.title]}
              >
                {"Ari"}
              </Text>
              <View style={styles.panel}>
                <Text style={[themed.text, styles.subtitle]}>
                  {es ? "Asistente de agenda" : "Agenda assistant"}
                </Text>
                <Text style={[themed.text, styles.caption]}>
                  {es
                    ? "El asistente aún no está disponible en esta aplicación. Puedes crear una cita desde tu agenda."
                    : "The assistant is not yet available in this app. You can create an appointment from your agenda."}
                </Text>
                {button(
                  es ? "Ir a la agenda" : "Go to agenda",
                  () => setPage("agenda"),
                  true,
                )}
              </View>
            </View>
          </>
        )}
      </ScrollView>
      {stage === "agenda" && (
        <View
          style={styles.navigation}
          accessibilityRole="tablist"
          accessibilityLabel={es ? "Navegación principal" : "Main navigation"}
        >
          {(
            [
              ["agenda", "▦", es ? "Agenda" : "Agenda"],
              ["requests", "▤", es ? "Equipo" : "Team"],
              ["notifications", "♧", es ? "Avisos" : "Alerts"],
              ["assistant", "✧", "Ari"],
              ["settings", "⚙", es ? "Configuración" : "Settings"],
            ] as const
          ).map(([id, icon, text]) => (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityLabel={text}
              accessibilityState={{ selected: page === id }}
              onPress={() => setPage(id)}
              style={[styles.navItem, page === id && styles.navItemSelected]}
            >
              <Text
                style={[
                  themed.text,
                  [styles.navIcon, page === id && styles.navActive],
                ]}
              >
                {icon}
              </Text>
              <Text
                style={[
                  themed.text,
                  [styles.navText, page === id && styles.navActive],
                ]}
              >
                {text}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </SafeAreaView>
  );
}

const { layout, radius, space, type } = designTokens;

const stylesByScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: palette.canvas },
    page: { gap: 16 },
    hidden: { display: "none" },
    mark: { width: 38, height: 38 },
    brandBlock: { flex: 1 },
    caption: { color: palette.muted, fontSize: 13, lineHeight: 19 },
    navigation: {
      flexDirection: "row",
      flexWrap: "wrap",
      borderTopWidth: layout.borderWidth,
      borderColor: palette.divider,
      paddingHorizontal: space.xs,
      paddingVertical: space.sm,
      backgroundColor: palette.rail,
    },
    navItem: {
      flex: 1,
      minWidth: layout.touch,
      minHeight: layout.touch,
      paddingVertical: space.xs,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: radius.control,
    },
    navItemSelected: { backgroundColor: palette.secondary },
    navIcon: { fontSize: type.title, color: palette.muted },
    navText: {
      fontSize: type.caption,
      lineHeight: type.lineCaption,
      color: palette.muted,
      textAlign: "center",
    },
    navActive: { color: palette.onSecondary, fontWeight: "700" },
    content: { padding: 20, gap: 16 },
    header: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      gap: 11,
    },
    brand: { fontSize: 15, fontWeight: "700", color: palette.text },
    row: { flexDirection: "row", alignItems: "center", gap: 8 },
    appointmentActions: { flexWrap: "wrap" },
    actionGroup: { flexBasis: "100%", gap: space.sm },
    panel: {
      backgroundColor: palette.surface,
      borderColor: palette.divider,
      borderWidth: layout.borderWidth,
      borderRadius: radius.panel,
      padding: space.lg,
      gap: space.md,
    },
    title: { fontSize: type.section, fontWeight: "700", color: palette.text },
    subtitle: { fontSize: type.title, fontWeight: "700", color: palette.text },
    input: {
      borderWidth: layout.borderWidth,
      borderColor: palette.border,
      borderRadius: radius.control,
      minHeight: layout.touch,
      paddingHorizontal: space.md,
      color: palette.text,
    },
    button: {
      minHeight: layout.touch,
      minWidth: layout.touch,
      backgroundColor: palette.primary,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: radius.control,
      alignItems: "center",
      justifyContent: "center",
    },
    buttonText: { color: palette.onPrimary, fontWeight: "700" },
    secondary: {
      backgroundColor: palette.surface,
      borderColor: palette.border,
      borderWidth: layout.borderWidth,
    },
    secondaryText: { color: palette.text, fontWeight: "600" },
    notice: {
      padding: space.md,
      borderLeftWidth: 3,
      borderColor: palette.border,
      backgroundColor: palette.infoSurface,
      color: palette.text,
    },
    heading: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: space.sm,
    },
    grid: { flexDirection: "row", flexWrap: "wrap" },
    day: {
      width: "14.2857%",
      textAlign: "center",
      minHeight: 36,
      color: palette.text,
    },
    dayCell: { width: "14.2857%", minHeight: 36, padding: 2 },
    dayText: { textAlign: "center", color: palette.text },
    eventText: { fontSize: 10, color: palette.text },
    meta: { color: palette.text, paddingTop: 5 },
    strong: { fontWeight: "700" },
  }),
);
