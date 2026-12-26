import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { SharedAcknowledge } from "./SharedAcknowledge";
import { SharedComplete } from "./SharedComplete";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { sharedAgendaMessages } from "./shared-agenda-messages";
import type { Locale } from "./strings";
import { Comments } from "./Comments";
import { DelegatedCreate } from "./DelegatedCreate";
import { CivilAppointments } from "./CivilAppointments";
import type { createMobileSession } from "./session/mobile-session";

type Link = { id: string; ownerId: string; role: "OWNER" | "ASSISTANT" };
type Entry = {
  completionReported?: boolean;
  assignmentId?: string;
  assignmentCompletedAt?: string | null;
  id: string;
  ownerId: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  version: number;
  cancelledAt: string | null;
  completedAt: string | null;
  reason?: string;
  place?: string;
  address?: string | null;
  customModalityName?: string | null;
  meetingLink?: string | null;
  phoneNumber?: string | null;
  acknowledgment?: string;
  assignment?: {
    id: string;
    acknowledgment: string;
    completedAt: string | null;
  } | null;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validCursor = (value: unknown): value is string | null =>
  value === null || (typeof value === "string" && uuid.test(value));

export function SharedAgenda({
  locale,
  session,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
}) {
  const { scheme, themed } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = sharedAgendaMessages[locale];
  const [owners, setOwners] = useState<Link[]>([]);
  const [ownersCursor, setOwnersCursor] = useState<string | null>(null);
  const [ownersState, setOwnersState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [owner, setOwner] = useState("");
  const [view, setView] = useState<"shared" | "assigned">("shared");
  const [items, setItems] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [detail, setDetail] = useState<Entry | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [actionPending, setActionPending] = useState(false);
  const generation = useRef(0);
  const ownerGeneration = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      ownerGeneration.current++;
    },
    [],
  );
  async function loadOwners(next?: string) {
    if (actionPending) return;
    const turn = ++ownerGeneration.current;
    setOwnersState("loading");
    generation.current++;
    setOwner("");
    setItems([]);
    setCursor(null);
    setDetail(null);
    setState("idle");
    if (!next) {
      setOwners([]);
      setOwnersCursor(null);
    }
    try {
      const response = await session.read(
        next
          ? `/api/v1/assistant-links/page/${next}`
          : "/api/v1/assistant-links/",
      );
      if (turn !== ownerGeneration.current) return;
      if (!response || response.status === 401) {
        setOwners([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setOwners([]);
        setOwnersCursor(null);
        setOwnersState("error");
        return;
      }
      const data = await response.json();
      if (turn !== ownerGeneration.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Link) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            typeof item.ownerId === "string" &&
            uuid.test(item.ownerId) &&
            (item.role === "OWNER" || item.role === "ASSISTANT"),
        ) ||
        !validCursor(data.nextCursor)
      ) {
        setOwners([]);
        setOwnersCursor(null);
        setOwnersState("error");
        return;
      }
      const eligible = data.items.filter(
        (item: Link) => item.role === "ASSISTANT",
      );
      setOwners((old) => (next ? [...old, ...eligible] : eligible));
      setOwnersCursor(data.nextCursor);
      setOwnersState("ready");
    } catch {
      if (turn === ownerGeneration.current) {
        setOwners([]);
        setOwnersCursor(null);
        setOwnersState("error");
      }
    }
  }
  function base(id: string, kind: "shared" | "assigned") {
    return kind === "shared"
      ? `/api/v1/shared-agendas/${id}/appointments`
      : `/api/v1/assigned-appointments/owner/${id}`;
  }
  async function load(id: string, kind: "shared" | "assigned", next?: string) {
    if (actionPending) return;
    if (!uuid.test(id)) return;
    const turn = ++generation.current;
    setState("loading");
    setDetail(null);
    if (!next) {
      setItems([]);
      setCursor(null);
    }
    try {
      const root = base(id, kind);
      const response = await session.read(next ? `${root}/page/${next}` : root);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setItems([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setItems([]);
        setCursor(null);
        setDetail(null);
        setState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Entry) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            item.ownerId === id &&
            typeof item.title === "string" &&
            typeof item.startsAt === "string" &&
            Number.isInteger(item.version),
        ) ||
        !validCursor(data.nextCursor)
      ) {
        setItems([]);
        setCursor(null);
        setState("error");
        return;
      }
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setState("ready");
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setDetail(null);
        setState("error");
      }
    }
  }
  function selectScope(id: string, kind: "shared" | "assigned") {
    if (actionPending) return;
    generation.current++;
    setOwner(id);
    setView(kind);
    setItems([]);
    setCursor(null);
    setDetail(null);
    setState("idle");
    if (id) void load(id, kind);
  }
  async function open(id: string) {
    if (actionPending) return;
    if (!uuid.test(id) || !uuid.test(owner)) return;
    const turn = ++generation.current;
    setDetail(null);
    setItems([]);
    setCursor(null);
    setState("loading");
    try {
      const root = base(owner, view);
      const response = await session.read(
        view === "shared" ? `${root}/${id}` : `${root}/appointment/${id}`,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setItems([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setItems([]);
        setCursor(null);
        setState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        data.id !== id ||
        data.ownerId !== owner ||
        !Number.isInteger(data.version) ||
        data.version < 1 ||
        typeof data.title !== "string" ||
        typeof data.startsAt !== "string" ||
        !(data.endsAt === null || typeof data.endsAt === "string") ||
        !(data.cancelledAt === null || typeof data.cancelledAt === "string") ||
        !(data.completedAt === null || typeof data.completedAt === "string") ||
        typeof data.reason !== "string" ||
        typeof data.place !== "string" ||
        !(data.address === null || typeof data.address === "string") ||
        !(data.meetingLink === null || typeof data.meetingLink === "string") ||
        !(data.phoneNumber === null || typeof data.phoneNumber === "string")
      ) {
        setItems([]);
        setCursor(null);
        setState("error");
        return;
      }
      setDetail(data);
      setState("ready");
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setDetail(null);
        setState("error");
      }
    }
  }
  const fmt = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
          hour12: true,
        }).format(date)
      : "—";
  };
  const ack = detail
    ? view === "assigned"
      ? detail.acknowledgment
      : detail.assignment?.acknowledgment
    : null;
  const button = (label: string, action: () => void, selected = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={action}
      style={[styles.button, selected && styles.selected]}
    >
      <Text style={[themed.text, styles.buttonText]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={[themed.text, styles.heading]}>
        {t.title}
      </Text>
      {button(t.owners, () => void loadOwners())}
      {ownersState === "loading" && (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {t.loading}
        </Text>
      )}
      {ownersState === "error" && (
        <Text style={themed.text} accessibilityRole="alert">
          {t.error}
        </Text>
      )}
      {ownersState === "ready" && owners.length === 0 && !ownersCursor && (
        <Text style={themed.text}>{t.noOwners}</Text>
      )}
      {ownersState === "ready" &&
        owners.map((item) => (
          <View key={item.id}>
            {button(
              `${t.owner}: ${item.ownerId}`,
              () => selectScope(item.ownerId, view),
              owner === item.ownerId,
            )}
          </View>
        ))}
      {ownersCursor &&
        ownersState === "ready" &&
        button(t.more, () => void loadOwners(ownersCursor))}
      {owner !== "" && (
        <>
          <Text style={themed.text} selectable>
            {t.owner}: {owner}
          </Text>
          <View style={styles.row}>
            {button(
              t.shared,
              () => selectScope(owner, "shared"),
              view === "shared",
            )}
            {button(
              t.assigned,
              () => selectScope(owner, "assigned"),
              view === "assigned",
            )}
          </View>
          <Text style={themed.text}>{t.listLimit}</Text>
        </>
      )}
      {state === "loading" && (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {t.loading}
        </Text>
      )}
      {state === "error" && (
        <Text style={themed.text} accessibilityRole="alert">
          {t.error}
        </Text>
      )}
      {state === "ready" && items.length === 0 && !detail && (
        <Text style={themed.text}>{t.empty}</Text>
      )}
      {owner && (
        <CivilAppointments
          key={`civil-${owner}`}
          locale={locale}
          calendarId=""
          ownerId={owner}
          session={session}
          onUnauthorized={onUnauthorized}
        />
      )}
      {owner && (
        <DelegatedCreate
          key={owner}
          locale={locale}
          session={session}
          ownerId={owner}
          onUnauthorized={onUnauthorized}
          onCreated={() => void load(owner, view)}
        />
      )}
      {state === "ready" &&
        items.map((item) => (
          <View key={item.id}>
            {button(
              `${item.title} · ${fmt(item.startsAt)}`,
              () => void open(item.id),
            )}
          </View>
        ))}
      {state === "ready" &&
        cursor &&
        button(t.more, () => void load(owner, view, cursor))}
      {detail && state === "ready" && (
        <View style={styles.item}>
          <Text
            accessibilityRole="header"
            style={[themed.text, styles.heading]}
          >
            {detail.title}
          </Text>
          <Text style={themed.text} selectable>
            {t.id}: {detail.id}
          </Text>
          <Text style={themed.text}>
            {t.start}: {fmt(detail.startsAt)}
          </Text>
          <Text style={themed.text}>
            {t.end}: {detail.endsAt ? fmt(detail.endsAt) : t.noEnd}
          </Text>
          <Text style={themed.text}>
            {t.reason}: {detail.reason}
          </Text>
          <Text style={themed.text}>
            {t.place}: {detail.place}
          </Text>
          {detail.customModalityName && (
            <Text style={themed.text}>
              {locale === "es-MX" ? "Modalidad" : "Modality"}:{" "}
              {detail.customModalityName}
            </Text>
          )}
          {detail.address && (
            <Text style={themed.text}>
              {t.address}: {detail.address}
            </Text>
          )}
          {detail.meetingLink && (
            <Text style={themed.text}>
              {locale === "es-MX" ? "Enlace de reunión" : "Meeting link"}:{" "}
              {detail.meetingLink}
            </Text>
          )}
          {detail.phoneNumber && (
            <Text style={themed.text}>
              {locale === "es-MX" ? "Teléfono" : "Phone number"}:{" "}
              {detail.phoneNumber}
            </Text>
          )}
          {detail.cancelledAt && <Text style={themed.text}>{t.cancelled}</Text>}
          {(detail.completedAt || detail.completionReported) && (
            <Text style={themed.text}>{t.completed}</Text>
          )}
          <Text style={themed.text}>
            {ack === "pending"
              ? t.pending
              : ack === "acknowledged"
                ? t.acknowledged
                : ack === "unavailable"
                  ? t.unavailable
                  : t.notAssigned}
          </Text>
          {ack === "pending" &&
            (() => {
              const assignmentId =
                view === "assigned"
                  ? detail.assignmentId
                  : detail.assignment?.id;
              return assignmentId && uuid.test(assignmentId) ? (
                <SharedAcknowledge
                  key={assignmentId + "-" + detail.version}
                  locale={locale}
                  assignmentId={assignmentId}
                  revision={detail.version}
                  session={session}
                  onUnauthorized={onUnauthorized}
                  onPendingChange={setActionPending}
                  onScopeLost={() => {
                    generation.current++;
                    setDetail(null);
                    setItems([]);
                    setCursor(null);
                    setState("error");
                  }}
                  onAcknowledged={() => {
                    setDetail((current) =>
                      current &&
                      current.id === detail.id &&
                      current.version === detail.version
                        ? view === "assigned"
                          ? { ...current, acknowledgment: "acknowledged" }
                          : {
                              ...current,
                              assignment: current.assignment
                                ? {
                                    ...current.assignment,
                                    acknowledgment: "acknowledged",
                                  }
                                : null,
                            }
                        : current,
                    );
                  }}
                />
              ) : (
                <Text style={themed.text}>{t.ackHint}</Text>
              );
            })()}
          {(view === "assigned"
            ? detail.assignmentCompletedAt
            : detail.assignment?.completedAt) && (
            <Text style={themed.text}>
              {locale === "es-MX"
                ? "Tu asignación está finalizada."
                : "Your assignment is complete."}
            </Text>
          )}
          {ack === "acknowledged" &&
            !detail.cancelledAt &&
            !detail.completedAt &&
            !detail.completionReported &&
            (() => {
              const assignmentId =
                view === "assigned"
                  ? detail.assignmentId
                  : detail.assignment?.id;
              const completed =
                view === "assigned"
                  ? detail.assignmentCompletedAt
                  : detail.assignment?.completedAt;
              if (
                completed !== null ||
                !assignmentId ||
                !uuid.test(assignmentId)
              )
                return null;
              return (
                <SharedComplete
                  key={assignmentId + "-" + detail.version}
                  locale={locale}
                  assignmentId={assignmentId}
                  revision={detail.version}
                  session={session}
                  onUnauthorized={onUnauthorized}
                  onPendingChange={setActionPending}
                  onScopeLost={() => {
                    generation.current++;
                    setDetail(null);
                    setItems([]);
                    setCursor(null);
                    setState("error");
                  }}
                  onCompleted={(completedAt, allCompleted) => {
                    setDetail((current) =>
                      current &&
                      current.id === detail.id &&
                      current.version === detail.version
                        ? {
                            ...current,
                            ...(allCompleted
                              ? { completionReported: true }
                              : {}),
                            ...(view === "assigned"
                              ? { assignmentCompletedAt: completedAt }
                              : {
                                  assignment: current.assignment
                                    ? { ...current.assignment, completedAt }
                                    : null,
                                }),
                          }
                        : current,
                    );
                  }}
                />
              );
            })()}
          <Comments
            key={`${owner}-${detail.id}-${detail.version}`}
            locale={locale}
            session={session}
            appointmentId={detail.id}
            appointmentVersion={detail.version}
            onUnauthorized={onUnauthorized}
            onScopeLost={() => {
              generation.current++;
              setDetail(null);
              setItems([]);
              setCursor(null);
              setState("error");
            }}
          />
        </View>
      )}
    </View>
  );
}
const stylesByScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    panel: {
      backgroundColor: palette.surface,
      borderColor: palette.divider,
      borderWidth: 1,
      borderRadius: 8,
      padding: 18,
      gap: 12,
    },
    heading: { fontSize: 20, fontWeight: "700", color: palette.text },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    item: {
      borderTopWidth: 1,
      borderColor: palette.divider,
      paddingTop: 12,
      gap: 6,
    },
    button: {
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 6,
      borderColor: palette.border,
      borderWidth: 1,
      justifyContent: "center",
    },
    selected: { backgroundColor: palette.secondary },
    buttonText: { color: palette.text, fontWeight: "600" },
  }),
);
