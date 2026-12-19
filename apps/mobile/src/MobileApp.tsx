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
import { createAndroidOfflineSnapshot } from "./offline/sqlcipher-candidate";
import { createOwnAgendaScopeRevalidator } from "./offline/android-persistent-clock-candidate";
import {
  OFFLINE_LEASE_MS,
  loadOwnAgendaSnapshot,
  type OfflineSnapshotItem,
} from "./offline/policy";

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

/** API origin is explicitly configured by the host; no production default. */
export function MobileApp({ apiOrigin }: { apiOrigin: string }) {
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
  const generation = useRef(0);
  const detailRequest = useRef(0);
  const cleanupRequired = useRef(false);
  const [offerOffline, setOfferOffline] = useState(false);
  const [offlineItems, setOfflineItems] = useState<OfflineSnapshotItem[]>([]);
  const [offlineStatus, setOfflineStatus] = useState<
    "saved" | "existing" | "unavailable" | null
  >(null);
  const [offlineRemainingMs, setOfflineRemainingMs] = useState<number | null>(
    null,
  );
  function clearPrivate() {
    detailRequest.current++;
    setOfferOffline(false);
    setOfflineItems([]);
    setOfflineStatus(null);
    setOfflineRemainingMs(null);
    setEmail("");
    setPassword("");
    setCode("");
    setChallenge(null);
    setSessions([]);
    setCurrentSession("");
    setIdentifier("");
    setAppointment(null);
    setEditor(null);
    setAssignOpen(false);
    setPrivacyOpen(false);
    setShareOpen(false);
    setRemindersOpen(false);
    setAppointments([]);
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
  async function start() {
    if (!transport || !email || !password) return;
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    try {
      const response = await transport.start(email, password);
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
      const now = new Date();
      const today = [
        now.getFullYear().toString().padStart(4, "0"),
        (now.getMonth() + 1).toString().padStart(2, "0"),
        now.getDate().toString().padStart(2, "0"),
      ].join("-");
      const result = await offline.capture(scope, async () => {
        const verified = await revalidate();
        if (!verified || turn !== generation.current) return null;
        const items = await loadOwnAgendaSnapshot(
          (query) => transport.read("/api/v1/appointment-search/", query),
          today,
        );
        if (!items || turn !== generation.current) return null;
        const refreshed = await revalidate();
        return refreshed && turn === generation.current
          ? { scope: refreshed, items }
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
    if (!offline || !offerOffline || busy || cleanupRequired.current) return;
    const turn = generation.current;
    setBusy(true);
    setNotice(null);
    const items = await offline.open();
    if (turn !== generation.current) return;
    setBusy(false);
    if (!items) {
      setOfflineStatus("unavailable");
      return;
    }
    setOfflineStatus(null);
    setOfflineItems(items);
    setStage("offline-agenda");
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
    <Text style={styles.meta}>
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
      <Text style={secondary ? styles.secondaryText : styles.buttonText}>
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
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.brand}>
            {t.app}
          </Text>
          <View style={styles.row}>
            <Text>{t.language}</Text>
            {button("ES", () => setLocale("es-MX"), true)}
            {button("EN", () => setLocale("en-US"), true)}
          </View>
        </View>
        {notice && (
          <Text accessibilityRole="alert" style={styles.notice}>
            {t[notice]}
          </Text>
        )}
        {busy && <Text accessibilityLiveRegion="polite">{t.busy}</Text>}
        {offlineMessage && (
          <Text accessibilityLiveRegion="polite">{offlineMessage}</Text>
        )}
        {stage === "cleanup" && (
          <View style={styles.panel}>
            <Text>{t.cleanup}</Text>
            {button(t.retryCleanup, retryCleanup)}
          </View>
        )}
        {stage === "locked" && (
          <View style={styles.panel}>
            <Text style={styles.title}>{t.locked}</Text>
            {!transport && <Text>{t.config}</Text>}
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
            <Text accessibilityRole="header" style={styles.title}>
              {t.signIn}
            </Text>
            <Text>{t.email}</Text>
            <TextInput
              accessibilityLabel={t.email}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              style={styles.input}
            />
            <Text>{t.password}</Text>
            <TextInput
              accessibilityLabel={t.password}
              secureTextEntry
              autoComplete="current-password"
              value={password}
              onChangeText={setPassword}
              style={styles.input}
            />
            {button(t.signIn, start)}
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
            <Text accessibilityRole="header" style={styles.title}>
              {t.verifyTitle}
            </Text>
            <Text>{t.hint}</Text>
            <Text>{t.code}</Text>
            <TextInput
              accessibilityLabel={t.code}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={8}
              value={code}
              onChangeText={(value) => setCode(value.toUpperCase())}
              style={styles.input}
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
            <Text accessibilityRole="header" style={styles.title}>
              {t.choose}
            </Text>
            {sessions.map((session) => (
              <View key={session.id}>
                {button(
                  session.deviceLabel || t.unnamed,
                  () => verify(session.id),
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
            <Text accessibilityRole="header" style={styles.title}>
              {es ? "Agenda sin conexión" : "Offline agenda"}
            </Text>
            <Text>
              {es
                ? "Copia local sin verificación actual del servidor."
                : "Local copy without current server verification."}
            </Text>
            {localCopyVisible && (
              <Text>
                {es
                  ? `Última validación hace ${duration(minutesSinceValidation)}. Quedan ${duration(minutesRemaining)}.`
                  : `Last validated ${duration(minutesSinceValidation)} ago. ${duration(minutesRemaining)} remaining.`}
              </Text>
            )}
            {localCopyVisible && expiryWarning !== undefined && (
              <Text accessibilityLiveRegion="polite">
                {es
                  ? `La copia vence en ${expiryWarning} h o menos y se borrará de este dispositivo.`
                  : `This copy expires in ${expiryWarning} h or less and will be erased from this device.`}
              </Text>
            )}
            {localCopyVisible &&
              (offlineItems.length ? (
                offlineItems.map((item) => (
                  <Text key={item.type + item.id}>
                    {item.title} ·{" "}
                    {item.type === "TIMED" ? fmt(item.starts) : item.starts}
                  </Text>
                ))
              ) : (
                <Text>{t.noAppointments}</Text>
              ))}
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
            <View style={styles.heading}>
              <Text accessibilityRole="header" style={styles.title}>
                {t.agenda}
              </Text>
              {button(t.signOut, signOut, true)}
            </View>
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
              <Text accessibilityRole="header" style={styles.subtitle}>
                {t.listTitle}
              </Text>
              {listStatus === "loading" && (
                <Text accessibilityLiveRegion="polite">{t.loadingList}</Text>
              )}
              {listStatus === "error" && (
                <>
                  <Text accessibilityRole="alert">{t.listError}</Text>
                  {button(t.continue, () => void loadAppointments(), true)}
                </>
              )}
              {listStatus === "ready" && appointments.length === 0 && (
                <Text>{t.noAppointments}</Text>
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
              <Text accessibilityRole="header" style={styles.subtitle}>
                {t.detail}
              </Text>
              {button(
                editorStrings[locale].create,
                () => setEditor("create"),
                false,
                editor !== null ||
                  assignOpen ||
                  privacyOpen ||
                  shareOpen ||
                  remindersOpen,
              )}
              <Text>{t.id}</Text>
              <TextInput
                accessibilityLabel={t.id}
                autoCapitalize="none"
                value={identifier}
                onChangeText={setIdentifier}
                style={styles.input}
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
                  <Text style={styles.subtitle}>{appointment.title}</Text>
                  {appointment.cancelledAt && <Text>{t.cancelled}</Text>}
                  {appointment.completedAt && <Text>{t.completed}</Text>}
                  {label(t.start, fmt(appointment.startsAt))}
                  {label(
                    t.end,
                    appointment.endsAt ? fmt(appointment.endsAt) : t.noEnd,
                  )}
                  {label(t.reason, appointment.reason)}
                  {label(t.place, appointment.place)}
                  {appointment.meetingLink &&
                    label(
                      locale === "es-MX" ? "Enlace de reunión" : "Meeting link",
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
                      {appointment.visibility === "PRIVATE" &&
                        button(
                          locale === "es-MX"
                            ? "Compartir cita"
                            : "Share appointment",
                          () => setShareOpen(true),
                          true,
                          editor !== null ||
                            assignOpen ||
                            privacyOpen ||
                            shareOpen ||
                            remindersOpen,
                        )}
                      {appointment.visibility === "SHARED" &&
                        button(
                          locale === "es-MX" ? "Hacer privada" : "Make private",
                          () => setPrivacyOpen(true),
                          true,
                          editor !== null ||
                            assignOpen ||
                            privacyOpen ||
                            shareOpen ||
                            remindersOpen,
                        )}
                      {button(
                        assignmentMessages[locale].assign,
                        () => setAssignOpen(true),
                        true,
                        editor !== null ||
                          assignOpen ||
                          privacyOpen ||
                          shareOpen ||
                          remindersOpen,
                      )}
                      {button(
                        editorStrings[locale].complete,
                        () => setEditor("complete"),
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
                        true,
                        editor !== null ||
                          assignOpen ||
                          privacyOpen ||
                          shareOpen ||
                          remindersOpen,
                      )}
                      {button(
                        editorStrings[locale].cancel,
                        () => setEditor("cancel"),
                        true,
                        editor !== null ||
                          assignOpen ||
                          privacyOpen ||
                          shareOpen ||
                          remindersOpen,
                      )}
                      {button(
                        editorStrings[locale].delete,
                        () => setEditor("delete"),
                        true,
                        editor !== null ||
                          assignOpen ||
                          privacyOpen ||
                          shareOpen ||
                          remindersOpen,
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
              {editor && transport && (
                <AppointmentEditor
                  key={editor}
                  locale={locale}
                  mode={editor}
                  calendarId={calendarId}
                  appointment={editor === "create" ? null : appointment}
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
            {transport && (
              <>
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
                    setIdentifier(id);
                    void find(id);
                  }}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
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
                    setIdentifier(id);
                    void find(id);
                  }}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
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
                <CivilAppointments
                  locale={locale}
                  calendarId={calendarId}
                  session={transport}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
                <NotificationInbox
                  locale={locale}
                  session={transport}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
                <PushConsent
                  locale={locale}
                  session={transport}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
                <ReminderPreferences
                  locale={locale}
                  session={transport}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
                <Collaboration
                  locale={locale}
                  session={transport}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
                <RecoveryCodes
                  locale={locale}
                  session={transport}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
                <SessionManager
                  locale={locale}
                  session={transport}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
                <Availability
                  locale={locale}
                  session={transport}
                  onUnauthorized={() => void discardRevokedOffline()}
                />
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
                  session={transport}
                  onUnauthorized={() => void discardRevokedOffline()}
                  onChanged={() => void loadAppointments()}
                />
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  content: { padding: 20, gap: 16 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  brand: { fontSize: 22, fontWeight: "700", color: "#312e81" },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  appointmentActions: { flexWrap: "wrap" },
  panel: {
    backgroundColor: "#fff",
    borderColor: "#d9dce8",
    borderWidth: 1,
    borderRadius: 8,
    padding: 18,
    gap: 12,
  },
  title: { fontSize: 24, fontWeight: "700", color: "#1e1b4b" },
  subtitle: { fontSize: 18, fontWeight: "700", color: "#1e1b4b" },
  input: {
    borderWidth: 1,
    borderColor: "#9ca3b5",
    borderRadius: 6,
    minHeight: 48,
    paddingHorizontal: 12,
    color: "#1e1b4b",
  },
  button: {
    minHeight: 44,
    minWidth: 44,
    backgroundColor: "#3730a3",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: "#fff", fontWeight: "700" },
  secondary: {
    backgroundColor: "#fff",
    borderColor: "#c7cad8",
    borderWidth: 1,
  },
  secondaryText: { color: "#312e81", fontWeight: "600" },
  notice: {
    padding: 12,
    borderLeftWidth: 3,
    borderColor: "#4338ca",
    backgroundColor: "#edeefe",
    color: "#1e1b4b",
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  day: {
    width: "14.2857%",
    textAlign: "center",
    minHeight: 36,
    color: "#1e1b4b",
  },
  dayCell: { width: "14.2857%", minHeight: 36, padding: 2 },
  dayText: { textAlign: "center", color: "#1e1b4b" },
  eventText: { fontSize: 10, color: "#1e1b4b" },
  meta: { color: "#1e1b4b", paddingTop: 5 },
  strong: { fontWeight: "700" },
});
