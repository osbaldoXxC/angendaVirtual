import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { designTokens } from "./theme-tokens";
import { ReassignmentProposal } from "./ReassignmentProposal";
import { useLayoutEffect, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
import { MyReminders } from "./MyReminders";
import { ReceivedReminders } from "./ReceivedReminders";

type Item = {
  id: string;
  createdAt: string;
  kind:
    | "CHANGE_REQUEST_CREATED"
    | "CHANGE_REQUEST_REJECTED"
    | "CHANGE_REQUEST_WITHDRAWN"
    | "CHANGE_REQUEST_APPLIED"
    | "ASSIGNMENT_REASSIGNED_TO"
    | "ASSIGNMENT_REASSIGNED_FROM"
    | "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED"
    | "ASSIGNMENT_CREATED"
    | "ASSIGNMENT_ACKNOWLEDGED"
    | "ASSIGNMENT_COMPLETED";
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pageSize = 50;
type InboxProps = {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
};

export function NotificationInbox(props: InboxProps) {
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  const [boundary, setBoundary] = useState({
    session: props.session,
    epoch: 0,
  });
  useLayoutEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      setForeground(state === "active");
      // Invalidate the previous view even if background and resume are batched.
      if (state !== "active") {
        setBoundary((previous) => ({ ...previous, epoch: previous.epoch + 1 }));
      }
    });
    setForeground(AppState.currentState === "active");
    return () => listener.remove();
  }, []);
  if (boundary.session !== props.session) {
    setBoundary({ session: props.session, epoch: boundary.epoch + 1 });
    return null;
  }
  return foreground ? <SessionInbox key={boundary.epoch} {...props} /> : null;
}

