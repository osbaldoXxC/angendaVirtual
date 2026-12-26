import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { randomUUID } from "expo-crypto";
import { CreateCategorySelector } from "./CreateCategorySelector";
import { CustomModalitySelector } from "./CustomModalitySelector";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { editorStrings } from "./editor-strings";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

export type EditableAppointment = {
  id: string;
  calendarId: string;
  title: string;
  reason: string;
  place: string;
  address: string | null;
  modality: string;
  customModalityId?: string | null;
  customModalityName?: string | null;
  meetingLink?: string | null;
  phoneNumber?: string | null;
  priority: string;
  visibility: string;
  timeZone: string;
  startsAt: string;
  endsAt: string | null;
  version: number;
  cancelledAt: string | null;
  completedAt: string | null;
  completionRevision: number;
};
type Draft = {
  calendarId: string;
  title: string;
  reason: string;
  place: string;
  address: string;
  meetingLink: string;
  phoneNumber: string;
  modality: string;
  priority: string;
  visibility: string;
  timeZone: string;
  startsAt: string;
  endsAt: string;
};
type Submission = {
  path: string;
  body: Record<string, unknown>;
  mode: "create" | "edit" | "cancel" | "complete" | "delete" | "restore";
  targetId?: string;
};
type Outcome =
  | "overlap"
  | "uncertain"
  | "unavailable"
  | "completeUnavailable"
  | "transitionUnavailable"
  | "invalid"
  | "categoryUnavailable"
  | "conflict"
  | "success"
  | "unavailableKey"
  | null;

type Props = {
  locale: Locale;
  calendarId: string;
  mode: "create" | "edit" | "cancel" | "complete" | "delete";
  appointment: EditableAppointment | null;
  session: ReturnType<typeof createMobileSession>;
  onClose(): void;
  onUnauthorized(): void;
  onChanged(): void;
};

