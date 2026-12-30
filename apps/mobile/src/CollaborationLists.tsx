import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { ReassignmentProposal } from "./ReassignmentProposal";
import { ApprovalChallenge } from "./ApprovalChallenge";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { collaborationListMessages } from "./collaboration-list-messages";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

type Link = {
  id: string;
  ownerId: string;
  assistantId: string;
  role: "OWNER" | "ASSISTANT";
};
type Change = {
  id: string;
  appointmentId: string;
  role: "OWNER" | "REQUESTER";
  status: string;
  expiresAt: string;
  current?: { title: string; reason: string; place: string; version: number };
  versionMatches?: boolean;
  patch?: {
    title?: unknown;
    reason?: unknown;
    place?: unknown;
    reassignment?: unknown;
  };
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function canApprove(change: Change): boolean {
  if (
    change.role !== "OWNER" ||
    change.status !== "PENDING" ||
    !change.versionMatches ||
    !change.current ||
    !change.patch
  )
    return false;
  const keys = Object.keys(change.patch);
  const reassignment = change.patch.reassignment;
  const validReassignment =
    reassignment !== null &&
    typeof reassignment === "object" &&
    !Array.isArray(reassignment) &&
    Object.keys(reassignment).length === 3 &&
    typeof (reassignment as { assignmentId?: unknown }).assignmentId ===
      "string" &&
    uuid.test((reassignment as { assignmentId: string }).assignmentId) &&
    typeof (reassignment as { targetAssigneeId?: unknown }).targetAssigneeId ===
      "string" &&
    uuid.test(
      (reassignment as { targetAssigneeId: string }).targetAssigneeId,
    ) &&
    Number.isInteger(
      (reassignment as { targetLinkRevision?: unknown }).targetLinkRevision,
    ) &&
    Number(
      (reassignment as { targetLinkRevision: number }).targetLinkRevision,
    ) > 0;
  return (
    keys.length > 0 &&
    keys.every((key) => {
      if (key === "reassignment") return validReassignment;
      if (key !== "title" && key !== "reason" && key !== "place") return false;
      const value = change.patch?.[key];
      return typeof value === "string" && value.trim().length > 0;
    }) &&
    (validReassignment ||
      keys.some(
        (key) =>
          key !== "reassignment" &&
          (
            change.patch?.[key as "title" | "reason" | "place"] as string
          ).trim() !== change.current?.[key as "title" | "reason" | "place"],
      ))
  );
}

export function CollaborationLists({
  locale,
  session,
  onUnauthorized,
  onUseLink,
  view,
  onUseRequest,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  view?: "links" | "requests";
  onUseLink(id: string): void;
  onUseRequest(id: string, action: "reject" | "withdraw"): void;
}) {
  const { scheme, themed } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = collaborationListMessages[locale];
  const [kind, setKind] = useState<"links" | "requests" | null>(null);
  const [items, setItems] = useState<Array<Link | Change>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [detail, setDetail] = useState<Change | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(target: "links" | "requests", next?: string) {
    const turn = ++generation.current;
    setKind(target);
    setState("loading");
    setDetail(null);
    if (!next) {
      setItems([]);
      setCursor(null);
    }
    try {
      const base =
        target === "links"
          ? "/api/v1/assistant-links"
          : "/api/v1/change-requests";
      const response = await session.read(
        next ? `${base}/page/${next}` : `${base}/`,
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
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Record<string, unknown>) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            (target === "links"
              ? typeof item.ownerId === "string" &&
                uuid.test(item.ownerId) &&
                typeof item.assistantId === "string" &&
                uuid.test(item.assistantId) &&
                (item.role === "OWNER" || item.role === "ASSISTANT")
              : typeof item.appointmentId === "string" &&
                uuid.test(item.appointmentId) &&
                (item.role === "OWNER" || item.role === "REQUESTER") &&
                typeof item.status === "string" &&
                typeof item.expiresAt === "string"),
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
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
        setState("error");
      }
    }
  }
  async function showDetail(id: string) {
    const turn = ++generation.current;
    setDetail(null);
    setItems([]);
    setCursor(null);
    setState("loading");
    try {
      const response = await session.read(`/api/v1/change-requests/${id}`);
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
        typeof data.id !== "string" ||
        data.id !== id ||
        (data.role !== "OWNER" && data.role !== "REQUESTER") ||
        typeof data.status !== "string" ||
        typeof data.expiresAt !== "string" ||
        !data.patch ||
        typeof data.patch !== "object" ||
        Array.isArray(data.patch) ||
        !data.current ||
        typeof data.current.title !== "string" ||
        typeof data.current.reason !== "string" ||
        typeof data.current.place !== "string" ||
        !Number.isInteger(data.current.version) ||
        typeof data.versionMatches !== "boolean"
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
        setState("error");
      }
    }
  }
  const stateLabel = (value: string) =>
    (
      ({
        PENDING: t.pending,
        REJECTED: t.rejected,
        WITHDRAWN: t.withdrawn,
        EXPIRED: t.expired,
        CANCELLED: t.cancelled,
        STALE: t.stale,
        APPLIED: t.applied,
      }) as Record<string, string>
    )[value] ?? value;
  const button = (text: string, handler: () => void) => (
    <Pressable
      accessibilityRole="button"
      onPress={handler}
      style={styles.button}
    >
      <Text style={[themed.text, styles.buttonText]}>{text}</Text>
    </Pressable>
  );
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={[themed.text, styles.heading]}>
        {t.title}
      </Text>
      <View style={styles.row}>
        {view !== "requests" && button(t.links, () => void load("links"))}
        {view !== "links" && button(t.requests, () => void load("requests"))}
      </View>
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
      {state === "ready" &&
        items.map((item) => (
          <View key={item.id} style={styles.item}>
            {kind === "links" ? (
              <>
                <Text style={themed.text}>
                  {t.role}:{" "}
                  {(item as Link).role === "OWNER" ? t.owner : t.assistant}
                </Text>
                <Text style={themed.text} selectable>
                  {t.ownerId}: {(item as Link).ownerId}
                </Text>
                <Text style={themed.text} selectable>
                  {t.assistantId}: {(item as Link).assistantId}
                </Text>
                {(item as Link).role === "OWNER" &&
                  button(t.useId, () => onUseLink((item as Link).assistantId))}
              </>
            ) : (
              <>
                <Text style={themed.text} selectable>
                  {t.requestId}: {item.id}
                </Text>
                <Text style={themed.text} selectable>
                  {t.appointmentId}: {(item as Change).appointmentId}
                </Text>
                <Text style={themed.text}>
                  {t.status}: {stateLabel((item as Change).status)}
                </Text>
                {button(t.details, () => void showDetail(item.id))}
                {(item as Change).status === "PENDING" &&
                  button(
                    (item as Change).role === "OWNER"
                      ? locale === "es-MX"
                        ? "Rechazar solicitud"
                        : "Reject request"
                      : locale === "es-MX"
                        ? "Retirar solicitud"
                        : "Withdraw request",
                    () =>
                      onUseRequest(
                        item.id,
                        (item as Change).role === "OWNER"
                          ? "reject"
                          : "withdraw",
                      ),
                  )}
              </>
            )}
          </View>
        ))}
      {cursor &&
        kind &&
        state === "ready" &&
        button(t.more, () => void load(kind, cursor))}
      {detail && (
        <View style={styles.item}>
          {detail.status === "PENDING" &&
            button(
              detail.role === "OWNER"
                ? locale === "es-MX"
                  ? "Rechazar solicitud"
                  : "Reject request"
                : locale === "es-MX"
                  ? "Retirar solicitud"
                  : "Withdraw request",
              () =>
                onUseRequest(
                  detail.id,
                  detail.role === "OWNER" ? "reject" : "withdraw",
                ),
            )}
          <Text
            accessibilityRole="header"
            style={[themed.text, styles.heading]}
          >
            {t.patch}
          </Text>
          <Text style={themed.text} selectable>
            {t.requestId}: {detail.id}
          </Text>
          <Text style={themed.text}>
            {t.status}: {stateLabel(detail.status)}
          </Text>
          <Text style={themed.text}>
            {t.expires}: {detail.expiresAt}
          </Text>
          {!detail.versionMatches && (
            <Text style={themed.text} accessibilityRole="alert">
              {locale === "es-MX"
                ? "La cita cambió desde esta solicitud; revisa la versión actual."
                : "The appointment changed since this request; review the current version."}
            </Text>
          )}
          <ReassignmentProposal patch={detail.patch} locale={locale} />
          {(
            [
              ["title", t.titleField],
              ["reason", t.reasonField],
              ["place", t.placeField],
            ] as const
          ).map(([key, label]) =>
            typeof detail.patch?.[key] === "string" && detail.current ? (
              <View key={key}>
                <Text style={themed.text}>{label}</Text>
                <Text style={themed.text}>
                  {locale === "es-MX" ? "Actual" : "Current"}:{" "}
                  {detail.current[key]}
                </Text>
                <Text style={themed.text}>
                  {locale === "es-MX" ? "Propuesto" : "Proposed"}:{" "}
                  {detail.patch[key] as string}
                </Text>
              </View>
            ) : null,
          )}
          {canApprove(detail) && (
            <ApprovalChallenge
              key={detail.id}
              locale={locale}
              session={session}
              requestId={detail.id}
              onUnauthorized={onUnauthorized}
              onApplied={() => void showDetail(detail.id)}
            />
          )}
        </View>
      )}
    </View>
  );
}
const stylesByScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    container: {
      borderTopWidth: 1,
      borderColor: palette.divider,
      paddingTop: 12,
      gap: 10,
    },
    heading: { fontSize: 17, fontWeight: "700", color: palette.text },
    row: { flexDirection: "row", gap: 8 },
    item: {
      gap: 6,
      borderTopWidth: 1,
      borderColor: palette.divider,
      paddingTop: 10,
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
    buttonText: { color: palette.text, fontWeight: "600" },
  }),
);