function SessionInbox({ locale, session, onUnauthorized }: InboxProps) {
  const { scheme, themed } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const es = locale === "es-MX";
  const [section, setSection] = useState<"inbox" | "mine" | "assigned">(
    "inbox",
  );
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listState, setListState] = useState<
    "idle" | "loading" | "ready" | "denied" | "error"
  >("idle");
  const [detail, setDetail] = useState<{
    id: string;
    appointmentId: string;
    status: string;
    reason: string | null;
    patch: { title?: unknown; reason?: unknown; place?: unknown };
    current: { title: string; reason: string; place: string; version: number };
    versionMatches: boolean;
  } | null>(null);
  const [detailMessage, setDetailMessage] = useState("");
  const [assigned, setAssigned] = useState<{
    title: string;
    startsAt: string;
  } | null>(null);
  const [reminderInfo, setReminderInfo] = useState<{
    appointmentId: string;
    title: string;
    version: number;
  } | null>(null);
  const [progress, setProgress] = useState<{
    appointmentId: string;
    assigneeId: string;
    title: string;
    revision: number;
    currentVersion: number;
  } | null>(null);
  const flight = useRef(false);
  const generation = useRef(0);
  useLayoutEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function clearDetails() {
    setDetail(null);
    setAssigned(null);
    setReminderInfo(null);
    setProgress(null);
    setDetailMessage("");
  }
  function clearInbox() {
    setItems([]);
    setCursor(null);
    clearDetails();
  }
  function usableResponse(
    response: Response | null,
    itemId?: string,
  ): response is Response {
    if (!response || response.status === 401) {
      clearInbox();
      setListState("denied");
      onUnauthorized();
      return false;
    }
    if (itemId && (response.status === 403 || response.status === 404)) {
      setItems((current) => current.filter((item) => item.id !== itemId));
      setDetailMessage(
        es
          ? "Este aviso ya no está disponible."
          : "This notice is no longer available.",
      );
      return false;
    }
    if (response.status === 403) {
      clearInbox();
      setListState("denied");
      return false;
    }
    return true;
  }
  async function load(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setListState("loading");
    if (next) clearDetails();
    else clearInbox();
    const turn = generation.current;
    try {
      const response = await session.read(
        next
          ? `/api/v1/notifications/page/${encodeURIComponent(next)}`
          : "/api/v1/notifications/",
      );
      if (turn !== generation.current) return;
      if (!usableResponse(response)) return;
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        data.items.length > pageSize ||
        !data.items.every(
          (item: Item, index: number) =>
            item !== null &&
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            // Canonical UUID strings sort in the same order as PostgreSQL
            // UUIDs. A continuation must stay strictly after its anchor.
            item.id.toLowerCase() >
              (index ? data.items[index - 1].id.toLowerCase() : (next ?? "")) &&
            typeof item.createdAt === "string" &&
            Number.isFinite(Date.parse(item.createdAt)) &&
            [
              "CHANGE_REQUEST_CREATED",
              "CHANGE_REQUEST_REJECTED",
              "CHANGE_REQUEST_WITHDRAWN",
              "CHANGE_REQUEST_APPLIED",
              "ASSIGNMENT_REASSIGNED_TO",
              "ASSIGNMENT_REASSIGNED_FROM",
              "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED",
              "ASSIGNMENT_CREATED",
              "ASSIGNMENT_ACKNOWLEDGED",
              "ASSIGNMENT_COMPLETED",
            ].includes(item.kind),
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" &&
            data.items.length === pageSize &&
            data.nextCursor.toLowerCase() ===
              data.items[pageSize - 1].id.toLowerCase())
        )
      )
        throw Error();
      const page = data.items.map((item: Item) => ({
        id: item.id.toLowerCase(),
        createdAt: item.createdAt,
        kind: item.kind,
      }));
      setItems((old) => (next ? [...old, ...page] : page));
      setCursor(data.nextCursor?.toLowerCase() ?? null);
      setListState("ready");
    } catch {
      if (turn === generation.current) {
        clearInbox();
        setListState("error");
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const button = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={action}
      style={[
        themed.outline,
        { padding: 12, borderWidth: 1, opacity: busy ? 0.6 : 1 },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  async function openProgress(id: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    clearDetails();
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/notifications/${encodeURIComponent(id)}/assignment-progress`,
      );
      if (turn !== generation.current) return;
      if (!usableResponse(response, id)) return;
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.appointmentId !== "string" ||
        !uuid.test(data.appointmentId) ||
        typeof data.assigneeId !== "string" ||
        !uuid.test(data.assigneeId) ||
        typeof data.title !== "string" ||
        !Number.isInteger(data.revision) ||
        !Number.isInteger(data.currentVersion)
      )
        throw Error();
      setProgress(data);
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function openReminder(id: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    clearDetails();
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/notifications/${encodeURIComponent(id)}/reminder-confirmation`,
      );
      if (turn !== generation.current) return;
      if (!usableResponse(response, id)) return;
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.appointmentId !== "string" ||
        !uuid.test(data.appointmentId) ||
        typeof data.title !== "string" ||
        !Number.isInteger(data.version)
      )
        throw Error();
      setReminderInfo(data);
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function openAssigned(id: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    clearDetails();
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/notifications/${encodeURIComponent(id)}/assigned-appointment`,
      );
      if (turn !== generation.current) return;
      if (!usableResponse(response, id)) return;
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.title !== "string" ||
        typeof data.startsAt !== "string" ||
        !Number.isFinite(Date.parse(data.startsAt))
      )
        throw Error();
      setAssigned({ title: data.title, startsAt: data.startsAt });
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function openDetail(id: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    clearDetails();
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/notifications/${encodeURIComponent(id)}/change-request`,
      );
      if (turn !== generation.current) return;
      if (!usableResponse(response, id)) return;
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.id !== "string" ||
        typeof data.appointmentId !== "string" ||
        typeof data.status !== "string" ||
        (data.reason !== null && typeof data.reason !== "string") ||
        !data.patch ||
        typeof data.patch !== "object" ||
        Array.isArray(data.patch) ||
        !data.current ||
        typeof data.current.title !== "string" ||
        typeof data.current.reason !== "string" ||
        typeof data.current.place !== "string" ||
        !Number.isInteger(data.current.version) ||
        typeof data.versionMatches !== "boolean"
      )
        throw Error();
      setDetail({
        id: data.id,
        appointmentId: data.appointmentId,
        status: data.status,
        reason: data.reason,
        patch: data.patch,
        current: data.current,
        versionMatches: data.versionMatches,
      });
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <View style={styles.inbox}>
      <View
        accessibilityRole="tablist"
        accessibilityLabel={
          es ? "Secciones de avisos" : "Notification sections"
        }
        style={styles.tabs}
      >
        {(
          [
            ["inbox", es ? "Buzón" : "Inbox"],
            ["mine", es ? "Mis recordatorios" : "My reminders"],
            ["assigned", es ? "Asignados" : "Assigned"],
          ] as const
        ).map(([id, label]) => (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: section === id, disabled: busy }}
            disabled={busy}
            onPress={() => setSection(id)}
            style={[
              styles.tab,
              section === id && styles.selectedTab,
              busy && styles.disabledTab,
            ]}
          >
            <Text
              style={[
                themed.text,
                [
                  styles.label,
                  section === id && styles.selectedLabel,
                  busy && styles.disabledLabel,
                ],
              ]}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={section !== "mine" ? styles.hidden : undefined}>
        <MyReminders
          locale={locale}
          session={session}
          onUnauthorized={onUnauthorized}
        />
      </View>
      <View style={section !== "assigned" ? styles.hidden : undefined}>
        <ReceivedReminders
          locale={locale}
          session={session}
          onUnauthorized={onUnauthorized}
        />
      </View>
      <View style={section !== "inbox" ? styles.hidden : styles.entries}>
        <Text style={themed.text} accessibilityRole="header">
          {es ? "Buzón" : "Inbox"}
        </Text>
        <Text style={themed.text}>
          {es
            ? "Notificaciones internas; los detalles requieren autorización vigente."
            : "Internal notifications; details require current authorization."}
        </Text>
        {button(es ? "Actualizar" : "Refresh", () => void load())}
        {listState === "loading" && (
          <Text style={themed.text} accessibilityLiveRegion="polite">
            {es ? "Verificando el buzón…" : "Checking the inbox…"}
          </Text>
        )}
        {listState === "denied" && (
          <Text style={themed.text} accessibilityRole="alert">
            {es ? "El buzón no está disponible." : "The inbox is unavailable."}
          </Text>
        )}
        {listState === "error" && (
          <Text style={themed.text} accessibilityRole="alert">
            {es ? "No se pudo cargar el buzón." : "Could not load the inbox."}
          </Text>
        )}
        {listState === "ready" && !items.length && (
          <Text style={themed.text}>
            {es ? "No hay notificaciones." : "No notifications."}
          </Text>
        )}
        {items.map((item) => (
          <View key={item.id}>
            <Text style={themed.text}>
              {item.kind === "CHANGE_REQUEST_CREATED"
                ? es
                  ? "Solicitud nueva"
                  : "New request"
                : item.kind === "CHANGE_REQUEST_REJECTED"
                  ? es
                    ? "Solicitud rechazada"
                    : "Request rejected"
                  : item.kind === "CHANGE_REQUEST_WITHDRAWN"
                    ? es
                      ? "Solicitud retirada"
                      : "Request withdrawn"
                    : item.kind === "CHANGE_REQUEST_APPLIED"
                      ? es
                        ? "Solicitud aprobada"
                        : "Request approved"
                      : item.kind === "ASSIGNMENT_REASSIGNED_TO" ||
                          item.kind === "ASSIGNMENT_CREATED"
                        ? es
                          ? "Nueva asignación"
                          : "New assignment"
                        : item.kind === "ASSIGNMENT_REASSIGNED_FROM"
                          ? es
                            ? "Asignación retirada"
                            : "Assignment removed"
                          : item.kind ===
                              "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED"
                            ? es
                              ? "Confirmación de recordatorios pendiente"
                              : "Reminder confirmation pending"
                            : item.kind === "ASSIGNMENT_ACKNOWLEDGED"
                              ? es
                                ? "Responsable enterado"
                                : "Assignee acknowledged"
                              : es
                                ? "Responsable finalizó"
                                : "Assignee completed"}{" "}
              ·{" "}
              {new Intl.DateTimeFormat(locale, {
                dateStyle: "medium",
                timeStyle: "short",
                hour12: true,
              }).format(new Date(item.createdAt))}
            </Text>
            {item.kind !== "ASSIGNMENT_REASSIGNED_FROM" &&
              button(
                es ? "Consultar detalle" : "View detail",
                () =>
                  void (item.kind === "ASSIGNMENT_REASSIGNED_TO" ||
                  item.kind === "ASSIGNMENT_CREATED"
                    ? openAssigned(item.id)
                    : item.kind === "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED"
                      ? openReminder(item.id)
                      : item.kind === "ASSIGNMENT_ACKNOWLEDGED" ||
                          item.kind === "ASSIGNMENT_COMPLETED"
                        ? openProgress(item.id)
                        : openDetail(item.id)),
              )}
          </View>
        ))}
        {detailMessage ? (
          <Text style={themed.text} accessibilityLiveRegion="polite">
            {detailMessage}
          </Text>
        ) : null}
        {assigned && (
          <Text style={themed.text}>
            {assigned.title} ·{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(assigned.startsAt))}
          </Text>
        )}
        {reminderInfo && (
          <Text style={themed.text}>
            {reminderInfo.title} · {reminderInfo.appointmentId} ·{" "}
            {es ? "Versión" : "Version"} {reminderInfo.version}.{" "}
            {es
              ? "Abre la cita y consulta sus recordatorios para confirmar."
              : "Open the appointment and its reminders to confirm."}
          </Text>
        )}
        {progress && (
          <Text style={themed.text}>
            {es ? "Cita actual" : "Current appointment"}: {progress.title} ·{" "}
            {es ? "Responsable" : "Assignee"}: {progress.assigneeId} ·{" "}
            {es ? "Versión del aviso" : "Event version"}: {progress.revision} ·{" "}
            {es ? "Versión actual" : "Current version"}:{" "}
            {progress.currentVersion}
          </Text>
        )}
        {detail && (
          <View>
            <Text style={themed.text}>
              {es ? "Solicitud" : "Request"}: {detail.id} ·{" "}
              {es ? "Cita" : "Appointment"}: {detail.appointmentId} ·{" "}
              {detail.status}
            </Text>
            <Text style={themed.text}>{detail.reason}</Text>
            {!detail.versionMatches && (
              <Text style={themed.text} accessibilityRole="alert">
                {es
                  ? "La cita cambió desde esta solicitud."
                  : "The appointment changed since this request."}
              </Text>
            )}
            <ReassignmentProposal patch={detail.patch} locale={locale} />
            {(
              [
                ["title", es ? "Título" : "Title"],
                ["reason", es ? "Motivo" : "Reason"],
                ["place", es ? "Lugar" : "Place"],
              ] as const
            ).map(([key, label]) =>
              typeof detail.patch[key] === "string" ? (
                <View key={key}>
                  <Text style={themed.text}>{label}</Text>
                  <Text style={themed.text}>
                    {es ? "Actual" : "Current"}: {detail.current[key]}
                  </Text>
                  <Text style={themed.text}>
                    {es ? "Propuesto" : "Proposed"}:{" "}
                    {detail.patch[key] as string}
                  </Text>
                </View>
              ) : null,
            )}
          </View>
        )}
        {cursor &&
          button(es ? "Cargar más" : "Load more", () => void load(cursor))}
      </View>
    </View>
  );
}

const { layout, radius, space } = designTokens;

const stylesByScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    inbox: { padding: space.md, gap: space.md },
    entries: { gap: space.sm },
    tabs: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
    hidden: { display: "none" },
    tab: {
      minHeight: layout.touch,
      minWidth: layout.touch,
      justifyContent: "center",
      paddingHorizontal: space.sm,
      borderRadius: radius.control,
      backgroundColor: palette.surface,
    },
    selectedTab: { backgroundColor: palette.secondary },
    disabledTab: { backgroundColor: palette.disabledSurface },
    label: { color: palette.text },
    selectedLabel: { color: palette.onSecondary },
    disabledLabel: { color: palette.disabled },
  }),
);