export function AppointmentEditor({
  locale,
  mode,
  appointment,
  calendarId,
  session,
  onClose,
  onUnauthorized,
  onChanged,
}: Props) {
  const { scheme, themed, palette } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = editorStrings[locale];
  const [draft, setDraft] = useState<Draft>(() => ({
    calendarId: appointment?.calendarId ?? calendarId,
    title: appointment?.title ?? "",
    reason: appointment?.reason ?? "",
    place: appointment?.place ?? "",
    address: appointment?.address ?? "",
    meetingLink: appointment?.meetingLink ?? "",
    phoneNumber: appointment?.phoneNumber ?? "",
    modality: appointment?.modality ?? "IN_PERSON",
    priority: appointment?.priority ?? "NORMAL",
    visibility: appointment?.visibility ?? "PRIVATE",
    timeZone: appointment?.timeZone ?? "",
    startsAt: "",
    endsAt: "",
  }));
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [editImpact, setEditImpact] = useState(false);
  const [customModalityId, setCustomModalityId] = useState(
    appointment?.customModalityId ?? "",
  );
  const [pending, setPending] = useState<Submission | null>(null);
  const [deletionPreview, setDeletionPreview] = useState<{
    version: number;
    impactToken: string;
    assignments: Array<{ id: string; assigneeId: string; completed: boolean }>;
  } | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [restoreTarget, setRestoreTarget] = useState<{
    id: string;
    version: number;
  } | null>(null);
  const [confirmingRestore, setConfirmingRestore] = useState(false);
  const [createdId, setCreatedId] = useState("");
  const [removeEnd, setRemoveEnd] = useState(false);
  const update = (name: keyof Draft, value: string) =>
    setDraft((old) => ({ ...old, [name]: value }));
  async function loadDeletionPreview() {
    if (!appointment || inFlight.current || pending) return;
    inFlight.current = true;
    setBusy(true);
    setPreviewError(false);
    try {
      const response = await session.read(
        `/api/v1/appointments/${encodeURIComponent(appointment.id)}/deletion-preview`,
      );
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      const uuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (
        data.version !== appointment.version ||
        typeof data.impactToken !== "string" ||
        !/^[0-9a-f]{64}$/.test(data.impactToken) ||
        !Array.isArray(data.assignments) ||
        !data.assignments.every(
          (item: { id: unknown; assigneeId: unknown; completed: unknown }) =>
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.assigneeId === "string" &&
            uuid.test(item.assigneeId) &&
            typeof item.completed === "boolean",
        )
      )
        throw Error();
      setDeletionPreview(data);
    } catch {
      setDeletionPreview(null);
      setPreviewError(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function createRequestKey() {
    try {
      return randomUUID();
    } catch {
      setOutcome("unavailableKey");
      return null;
    }
  }

  async function transmit(submission: Submission, token?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setOutcome(null);
    try {
      const response = await session.write(submission.path, {
        ...submission.body,
        ...(token ? { overlapConfirmation: token } : {}),
      });
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 200 || response.status === 201) {
        if (submission.mode === "create") {
          const data = await response.json();
          if (
            typeof data.id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              data.id,
            )
          ) {
            setOutcome("uncertain");
            return;
          }
          setCreatedId(data.id);
        }
        if (submission.mode === "complete") {
          const data = await response.json();
          if (
            !Number.isInteger(data.version) ||
            !Number.isInteger(data.completionRevision) ||
            data.completionRevision < 1
          ) {
            setOutcome("uncertain");
            return;
          }
        }
        if (submission.mode === "delete" || submission.mode === "restore") {
          const data = await response.json();
          if (
            typeof submission.body.baseVersion !== "number" ||
            !Number.isInteger(data.version) ||
            data.version !== submission.body.baseVersion + 1 ||
            !submission.targetId
          ) {
            setOutcome("uncertain");
            return;
          }
          setRestoreTarget(
            submission.mode === "delete"
              ? { id: submission.targetId, version: data.version }
              : null,
          );
          setConfirmingRestore(false);
        }
        setPending(null);
        setConfirmation(null);
        setOutcome("success");
        onChanged();
        return;
      }
      if (response.status === 409) {
        const data = await response.json().catch(() => null);
        if (
          data?.code === "OVERLAP_CONFIRMATION_REQUIRED" &&
          typeof data.confirmationToken === "string"
        ) {
          setConfirmation(data.confirmationToken);
          setOutcome("overlap");
          return;
        }
        setPending(null);
        setOutcome("conflict");
        return;
      }
      if (response.status === 400) {
        setPending(null);
        setOutcome("invalid");
        return;
      }
      if (response.status === 404 || response.status === 412) {
        setPending(null);
        setOutcome(
          response.status === 404 && submission.mode === "create"
            ? "categoryUnavailable"
            : "conflict",
        );
        return;
      }
      setOutcome(
        response.status === 503
          ? submission.mode === "complete"
            ? "completeUnavailable"
            : submission.mode === "delete" || submission.mode === "restore"
              ? "transitionUnavailable"
              : "unavailable"
          : "uncertain",
      );
    } catch {
      setOutcome("uncertain");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function submit() {
    if (
      busy ||
      pending ||
      inFlight.current ||
      (mode === "delete" && !deletionPreview)
    )
      return;
    if (mode === "edit" && !editImpact) {
      setOutcome("invalid");
      return;
    }
    if (
      (mode === "create" || mode === "edit") &&
      (!draft.title.trim() ||
        !draft.reason.trim() ||
        !draft.place.trim() ||
        !draft.timeZone.trim() ||
        !draft.startsAt.trim() ||
        (draft.modality === "CUSTOM" && !customModalityId) ||
        (draft.modality === "IN_PERSON" && !draft.address.trim()) ||
        (mode === "edit" &&
          appointment?.endsAt &&
          !removeEnd &&
          !draft.endsAt.trim()))
    ) {
      setOutcome("invalid");
      return;
    }
    const requestKey = createRequestKey();
    if (!requestKey) return;
    let submission: Submission;
    if (mode === "delete" && appointment)
      submission = {
        mode,
        targetId: appointment.id,
        path: `/api/v1/appointments/${appointment.id}/delete`,
        body: {
          requestKey,
          baseVersion: appointment.version,
          confirmed: true,
          impactToken: deletionPreview!.impactToken,
        },
      };
    else if (mode === "complete" && appointment)
      submission = {
        mode,
        path: `/api/v1/appointments/${appointment.id}/complete`,
        body: { requestKey, baseVersion: appointment.version, confirmed: true },
      };
    else if (mode === "cancel" && appointment)
      submission = {
        mode,
        path: `/api/v1/appointments/${appointment.id}/cancel`,
        body: { requestKey, baseVersion: appointment.version, confirmed: true },
      };
    else if (mode === "edit" && appointment)
      submission = {
        mode,
        path: `/api/v1/appointments/${appointment.id}/edit`,
        body: {
          requestKey,
          baseVersion: appointment.version,
          discardReminders: true,
          title: draft.title,
          reason: draft.reason,
          place: draft.place,
          ...(draft.address ? { address: draft.address } : {}),
          modality: draft.modality,
          meetingLink:
            draft.modality === "VIRTUAL"
              ? draft.meetingLink.trim() || null
              : null,
          phoneNumber:
            draft.modality === "PHONE"
              ? draft.phoneNumber.trim() || null
              : null,
          ...(draft.modality === "CUSTOM" ? { customModalityId } : {}),
          priority: draft.priority,
          visibility: draft.visibility,
          timeZone: draft.timeZone,
          startsAt: draft.startsAt,
          ...(draft.endsAt ? { endsAt: draft.endsAt } : {}),
        },
      };
    else if (mode === "create")
      submission = {
        mode,
        path: "/api/v1/appointments/",
        body: {
          requestKey,
          calendarId: draft.calendarId,
          ...(categoryIds.length ? { categoryIds: [...categoryIds] } : {}),
          title: draft.title,
          reason: draft.reason,
          place: draft.place,
          ...(draft.address ? { address: draft.address } : {}),
          modality: draft.modality,
          meetingLink:
            draft.modality === "VIRTUAL"
              ? draft.meetingLink.trim() || null
              : null,
          phoneNumber:
            draft.modality === "PHONE"
              ? draft.phoneNumber.trim() || null
              : null,
          ...(draft.modality === "CUSTOM" ? { customModalityId } : {}),
          priority: draft.priority,
          visibility: draft.visibility,
          timeZone: draft.timeZone,
          startsAt: draft.startsAt,
          ...(draft.endsAt ? { endsAt: draft.endsAt } : {}),
        },
      };
    else return;
    setPending(submission);
    void transmit(submission);
  }
  const button = (
    label: string,
    action: () => void,
    disabled = false,
    selected = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={action}
      style={[
        styles.button,
        selected && styles.selected,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[themed.text, styles.buttonText]}>{label}</Text>
    </Pressable>
  );
  const input = (label: string, name: keyof Draft, disabled = false) => (
    <View style={styles.field}>
      <Text style={[themed.text, styles.label]}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        editable={!pending && !busy && !disabled}
        autoCorrect={false}
        value={draft[name]}
        onChangeText={(value) => update(name, value)}
        style={[themed.input, styles.input]}
      />
    </View>
  );
  const choices = (
    label: string,
    name: keyof Draft,
    options: Array<[string, string]>,
    disabled = false,
  ) => (
    <View style={styles.field}>
      <Text style={[themed.text, styles.label]}>{label}</Text>
      <View style={styles.row}>
        {options.map(([value, labelText]) => (
          <View key={value}>
            {button(
              labelText,
              () => update(name, value),
              Boolean(pending) || busy || disabled,
              draft[name] === value,
            )}
          </View>
        ))}
      </View>
    </View>
  );
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={[themed.text, styles.heading]}>
        {mode === "create"
          ? t.create
          : mode === "edit"
            ? t.edit
            : mode === "complete"
              ? t.complete
              : mode === "delete"
                ? t.delete
                : t.cancel}
      </Text>
      {appointment && (
        <>
          <Text style={themed.text}>
            {appointment.title} · {t.current} {appointment.version}
          </Text>
          <Text style={themed.text}>
            {t.startUTC}: {appointment.startsAt}
          </Text>
          {appointment.endsAt && (
            <Text style={themed.text}>
              {t.endUTC}: {appointment.endsAt}
            </Text>
          )}
        </>
      )}
      {mode === "cancel" && <Text style={themed.text}>{t.warning}</Text>}
      {mode === "complete" && (
        <Text style={themed.text}>{t.completeWarning}</Text>
      )}
      {mode === "delete" && <Text style={themed.text}>{t.deleteWarning}</Text>}
      {mode === "delete" && (
        <View>
          {button(
            locale === "es-MX"
              ? "Consultar responsables afectados"
              : "Review affected assignees",
            () => void loadDeletionPreview(),
            busy || !!pending,
          )}
          {previewError && (
            <Text style={themed.text} accessibilityRole="alert">
              {locale === "es-MX"
                ? "No se pudo consultar el impacto o la cita cambió. Vuelve a abrirla."
                : "Could not review the impact or the appointment changed. Reopen it."}
            </Text>
          )}
          {deletionPreview && (
            <>
              <Text style={themed.text}>
                {locale === "es-MX"
                  ? "Al eliminar se retirarán estos responsables; restaurar no los devuelve."
                  : "Deletion removes these assignees; restoring does not restore them."}
              </Text>
              {deletionPreview.assignments.length === 0 ? (
                <Text style={themed.text}>
                  {locale === "es-MX"
                    ? "Sin responsables activos."
                    : "No active assignees."}
                </Text>
              ) : (
                deletionPreview.assignments.map((a) => (
                  <Text style={themed.text} key={a.id}>
                    {a.assigneeId}
                    {a.completed
                      ? locale === "es-MX"
                        ? " · Realizada"
                        : " · Completed"
                      : ""}
                  </Text>
                ))
              )}
            </>
          )}
        </View>
      )}
      {outcome && (
        <Text
          accessibilityRole={outcome === "success" ? "text" : "alert"}
          accessibilityLiveRegion="polite"
          style={[themed.text, styles.notice]}
        >
          {t[outcome]}
        </Text>
      )}
      {pending && <Text style={themed.text}>{t.locked}</Text>}
      {createdId !== "" && (
        <Text style={themed.text} selectable>
          {t.id}: {createdId}
        </Text>
      )}
      {(mode === "create" || mode === "edit") && outcome !== "success" && (
        <>
          {mode === "edit" &&
            button(
              (editImpact ? "✓ " : "") +
                (locale === "es-MX"
                  ? "Acepto que se cancelen los avisos pendientes y los responsables den un nuevo acuse; podré configurar nuevos avisos."
                  : "I understand pending reminders will be cancelled and assignees must acknowledge the new revision; I can configure new reminders."),
              () => setEditImpact(!editImpact),
              Boolean(pending) || busy,
              editImpact,
            )}
          {mode === "create" && (
            <>
              {input(t.calendarId, "calendarId")}
              <CreateCategorySelector
                locale={locale}
                session={session}
                selected={categoryIds}
                onChange={setCategoryIds}
                disabled={Boolean(pending) || busy}
                onUnauthorized={onUnauthorized}
              />
            </>
          )}
          {input(t.title, "title")}
          {input(t.reason, "reason")}
          {input(t.place, "place")}
          {choices(t.modality, "modality", [
            ["IN_PERSON", t.inPerson],
            ["VIRTUAL", t.virtual],
            ["PHONE", t.phone],
            ["CUSTOM", locale === "es-MX" ? "Personalizada" : "Custom"],
          ])}
          {draft.modality === "CUSTOM" && (
            <CustomModalitySelector
              locale={locale}
              session={session}
              selected={customModalityId}
              onChange={setCustomModalityId}
              disabled={Boolean(pending) || busy}
              onUnauthorized={onUnauthorized}
            />
          )}
          {draft.modality === "VIRTUAL" && (
            <>
              <Text style={themed.text}>
                {locale === "es-MX"
                  ? "Enlace de reunión (opcional)"
                  : "Meeting link (optional)"}
              </Text>
              <TextInput
                placeholderTextColor={palette.muted}
                accessibilityLabel={
                  locale === "es-MX" ? "Enlace de reunión" : "Meeting link"
                }
                editable={!busy && !pending}
                maxLength={4096}
                value={draft.meetingLink}
                onChangeText={(value) => update("meetingLink", value)}
                style={[themed.input, { borderWidth: 1, padding: 8 }]}
              />
            </>
          )}
          {draft.modality === "PHONE" && (
            <>
              <Text style={themed.text}>
                {locale === "es-MX"
                  ? "Teléfono (opcional)"
                  : "Phone number (optional)"}
              </Text>
              <TextInput
                placeholderTextColor={palette.muted}
                accessibilityLabel={
                  locale === "es-MX" ? "Teléfono" : "Phone number"
                }
                editable={!busy && !pending}
                maxLength={4096}
                value={draft.phoneNumber}
                onChangeText={(value) => update("phoneNumber", value)}
                style={[themed.input, { borderWidth: 1, padding: 8 }]}
              />
            </>
          )}
          {mode === "edit" &&
            (appointment?.meetingLink || appointment?.phoneNumber) && (
              <Text style={themed.text}>
                {locale === "es-MX"
                  ? "Al cambiar de modalidad se eliminará el contacto incompatible al guardar."
                  : "Changing modality removes the incompatible contact when saved."}
              </Text>
            )}
          {input(t.address, "address")}
          {choices(t.priority, "priority", [
            ["LOW", t.low],
            ["NORMAL", t.normal],
            ["HIGH", t.high],
            ["URGENT", t.urgent],
          ])}
          {choices(
            t.visibility,
            "visibility",
            [
              ["PRIVATE", t.private],
              ["SHARED", t.shared],
            ],
            mode === "edit",
          )}
          {input(t.zone, "timeZone")}
          <Text style={themed.text}>{t.hint}</Text>
          {input(t.start, "startsAt")}
          {input(t.end, "endsAt", removeEnd)}
          {mode === "edit" &&
            appointment?.endsAt &&
            button(
              removeEnd ? t.keepEnd : t.removeEnd,
              () => {
                setRemoveEnd(!removeEnd);
                if (!removeEnd) update("endsAt", "");
              },
              Boolean(pending) || busy,
              removeEnd,
            )}
        </>
      )}
      {!pending &&
        outcome !== "success" &&
        button(
          mode === "cancel"
            ? t.confirmCancel
            : mode === "complete"
              ? t.confirmComplete
              : mode === "delete"
                ? t.confirmDelete
                : t.save,
          submit,
          busy || (mode === "delete" && !deletionPreview),
        )}
      {pending &&
        outcome === "overlap" &&
        confirmation &&
        button(
          t.confirmOverlap,
          () => void transmit(pending, confirmation),
          busy,
        )}
      {pending &&
        (outcome === "uncertain" ||
          outcome === "unavailable" ||
          outcome === "completeUnavailable" ||
          outcome === "transitionUnavailable") &&
        button(
          t.retry,
          () => void transmit(pending, confirmation ?? undefined),
          busy,
        )}
      {restoreTarget &&
        outcome === "success" &&
        !confirmingRestore &&
        button(t.restore, () => setConfirmingRestore(true), busy)}
      {restoreTarget && outcome === "success" && confirmingRestore && (
        <View>
          <Text style={themed.text}>{t.restoreWarning}</Text>
          {button(
            t.confirmRestore,
            () => {
              if (inFlight.current) return;
              const requestKey = createRequestKey();
              if (!requestKey) return;
              const submission: Submission = {
                mode: "restore",
                targetId: restoreTarget.id,
                path: `/api/v1/appointments/${restoreTarget.id}/restore`,
                body: {
                  requestKey,
                  baseVersion: restoreTarget.version,
                  confirmed: true,
                },
              };
              setPending(submission);
              void transmit(submission);
            },
            busy,
          )}
          {button(t.back, () => setConfirmingRestore(false), busy)}
        </View>
      )}
      {button(
        outcome === "success" ? t.close : t.back,
        onClose,
        busy || Boolean(pending && outcome !== "overlap"),
      )}
    </View>
  );
}
const stylesByScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    panel: {
      borderTopWidth: 1,
      borderColor: palette.divider,
      paddingTop: 18,
      gap: 16,
    },
    heading: { fontSize: 20, fontWeight: "700", color: palette.text },
    field: { gap: 5 },
    label: { color: palette.text, fontWeight: "600" },
    input: {
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 9,
      minHeight: 48,
      paddingHorizontal: 12,
      color: palette.text,
    },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    button: {
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 9,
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
