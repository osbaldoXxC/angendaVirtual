import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { randomUUID } from "expo-crypto";
import { ReassignmentProposal } from "./ReassignmentProposal";
import { SelectAssignedForRequest } from "./SelectAssignedForRequest";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { collaborationMessages } from "./collaboration-messages";
import { CollaborationLists } from "./CollaborationLists";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

type Action = "invite" | "accept" | "revoke" | "create" | "reject" | "withdraw";
type Prepared = {
  action: Action;
  path: string;
  body: Record<string, unknown>;
  replaySafe: boolean;
};
type Status =
  | "invalid"
  | "denied"
  | "conflict"
  | "unavailable"
  | "uncertain"
  | "success"
  | "genericInvite"
  | "created"
  | null;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function Collaboration({
  locale,
  session,
  onUnauthorized,
  area,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  area?: "requests" | "links";
}) {
  const { scheme, themed, palette } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = collaborationMessages[locale];
  const [action, setAction] = useState<Action>(
    area === "requests" ? "create" : "invite",
  );
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [assistantId, setAssistantId] = useState("");
  const [appointmentId, setAppointmentId] = useState("");
  const [requestId, setRequestId] = useState("");
  const [version, setVersion] = useState("");
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  const [place, setPlace] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [targetAssigneeId, setTargetAssigneeId] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    id: string;
    expiresAt: string;
  } | null>(null);
  function clear() {
    setPrepared(null);
    setStatus(null);
    setResult(null);
    setEmail("");
    setToken("");
    setAssistantId("");
    setAppointmentId("");
    setRequestId("");
    setVersion("");
    setTitle("");
    setReason("");
    setPlace("");
    setAssignmentId("");
    setTargetAssigneeId("");
  }
  function prepare() {
    setStatus(null);
    let value: Prepared;
    if (action === "invite" && email.trim())
      value = {
        action,
        path: "/api/v1/assistant-invitations/",
        body: { email: email.trim() },
        replaySafe: false,
      };
    else if (
      action === "accept" &&
      /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(token)
    )
      value = {
        action,
        path: "/api/v1/assistant-invitations/accept",
        body: { token },
        replaySafe: false,
      };
    else if (action === "revoke" && uuid.test(assistantId))
      value = {
        action,
        path: `/api/v1/assistant-links/${assistantId}/revoke`,
        body: {},
        replaySafe: true,
      };
    else if (
      action === "create" &&
      uuid.test(appointmentId) &&
      /^[1-9]\d*$/.test(version) &&
      Number.isSafeInteger(Number(version)) &&
      (title.trim() ||
        reason.trim() ||
        place.trim() ||
        (uuid.test(assignmentId) && uuid.test(targetAssigneeId))) &&
      ((!assignmentId && !targetAssigneeId) ||
        (uuid.test(assignmentId) && uuid.test(targetAssigneeId)))
    ) {
      let requestKey: string;
      try {
        requestKey = randomUUID();
      } catch {
        setStatus("unavailable");
        return;
      }
      value = {
        action,
        path: "/api/v1/change-requests/",
        body: {
          appointmentId,
          requestKey,
          baseVersion: Number(version),
          patch: {
            ...(title.trim() ? { title: title.trim() } : {}),
            ...(reason.trim() ? { reason: reason.trim() } : {}),
            ...(place.trim() ? { place: place.trim() } : {}),
            ...(assignmentId && targetAssigneeId
              ? { reassignment: { assignmentId, targetAssigneeId } }
              : {}),
          },
        },
        replaySafe: true,
      };
    } else if (
      (action === "reject" || action === "withdraw") &&
      uuid.test(requestId)
    )
      value = {
        action,
        path: `/api/v1/change-requests/${requestId}/${action}`,
        body: reason.trim() ? { reason: reason.trim() } : {},
        replaySafe: true,
      };
    else {
      setStatus("invalid");
      return;
    }
    setPrepared(value);
  }
  async function transmit() {
    if (!prepared || busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const response = await session.write(prepared.path, prepared.body);
      if (!response || response.status === 401) {
        clear();
        onUnauthorized();
        return;
      }
      if (prepared.action === "invite" && response.status === 202) {
        setStatus("genericInvite");
        setToken("");
        return;
      }
      if (
        prepared.action === "create" &&
        (response.status === 201 || response.status === 200)
      ) {
        const data = await response.json();
        if (typeof data.id !== "string" || typeof data.expiresAt !== "string") {
          setStatus("uncertain");
          return;
        }
        setResult({ id: data.id, expiresAt: data.expiresAt });
        setStatus("created");
        return;
      }
      if (
        prepared.action !== "invite" &&
        prepared.action !== "create" &&
        response.status === 204
      ) {
        setToken("");
        setStatus("success");
        return;
      }
      if (response.status === 400) {
        setPrepared(null);
        setStatus("invalid");
        return;
      }
      if (response.status === 403 || response.status === 404) {
        setPrepared(null);
        setStatus("denied");
        return;
      }
      if (response.status === 409 || response.status === 412) {
        setPrepared(null);
        setStatus("conflict");
        return;
      }
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      setStatus("uncertain");
    } finally {
      setBusy(false);
    }
  }
  const finalized =
    status === "success" || status === "genericInvite" || status === "created";
  const button = (
    label: string,
    handler: () => void,
    disabled = false,
    selected = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled, selected }}
      disabled={busy || disabled}
      onPress={handler}
      style={[
        styles.button,
        selected && styles.selected,
        (busy || disabled) && styles.disabled,
      ]}
    >
      <Text style={[themed.text, styles.buttonText]}>{label}</Text>
    </Pressable>
  );
  const input = (
    label: string,
    value: string,
    change: (value: string) => void,
    secret = false,
  ) => (
    <View style={styles.field}>
      <Text style={[themed.text, styles.label]}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={secret}
        value={value}
        onChangeText={change}
        style={[themed.input, styles.input]}
      />
    </View>
  );
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={[themed.text, styles.heading]}>
        {t.title}
      </Text>
      <Text style={themed.text}>{t.missingList}</Text>
      {status && (
        <Text
          accessibilityRole={finalized ? "text" : "alert"}
          accessibilityLiveRegion="polite"
          style={[themed.text, styles.notice]}
        >
          {t[status]}
        </Text>
      )}
      {result && (
        <Text style={themed.text} selectable>
          {t.resultId}: {result.id}
          {"\n"}
          {t.expires}:{" "}
          {new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeStyle: "short",
            hour12: true,
          }).format(new Date(result.expiresAt))}
        </Text>
      )}
      {!prepared && (
        <CollaborationLists
          view={area}
          locale={locale}
          session={session}
          onUnauthorized={onUnauthorized}
          onUseLink={(id) => {
            setAssistantId(id);
            setAction("revoke");
            setStatus(null);
          }}
          onUseRequest={(id, nextAction) => {
            setRequestId(id);
            setReason("");
            setAction(nextAction);
            setStatus(null);
          }}
        />
      )}
      {!prepared && (
        <>
          <Text style={[themed.text, styles.label]}>{t.choose}</Text>
          <View style={styles.row}>
            {(
              [
                "invite",
                "accept",
                "revoke",
                "create",
                "reject",
                "withdraw",
              ] as Action[]
            )
              .filter((item) => {
                if (!area) return true;
                const isRequest =
                  item === "create" || item === "reject" || item === "withdraw";
                return area === "requests" ? isRequest : !isRequest;
              })
              .map((item) => (
                <View key={item}>
                  {button(
                    t[item],
                    () => {
                      setAction(item);
                      setStatus(null);
                    },
                    false,
                    action === item,
                  )}
                </View>
              ))}
          </View>
          {action === "invite" && input(t.email, email, setEmail)}
          {action === "accept" && input(t.token, token, setToken, true)}
          {action === "revoke" &&
            input(t.assistantId, assistantId, setAssistantId)}
          {action === "create" && (
            <>
              <SelectAssignedForRequest
                locale={locale}
                session={session}
                onUnauthorized={onUnauthorized}
                onSelect={(value) => {
                  setAppointmentId(value.appointmentId);
                  setAssignmentId(value.assignmentId);
                  setVersion(String(value.version));
                }}
              />
              {input(t.appointmentId, appointmentId, (value) => {
                setAppointmentId(value);
                setAssignmentId("");
              })}
              {input(t.baseVersion, version, setVersion)}
              {input(t.titleField, title, setTitle)}
              {input(t.reasonField, reason, setReason)}
              {input(t.placeField, place, setPlace)}
              <Text style={themed.text}>
                {locale === "es-MX"
                  ? "Reasignación opcional: indica la asignación actual y el colaborador de destino. Requiere aprobación del propietario."
                  : "Optional reassignment: enter the current assignment and destination collaborator. Owner approval is required."}
              </Text>
              {input(
                locale === "es-MX" ? "ID de asignación" : "Assignment ID",
                assignmentId,
                setAssignmentId,
              )}
              {input(
                locale === "es-MX"
                  ? "ID del colaborador de destino"
                  : "Destination collaborator ID",
                targetAssigneeId,
                setTargetAssigneeId,
              )}
            </>
          )}
          {(action === "reject" || action === "withdraw") && (
            <>
              {input(t.requestId, requestId, setRequestId)}
              {input(t.resolutionReason, reason, setReason)}
            </>
          )}
          {button(t.review, prepare)}
        </>
      )}
      {prepared && !status && (
        <>
          <Text style={themed.text}>{t.warning}</Text>
          <Text style={[themed.text, styles.label]}>
            {t[prepared.action]}{" "}
            {prepared.action === "invite"
              ? email
              : prepared.action === "revoke"
                ? assistantId
                : prepared.action === "create"
                  ? appointmentId
                  : prepared.action === "reject" ||
                      prepared.action === "withdraw"
                    ? requestId
                    : ""}
          </Text>
          <ReassignmentProposal patch={prepared.body.patch} locale={locale} />
          {button(busy ? t.sending : t.confirm, () => void transmit())}
          {button(t.back, () => setPrepared(null))}
        </>
      )}
      {prepared &&
        (status === "uncertain" || status === "unavailable") &&
        prepared.replaySafe &&
        button(t.retry, () => void transmit())}
      {prepared && status && button(t.close, clear)}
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
    field: { gap: 5 },
    label: { color: palette.text, fontWeight: "600" },
    input: {
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 6,
      minHeight: 48,
      paddingHorizontal: 12,
      color: palette.text,
    },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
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
    disabled: { opacity: 0.6 },
    buttonText: { color: palette.text, fontWeight: "600" },
    notice: {
      padding: 10,
      backgroundColor: palette.infoSurface,
      color: palette.text,
    },
  }),
);
