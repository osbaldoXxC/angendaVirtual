import { LoadingSkeleton } from "./LoadingSkeleton";
import { CivilAppointments, type CivilPreset } from "./CivilAppointments";
import { AppointmentSchedule, type LocalSchedule } from "./AppointmentSchedule";
import { CreateCategorySelector } from "./CreateCategorySelector";
import { CustomModalitySelector } from "./CustomModalitySelector";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { getWithSession, post } from "./http";
import { editorMessages } from "./editor-messages";
import type { Locale } from "./messages";

export const timeZones = [
  "UTC",
  ...(Intl.supportedValuesOf?.("timeZone") ?? []).filter(
    (zone) => zone !== "UTC",
  ),
];

// Derive each offset from its own instant. A meeting can span a clock change.
function editorInstant(value: string | null | undefined, timeZone: string) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    }).formatToParts(date);
    const part = (name: string) =>
      parts.find((item) => item.type === name)?.value;
    const offset = part("timeZoneName")?.replace(/^GMT/, "");
    if (offset === undefined || (offset && !/^[+-]\d{2}:\d{2}$/.test(offset)))
      return "";
    const fraction = date.getUTCMilliseconds()
      ? date.toISOString().slice(19, 23)
      : "";
    return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}${fraction}${offset || "Z"}`;
  } catch {
    return "";
  }
}

// Match both offsets on a daylight-saving transition. Never choose silently between two instants.
export function resolveTime(wall: string, zone: string) {
  const time = Date.parse(wall + "Z");
  if (!Number.isFinite(time)) return "";
  const offsets = new Set<string>();
  for (const hours of [-24, 0, 24]) {
    const value = editorInstant(
      new Date(time + hours * 3600000).toISOString(),
      zone,
    );
    if (value) offsets.add(value.slice(19));
  }
  const matches = [...offsets]
    .map((offset) => wall + offset)
    .filter((value) => matchesZone(value, zone));
  return matches.length === 1 ? matches[0] : "";
}

function matchesZone(value: string, timeZone: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  )
    return false;
  return editorInstant(value, timeZone).slice(0, 19) === value.slice(0, 19);
}

export type EditableAppointment = {
  id: string;
  calendarId: string;
  title: string;
  reason: string;
  place: string;
  address: string | null;
  modality: "IN_PERSON" | "VIRTUAL" | "PHONE" | "CUSTOM";
  customModalityId?: string | null;
  customModalityName?: string | null;
  meetingLink?: string | null;
  phoneNumber?: string | null;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  visibility: "PRIVATE" | "SHARED";
  timeZone: string;
  startsAt: string;
  endsAt: string | null;
  version: number;
};
type Draft = {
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
  action: "create" | "edit" | "cancel" | "complete" | "delete" | "restore";
  targetId?: string;
};
type Outcome =
  | "overlap"
  | "uncertain"
  | "unavailable"
  | "completeUnavailable"
  | "transitionUnavailable"
  | "conflict"
  | "categoryUnavailable"
  | "invalidTime"
  | "invalidRange"
  | "invalid"
  | "success"
  | null;

export function AppointmentEditor({
  locale,
  appointment,
  mode,
  calendarId,
  onClose,
  onUnauthorized,
  onChanged,
  onBack,
  onCivilCreated,
  defaultZone,
  selectedDay = "",
  onPeople,
}: {
  locale: Locale;
  appointment: EditableAppointment | null;
  calendarId: string;
  mode: "create" | "edit" | "cancel" | "complete" | "delete";
  onClose(): void;
  onUnauthorized(): void;
  onChanged(): void;
  onBack?(): void;
  onCivilCreated?(): void;
  defaultZone?: string;
  selectedDay?: string;
  onPeople?(): void;
}) {
  const t = editorMessages[locale];
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
    const editor = heading.current?.closest(".editor");
    function keepFocusVisible() {
      const active = document.activeElement;
      if (active && editor?.contains(active)) {
        active.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
    window.addEventListener("resize", keepFocusVisible);
    return () => window.removeEventListener("resize", keepFocusVisible);
  }, []);
  const timeZoneListId = useId();
  const [draft, setDraft] = useState<Draft>(() => ({
    title: appointment?.title ?? "",
    reason: appointment?.reason ?? "",
    place: appointment?.place ?? "",
    address: appointment?.address ?? "",
    meetingLink: appointment?.meetingLink ?? "",
    phoneNumber: appointment?.phoneNumber ?? "",
    modality: appointment?.modality ?? "IN_PERSON",
    priority: appointment?.priority ?? "NORMAL",
    visibility: appointment?.visibility ?? "PRIVATE",
    timeZone:
      appointment?.timeZone ??
      defaultZone ??
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    startsAt: appointment
      ? editorInstant(appointment.startsAt, appointment.timeZone)
      : "",
    endsAt: appointment
      ? editorInstant(appointment.endsAt, appointment.timeZone)
      : "",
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
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (outcome) feedback.current?.scrollIntoView({ block: "nearest" });
  }, [outcome]);
  const [overlapToken, setOverlapToken] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [restoreTarget, setRestoreTarget] = useState<{
    id: string;
    version: number;
  } | null>(null);
  const [confirmingRestore, setConfirmingRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createdId, setCreatedId] = useState("");
  const [removeEnd, setRemoveEnd] = useState(false);
  const es = locale === "es-MX";
  const [civil, setCivil] = useState<CivilPreset | null>(null);
  const [allDay, setAllDay] = useState({ endDate: "", busy: true });
  const [schedule, setSchedule] = useState<LocalSchedule>(() => ({
    day: draft.startsAt.slice(0, 10) || selectedDay,
    from: draft.startsAt.slice(11, 16),
    until: draft.endsAt.slice(11, 16),
    endDay:
      draft.endsAt.slice(0, 10) === draft.startsAt.slice(0, 10)
        ? ""
        : draft.endsAt.slice(0, 10),
  }));
  function applySchedule(next: LocalSchedule, zone = draft.timeZone) {
    setSchedule(next);
    const resolve = (day: string, clock: string, original: string) => {
      if (!day || !clock) return "";
      const wall = day + "T" + clock;
      if (
        zone === draft.timeZone &&
        original.slice(0, 16) === wall &&
        matchesZone(original, zone)
      )
        return original;
      return resolveTime(wall + (clock.length === 5 ? ":00" : ""), zone);
    };
    const startsAt = resolve(next.day, next.from, draft.startsAt);
    const endsAt = removeEnd
      ? ""
      : resolve(next.endDay || next.day, next.until, draft.endsAt);
    setDraft((old) => ({ ...old, startsAt, endsAt, timeZone: zone }));
  }
  function manualTime(key: "startsAt" | "endsAt", value: string) {
    const next = { ...draft, [key]: value };
    setDraft(next);
    if (!value || matchesZone(value, draft.timeZone)) {
      const day = next.startsAt.slice(0, 10);
      setSchedule({
        day,
        from: next.startsAt.slice(11, 16),
        until: next.endsAt.slice(11, 16),
        endDay:
          day === next.endsAt.slice(0, 10) ? "" : next.endsAt.slice(0, 10),
      });
    }
  }
  function chooseCivil(type: CivilPreset["type"], repeat = false) {
    setCivil({
      ...allDay,
      type,
      repeat,
      startDate: schedule.day,
      categoryIds,
      customModalityId,
      modality: draft.modality,
      meetingLink: draft.meetingLink,
      phoneNumber: draft.phoneNumber,
      title: draft.title,
      reason: draft.reason,
      place: draft.place,
      address: draft.address,
      priority: draft.priority,
      visibility: draft.visibility,
    });
    heading.current?.focus();
  }
  function resumeTimed(created: boolean, changes: CivilPreset) {
    if (created) {
      onCivilCreated?.();
      return;
    }
    const {
      categoryIds,
      customModalityId,
      startDate,
      endDate,
      busy,
      title,
      reason,
      place,
      address,
      modality,
      meetingLink,
      phoneNumber,
      priority,
      visibility,
    } = changes;
    const fields = {
      title,
      reason,
      place,
      address,
      modality,
      meetingLink,
      phoneNumber,
      priority,
      visibility,
    };
    setAllDay({ endDate, busy });
    setCategoryIds(categoryIds);
    setCustomModalityId(customModalityId);
    if (schedule.day !== startDate)
      applySchedule({ ...schedule, day: startDate });
    setDraft((old) => ({ ...old, ...fields }));
    setCivil(null);
    heading.current?.focus();
  }
  const update = (key: keyof Draft, value: string) =>
    setDraft((old) => ({ ...old, [key]: value }));
  async function loadDeletionPreview() {
    if (!appointment || inFlight.current || pending) return;
    inFlight.current = true;
    setBusy(true);
    setPreviewError(false);
    try {
      const response = await getWithSession(
        `/api/v1/appointments/${encodeURIComponent(appointment.id)}/deletion-preview`,
      );
      if (response.status === 401) {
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
  async function transmit(submission: Submission, confirmation?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setOutcome(null);
    try {
      const response = await post(submission.path, {
        ...submission.body,
        ...(confirmation ? { overlapConfirmation: confirmation } : {}),
      });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 200 || response.status === 201) {
        const data = await response.json();
        if (submission.action === "create") {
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
        } else if (submission.action === "complete") {
          if (
            !Number.isInteger(data.version) ||
            data.version !== submission.body.baseVersion ||
            !Number.isInteger(data.completionRevision) ||
            data.completionRevision < 1
          ) {
            setOutcome("uncertain");
            return;
          }
        } else {
          // Edit, cancellation, deletion and restoration each advance one
          // revision. Keep the original request key on an uncertain receipt.
          if (
            typeof submission.body.baseVersion !== "number" ||
            !Number.isInteger(data.version) ||
            data.version !== submission.body.baseVersion + 1
          ) {
            setOutcome("uncertain");
            return;
          }
        }
        if (submission.action === "delete" || submission.action === "restore") {
          if (!submission.targetId) {
            setOutcome("uncertain");
            return;
          }
          setRestoreTarget(
            submission.action === "delete"
              ? { id: submission.targetId, version: data.version }
              : null,
          );
          setConfirmingRestore(false);
        }
        setPending(null);
        setOutcome("success");
        setOverlapToken(null);
        if (submission.path === "/api/v1/appointments/civil")
          onCivilCreated?.();
        else onChanged();
        return;
      }
      if (response.status === 409) {
        const data = await response.json().catch(() => null);
        if (
          data?.code === "OVERLAP_CONFIRMATION_REQUIRED" &&
          typeof data.confirmationToken === "string"
        ) {
          setOverlapToken(data.confirmationToken);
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
          response.status === 404 && submission.action === "create"
            ? "categoryUnavailable"
            : "conflict",
        );
        return;
      }
      setOutcome(
        response.status === 503
          ? submission.action === "complete"
            ? "completeUnavailable"
            : submission.action === "delete" || submission.action === "restore"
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
  function submit(event: FormEvent) {
    event.preventDefault();
    if (
      busy ||
      pending ||
      inFlight.current ||
      (mode === "create" && !calendarId.trim()) ||
      (mode === "delete" && !deletionPreview)
    )
      return;
    if (
      (mode === "create" || mode === "edit") &&
      ((schedule.from && !draft.startsAt) ||
        (!removeEnd && schedule.until && (!schedule.from || !draft.endsAt)))
    ) {
      setOutcome("invalidTime");
      return;
    }
    if (mode === "edit" && !editImpact) {
      setOutcome("invalid");
      return;
    }
    if (
      (mode === "create" || mode === "edit") &&
      (!draft.title.trim() ||
        !draft.reason.trim() ||
        !draft.timeZone.trim() ||
        (mode === "edit"
          ? !draft.startsAt.trim()
          : !schedule.day && !draft.startsAt.trim()) ||
        (draft.modality === "CUSTOM" && !customModalityId) ||
        (mode === "edit" &&
          appointment?.endsAt &&
          !removeEnd &&
          !draft.endsAt.trim()))
    ) {
      setOutcome("invalid");
      return;
    }
    if (mode === "create" || mode === "edit") {
      const { startsAt, endsAt, timeZone } = draft;
      if (
        (startsAt && !matchesZone(startsAt, timeZone)) ||
        (endsAt && !matchesZone(endsAt, timeZone))
      ) {
        setOutcome("invalidTime");
        return;
      }
      if (endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
        setOutcome("invalidRange");
        return;
      }
    }
    const requestKey = crypto.randomUUID();
    let submission: Submission;
    if (mode === "delete" && appointment) {
      submission = {
        action: "delete",
        targetId: appointment.id,
        path: `/api/v1/appointments/${appointment.id}/delete`,
        body: {
          requestKey,
          baseVersion: appointment.version,
          confirmed: true,
          impactToken: deletionPreview!.impactToken,
        },
      };
    } else if (mode === "complete" && appointment) {
      submission = {
        action: "complete",
        path: `/api/v1/appointments/${appointment.id}/complete`,
        body: { requestKey, baseVersion: appointment.version, confirmed: true },
      };
    } else if (mode === "cancel" && appointment) {
      submission = {
        action: "cancel",
        path: `/api/v1/appointments/${appointment.id}/cancel`,
        body: { requestKey, baseVersion: appointment.version, confirmed: true },
      };
    } else if (mode === "edit" && appointment) {
      submission = {
        action: "edit",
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
    } else if (mode === "create") {
      submission = {
        action: "create",
        path: draft.startsAt
          ? "/api/v1/appointments/"
          : "/api/v1/appointments/civil",
        body: {
          requestKey,
          calendarId,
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
          ...(draft.startsAt
            ? {
                timeZone: draft.timeZone,
                startsAt: draft.startsAt,
                ...(draft.endsAt ? { endsAt: draft.endsAt } : {}),
              }
            : { type: "DATE_ONLY", startDate: schedule.day }),
        },
      };
    } else return;
    setPending(submission);
    void transmit(submission);
  }
  return (
    <section className="editor appointment-form" aria-labelledby="editor-title">
      <header className="appointment-form__header">
        {onBack && !civil && (
          <button
            type="button"
            className="appointment-form__back"
            disabled={busy || Boolean(pending && outcome !== "overlap")}
            onClick={onBack}
          >
            ‹ {locale === "es-MX" ? "Agenda" : "Calendar"}
          </button>
        )}
        <h2 id="editor-title" ref={heading} tabIndex={-1}>
          {mode === "create"
            ? t.newAppointment
            : mode === "edit"
              ? t.edit
              : mode === "complete"
                ? t.complete
                : mode === "delete"
                  ? t.delete
                  : t.cancel}
        </h2>
        <p>{es ? "Mi agenda" : "My agenda"}</p>
      </header>
      {busy && !pending && <LoadingSkeleton shape="detail" locale={locale} />}
      {civil && (
        <div className="av-tools av-civil av-civil-editor">
          <CivilAppointments
            preset={civil}
            locale={locale}
            calendarId={calendarId}
            onReturn={resumeTimed}
            onUnauthorized={onUnauthorized}
          />
        </div>
      )}
      <div hidden={!!civil} className="appointment-form__layout">
        <div className="appointment-form__main">
          {appointment && (
            <>
              <p>
                {appointment.title} · {t.current} {appointment.version}
              </p>
              <p>
                {t.existingStart}: {appointment.startsAt}
                {appointment.endsAt && (
                  <>
                    {" "}
                    · {t.existingEnd}: {appointment.endsAt}
                  </>
                )}
              </p>
            </>
          )}
          {mode === "cancel" && <p>{t.cancelWarning}</p>}
          {mode === "complete" && <p>{t.completeWarning}</p>}
          {mode === "delete" && <p>{t.deleteWarning}</p>}
          {mode === "delete" && (
            <div>
              <button
                type="button"
                disabled={busy || !!pending}
                onClick={() => void loadDeletionPreview()}
              >
                {locale === "es-MX"
                  ? "Consultar responsables afectados"
                  : "Review affected assignees"}
              </button>
              {previewError && (
                <p role="alert">
                  {locale === "es-MX"
                    ? "No se pudo consultar el impacto o la cita cambió. Vuelve a abrirla."
                    : "Could not review the impact or the appointment changed. Reopen it."}
                </p>
              )}
              {deletionPreview && (
                <>
                  <p>
                    {locale === "es-MX"
                      ? "Al eliminar se retirarán estos responsables; restaurar no los devuelve."
                      : "Deletion removes these assignees; restoring does not restore them."}
                  </p>
                  {deletionPreview.assignments.length === 0 ? (
                    <p>
                      {locale === "es-MX"
                        ? "Sin responsables activos."
                        : "No active assignees."}
                    </p>
                  ) : (
                    <ul>
                      {deletionPreview.assignments.map((a) => (
                        <li key={a.id}>
                          {a.assigneeId}
                          {a.completed
                            ? locale === "es-MX"
                              ? " · Realizada"
                              : " · Completed"
                            : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
          {outcome && (
            <p
              ref={feedback}
              className="notice"
              role={outcome === "success" ? "status" : "alert"}
            >
              {t[outcome]}
            </p>
          )}
          {pending && <p className="muted">{t.inputLocked}</p>}
          {createdId && (
            <p>
              {t.id}: <code>{createdId}</code>
            </p>
          )}
          {outcome !== "success" && (
            <form onSubmit={submit}>
              {(mode === "create" || mode === "edit") && (
                <fieldset
                  className="appointment-form__fields"
                  disabled={Boolean(pending) || busy}
                >
                  <div className="appointment-form__section av-essentials">
                    {mode === "create" && (
                      <small>
                        {locale === "es-MX"
                          ? "Solo necesitas título, motivo y fecha. Deja la hora de inicio vacía para guardar sin hora. El lugar y la dirección son opcionales."
                          : "Only title, reason and date are required. Leave the start time blank for a date-only appointment. Location and address are optional."}
                      </small>
                    )}
                    <label>
                      {t.title}
                      <input
                        required
                        value={draft.title}
                        onChange={(e) => update("title", e.target.value)}
                      />
                    </label>{" "}
                    <label>
                      {t.visibility}
                      <select
                        disabled={mode === "edit"}
                        value={draft.visibility}
                        onChange={(e) => update("visibility", e.target.value)}
                      >
                        <option value="PRIVATE">{t.private}</option>
                        <option value="SHARED">{t.shared}</option>
                      </select>
                    </label>
                    <AppointmentSchedule
                      locale={locale}
                      value={schedule}
                      change={applySchedule}
                      removeEnd={removeEnd}
                      chooseCivil={
                        mode === "create" && onCivilCreated
                          ? chooseCivil
                          : undefined
                      }
                    />
                    {mode === "edit" && appointment?.endsAt && (
                      <label>
                        <input
                          type="checkbox"
                          checked={removeEnd}
                          onChange={(e) => {
                            setRemoveEnd(e.target.checked);
                            if (e.target.checked) manualTime("endsAt", "");
                          }}
                        />{" "}
                        {t.removeEnd}
                      </label>
                    )}
                    <details className="av-exact">
                      <summary>
                        {es ? "Zona horaria" : "Time zone"} ·{" "}
                        {draft.timeZone.replaceAll("_", " ")}
                      </summary>
                      <div className="appointment-form__section">
                        {" "}
                        <label>
                          {t.zone}
                          <input
                            list={timeZoneListId}
                            value={draft.timeZone}
                            onChange={(e) =>
                              applySchedule(schedule, e.target.value)
                            }
                          />
                        </label>
                        <datalist id={timeZoneListId}>
                          {timeZones.map((timeZone) => (
                            <option key={timeZone} value={timeZone} />
                          ))}
                        </datalist>
                        <p className="muted">{t.timeHint}</p>
                        <label>
                          {t.start}
                          <input
                            value={draft.startsAt}
                            onChange={(e) =>
                              manualTime("startsAt", e.target.value)
                            }
                          />
                        </label>
                        <label>
                          {t.end}
                          <input
                            disabled={removeEnd}
                            value={draft.endsAt}
                            onChange={(e) =>
                              manualTime("endsAt", e.target.value)
                            }
                          />
                        </label>
                      </div>
                    </details>
                    <label>
                      {t.reason}
                      <input
                        required
                        value={draft.reason}
                        onChange={(e) => update("reason", e.target.value)}
                      />
                    </label>{" "}
                    <label>
                      {t.place}
                      <input
                        value={draft.place}
                        onChange={(e) => update("place", e.target.value)}
                      />
                    </label>
                    <label>
                      {t.modality}
                      <select
                        value={draft.modality}
                        onChange={(e) => update("modality", e.target.value)}
                      >
                        <option value="IN_PERSON">{t.inPerson}</option>
                        <option value="VIRTUAL">{t.virtual}</option>
                        <option value="PHONE">{t.phone}</option>
                        <option value="CUSTOM">
                          {locale === "es-MX" ? "Personalizada" : "Custom"}
                        </option>
                      </select>
                    </label>
                    {draft.modality === "CUSTOM" && (
                      <CustomModalitySelector
                        locale={locale}
                        selected={customModalityId}
                        onChange={setCustomModalityId}
                        disabled={Boolean(pending) || busy}
                        onUnauthorized={onUnauthorized}
                      />
                    )}
                    {draft.modality === "VIRTUAL" && (
                      <label>
                        {locale === "es-MX"
                          ? "Enlace de reunión (opcional)"
                          : "Meeting link (optional)"}
                        <input
                          maxLength={4096}
                          value={draft.meetingLink}
                          onChange={(e) =>
                            update("meetingLink", e.target.value)
                          }
                        />
                      </label>
                    )}
                    {draft.modality === "PHONE" && (
                      <label>
                        {locale === "es-MX"
                          ? "Teléfono (opcional)"
                          : "Phone number (optional)"}
                        <input
                          maxLength={4096}
                          value={draft.phoneNumber}
                          onChange={(e) =>
                            update("phoneNumber", e.target.value)
                          }
                        />
                      </label>
                    )}
                    <p>
                      {mode === "edit" &&
                        (appointment?.meetingLink ||
                          appointment?.phoneNumber) &&
                        (locale === "es-MX"
                          ? "Al cambiar de modalidad se eliminará el contacto incompatible al guardar."
                          : "Changing modality removes the incompatible contact when saved.")}
                    </p>
                    <label>
                      {t.address}
                      <input
                        value={draft.address}
                        onChange={(e) => update("address", e.target.value)}
                      />
                    </label>
                  </div>
                  <details className="av-extra">
                    <summary>
                      {es ? "Más opciones" : "More options"}
                      <small>
                        {es
                          ? "Prioridad, categorías y personas"
                          : "Priority, categories and people"}
                      </small>
                    </summary>
                    <div className="appointment-form__section">
                      <label>
                        {t.priority}
                        <select
                          value={draft.priority}
                          onChange={(e) => update("priority", e.target.value)}
                        >
                          <option value="LOW">{t.low}</option>
                          <option value="NORMAL">{t.normal}</option>
                          <option value="HIGH">{t.high}</option>
                          <option value="URGENT">{t.urgent}</option>
                        </select>
                      </label>{" "}
                      {mode === "create" && (
                        <CreateCategorySelector
                          compact
                          locale={locale}
                          selected={categoryIds}
                          onChange={setCategoryIds}
                          disabled={Boolean(pending) || busy}
                          onUnauthorized={onUnauthorized}
                        />
                      )}
                      {onPeople && (
                        <button type="button" onClick={onPeople}>
                          {locale === "es-MX"
                            ? "Gestionar colaboración"
                            : "Manage collaboration"}
                        </button>
                      )}
                      {mode === "create" && onCivilCreated && (
                        <button
                          type="button"
                          onClick={() => chooseCivil("DATE_ONLY", true)}
                        >
                          {es
                            ? "Repetir cita sin hora"
                            : "Repeat an untimed appointment"}
                        </button>
                      )}
                    </div>
                  </details>
                  {mode === "edit" && (
                    <label>
                      <input
                        type="checkbox"
                        checked={editImpact}
                        onChange={(e) => setEditImpact(e.target.checked)}
                      />
                      {locale === "es-MX"
                        ? "Acepto que se cancelen los avisos pendientes y que los responsables deban dar un nuevo acuse. Podré configurar nuevos avisos."
                        : "I understand pending reminders will be cancelled and assignees must acknowledge the new revision. I can configure new reminders."}
                    </label>
                  )}
                </fieldset>
              )}
              {!pending && (
                <button
                  className="primary"
                  disabled={
                    busy ||
                    (mode === "create" && !calendarId.trim()) ||
                    (mode === "delete" && !deletionPreview)
                  }
                >
                  {busy
                    ? t.sent
                    : mode === "cancel"
                      ? t.confirmCancel
                      : mode === "complete"
                        ? t.confirmComplete
                        : mode === "delete"
                          ? t.confirmDelete
                          : t.save}
                </button>
              )}
            </form>
          )}
          {pending && outcome === "overlap" && overlapToken && (
            <button
              className="primary"
              type="button"
              disabled={busy}
              onClick={() => void transmit(pending, overlapToken)}
            >
              {t.confirmOverlap}
            </button>
          )}
          {pending &&
            (outcome === "uncertain" ||
              outcome === "unavailable" ||
              outcome === "completeUnavailable" ||
              outcome === "transitionUnavailable") && (
              <button
                className="primary"
                type="button"
                disabled={busy}
                onClick={() =>
                  void transmit(pending, overlapToken ?? undefined)
                }
              >
                {t.retry}
              </button>
            )}
          {restoreTarget && outcome === "success" && !confirmingRestore && (
            <button type="button" onClick={() => setConfirmingRestore(true)}>
              {t.restore}
            </button>
          )}
          {restoreTarget && outcome === "success" && confirmingRestore && (
            <div>
              <p>{t.restoreWarning}</p>
              <button
                className="primary"
                type="button"
                disabled={busy}
                onClick={() => {
                  if (inFlight.current) return;
                  const submission: Submission = {
                    action: "restore",
                    targetId: restoreTarget.id,
                    path: `/api/v1/appointments/${restoreTarget.id}/restore`,
                    body: {
                      requestKey: crypto.randomUUID(),
                      baseVersion: restoreTarget.version,
                      confirmed: true,
                    },
                  };
                  setPending(submission);
                  void transmit(submission);
                }}
              >
                {t.confirmRestore}
              </button>
              <button type="button" onClick={() => setConfirmingRestore(false)}>
                {t.back}
              </button>
            </div>
          )}
          <button
            type="button"
            disabled={busy || Boolean(pending && outcome !== "overlap")}
            onClick={onClose}
          >
            {outcome === "success" ? t.close : t.back}
          </button>
        </div>
        {(mode === "edit" || mode === "create") && (
          <details className="av-summary">
            <summary>{es ? "Resumen" : "Summary"}</summary>
            <strong>{draft.title || (es ? "Sin título" : "Untitled")}</strong>
            <p>
              {matchesZone(draft.startsAt, draft.timeZone)
                ? new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: draft.timeZone,
                  }).format(new Date(draft.startsAt))
                : es
                  ? "Sin horario"
                  : "No time selected"}{" "}
              · {draft.timeZone}
            </p>
          </details>
        )}
      </div>
    </section>
  );
}
