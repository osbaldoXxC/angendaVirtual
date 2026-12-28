import { resolveTime } from "./AppointmentEditor";
import { ViewPositionContext } from "./view-position";
import { useContext } from "react";
import { AppointmentIcon } from "./AppointmentIcon";
import { ReassignmentProposal } from "./ReassignmentProposal";
import { useState, useRef, useEffect, type FormEvent } from "react";
import { post } from "./http";
import { collaborationMessages } from "./collaboration-messages";
import { CollaborationLists } from "./CollaborationLists";
import type { Locale } from "./messages";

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

type Props = { locale: Locale; onUnauthorized(): void };
export type TeamContext =
  | { action: "invite" | "accept" }
  | { action: "reject" | "withdraw" | "revoke"; id: string; label: string }
  | {
      action: "create";
      id: string;
      version: number;
      title: string;
      reason: string;
      place: string;
      assignmentId?: string;
      targets: { id: string; alias: string }[];
    };

export function Collaboration({
  locale,
  onUnauthorized,
  request,
  onApplied,
  visible = true,
}: Props & { request?: string; onApplied?(): void; visible?: boolean }) {
  const es = locale === "es-MX";
  const t = collaborationMessages[locale];
  const position = useContext(ViewPositionContext);
  const [section, setSection] = useState<"requests" | "links" | "invitations">(
    request ? "requests" : (position?.team ?? "requests"),
  );
  useEffect(() => {
    if (position) position.team = section;
  }, [position, section]);
  const [fromAlert, setFromAlert] = useState(request);
  const [context, setContext] = useState<TeamContext | null>(null);
  const [initialBucket, setInitialBucket] = useState<"received" | "sent">(
    "received",
  );
  const [locked, setLocked] = useState(false);
  // Never carry a directory entry or its revoke confirmation across visits.
  useEffect(() => {
    if (!visible && context?.action === "revoke") {
      setContext(null);
      setLocked(false);
    }
  }, [visible, context]);
  function tab(key: typeof section, label: string, selected = key === section) {
    return (
      <button
        type="button"
        aria-pressed={selected}
        disabled={locked}
        onClick={() => {
          setFromAlert(undefined);
          setInitialBucket("received");
          setSection(key);
          setContext(key === "invitations" ? { action: "invite" } : null);
        }}
      >
        <AppointmentIcon
          name={
            key === "requests"
              ? "comments"
              : key === "links"
                ? "assign"
                : "send"
          }
        />
        {label}
      </button>
    );
  }
  return (
    <>
      <nav className="av-subnav team-tabs" aria-label={t.title}>
        {tab("requests", es ? "Solicitudes" : "Requests")}
        {tab(
          "links",
          es ? "Colaboradores" : "Collaborators",
          section !== "requests",
        )}
      </nav>
      <section className="collaboration team-card">
        {section !== "requests" && (
          <div className="av-filters">
            {tab("links", es ? "Personas" : "People")}
            {tab("invitations", es ? "Invitaciones" : "Invitations")}
          </div>
        )}
        {section === "invitations" && (
          <div className="av-action-choices">
            {(["invite", "accept"] as const).map((action) => (
              <button
                key={action}
                disabled={locked}
                type="button"
                aria-pressed={context?.action === action}
                onClick={() => setContext({ action })}
              >
                {t[action]}
              </button>
            ))}
          </div>
        )}
        {context ? (
          <TeamAction
            key={context.action}
            context={context}
            locale={locale}
            onUnauthorized={onUnauthorized}
            onLocked={setLocked}
            onClose={() => {
              setFromAlert(undefined);
              setInitialBucket(
                context.action === "withdraw" ? "sent" : "received",
              );
              setContext(null);
              if (section === "invitations") setSection("links");
            }}
          />
        ) : (
          section !== "invitations" &&
          (section !== "links" || visible) && (
            <CollaborationLists
              key={section}
              initialRequest={fromAlert}
              onApplied={onApplied}
              initialBucket={initialBucket}
              view={section}
              active
              onLocked={setLocked}
              locale={locale}
              onUnauthorized={onUnauthorized}
              onUseLink={(id, label) =>
                setContext({ action: "revoke", id, label: label || t.revoke })
              }
              onUseRequest={(id, action, label) =>
                setContext({ action, id, label: label || t.title })
              }
            />
          )
        )}
      </section>
    </>
  );
}

export function TeamAction({
  context,
  locale,
  onUnauthorized,
  onClose,
  onLocked,
  onScopeLost,
}: Props & {
  context: TeamContext;
  onClose(): void;
  onLocked?(locked: boolean): void;
  onScopeLost?(): void;
}) {
  const t = collaborationMessages[locale],
    es = locale === "es-MX";
  const { action } = context;
  const appointment = context.action === "create" ? context : null;
  const id = "id" in context ? context.id : "";
  const version = String(appointment?.version);
  const [email, setEmail] = useState(""),
    [token, setToken] = useState("");
  const [title, setTitle] = useState(""),
    [reason, setReason] = useState(""),
    [place, setPlace] = useState("");
  const [targetAssigneeId, setTargetAssigneeId] = useState("");
  const [scheduleStart, setScheduleStart] = useState("");
  const [scheduleEnd, setScheduleEnd] = useState("");
  const [scheduleZone, setScheduleZone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const target = appointment?.targets.find(
    (item) => item.id === targetAssigneeId,
  );
  const assignmentId = targetAssigneeId
    ? (appointment?.assignmentId ?? "")
    : "";
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const [expires, setExpires] = useState("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const changes = [
    [t.titleField, appointment?.title, title, setTitle],
    [t.reasonField, appointment?.reason, reason, setReason],
    [t.placeField, appointment?.place, place, setPlace],
  ] as const;
  function prepare(event: FormEvent) {
    event.preventDefault();
    if (
      appointment &&
      !targetAssigneeId &&
      !scheduleStart &&
      !changes.some(
        ([, current, value]) => value.trim() && value.trim() !== current,
      )
    ) {
      setStatus("invalid");
      return;
    }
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
    else if (action === "revoke" && uuid.test(id))
      value = {
        action,
        path: `/api/v1/assistant-links/${id}/revoke`,
        body: {},
        replaySafe: true,
      };
    else if (
      action === "create" &&
      uuid.test(id) &&
      /^[1-9]\d*$/.test(version) &&
      Number.isSafeInteger(Number(version)) &&
      (title.trim() ||
        reason.trim() ||
        place.trim() ||
        scheduleStart ||
        (target && uuid.test(assignmentId) && uuid.test(targetAssigneeId))) &&
      ((!scheduleStart && !scheduleEnd) ||
        (scheduleStart &&
          resolveTime(scheduleStart + ":00", scheduleZone) &&
          (!scheduleEnd ||
            (resolveTime(scheduleEnd + ":00", scheduleZone) &&
              Date.parse(resolveTime(scheduleEnd + ":00", scheduleZone)) >
                Date.parse(
                  resolveTime(scheduleStart + ":00", scheduleZone),
                ))))) &&
      ((!assignmentId && !targetAssigneeId) ||
        (target && uuid.test(assignmentId) && uuid.test(targetAssigneeId))) &&
      typeof globalThis.crypto?.randomUUID === "function"
    ) {
      value = {
        action,
        path: "/api/v1/change-requests/",
        body: {
          appointmentId: id,
          requestKey: crypto.randomUUID(),
          baseVersion: Number(version),
          patch: {
            ...(title.trim() && title.trim() !== appointment?.title
              ? { title: title.trim() }
              : {}),
            ...(reason.trim() && reason.trim() !== appointment?.reason
              ? { reason: reason.trim() }
              : {}),
            ...(place.trim() && place.trim() !== appointment?.place
              ? { place: place.trim() }
              : {}),
            ...(scheduleStart
              ? {
                  schedule: {
                    startsAt: resolveTime(scheduleStart + ":00", scheduleZone),
                    endsAt: scheduleEnd
                      ? resolveTime(scheduleEnd + ":00", scheduleZone)
                      : null,
                    timeZone: scheduleZone,
                  },
                }
              : {}),
            ...(assignmentId && targetAssigneeId
              ? { reassignment: { assignmentId, targetAssigneeId } }
              : {}),
          },
        },
        replaySafe: true,
      };
    } else if ((action === "reject" || action === "withdraw") && uuid.test(id))
      value = {
        action,
        path: `/api/v1/change-requests/${id}/${action}`,
        body: reason.trim() ? { reason: reason.trim() } : {},
        replaySafe: true,
      };
    else {
      setStatus("invalid");
      return;
    }
    setPrepared(value);
    onLocked?.(true);
  }
  async function transmit() {
    if (!prepared || busy || flight.current) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    try {
      const response = await post(prepared.path, prepared.body);
      if (!alive.current) return;
      if (response.status === 401) {
        setPrepared(null);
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
        if (!alive.current) return;
        if (
          typeof data.id !== "string" ||
          !uuid.test(data.id) ||
          typeof data.expiresAt !== "string" ||
          !Number.isFinite(Date.parse(data.expiresAt))
        ) {
          setStatus("uncertain");
          return;
        }
        setExpires(data.expiresAt);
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
      if ([400, 403, 404, 409, 412].includes(response.status))
        onLocked?.(false);
      if (response.status === 400) {
        setPrepared(null);
        setStatus("invalid");
        return;
      }
      if (response.status === 403 || response.status === 404) {
        setPrepared(null);
        setStatus("denied");
        onScopeLost?.();
        return;
      }
      if (response.status === 409 || response.status === 412) {
        setPrepared(null);
        setStatus("conflict");
        onScopeLost?.();
        return;
      }
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      setStatus("uncertain");
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  const finalized =
    status === "success" || status === "genericInvite" || status === "created";
  function close() {
    onLocked?.(false);
    onClose();
  }
  return (
    <div className="team-action">
      <h3>
        <AppointmentIcon
          name={
            action === "create"
              ? "edit"
              : action === "invite"
                ? "send"
                : action === "reject" || action === "revoke"
                  ? "cancel"
                  : action === "withdraw"
                    ? "history"
                    : "assign"
          }
        />
        {t[action]}
      </h3>
      {"label" in context && <strong>{context.label}</strong>}
      {status && (
        <p role={finalized ? "status" : "alert"} className="notice">
          {t[status]}
        </p>
      )}
      {expires && (
        <p>
          {t.expires} {new Date(expires).toLocaleString(locale)}
        </p>
      )}
      {!prepared && (
        <form onSubmit={prepare}>
          {action === "invite" && (
            <label>
              {t.email}
              <input
                type="email"
                required
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          {action === "accept" && (
            <label>
              {t.token}
              <small>
                {es
                  ? "Usa el código recibido en el correo de esta cuenta. Vence a las 48 horas y solo sirve una vez."
                  : "Use the code sent to this account’s email. It expires in 48 hours and works once."}
              </small>
              <input
                type="password"
                required
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value.trim())}
              />
            </label>
          )}
          {appointment && (
            <>
              <p>
                {es
                  ? "Cambia solo lo necesario. El propietario revisará tu propuesta."
                  : "Change only what you need. The owner will review your proposal."}
              </p>
              {changes.map(([label, current, value, set]) => (
                <label key={label}>
                  {label}
                  <input
                    placeholder={current}
                    value={value}
                    onChange={(e) => set(e.target.value)}
                  />
                </label>
              ))}
              <fieldset>
                <legend>
                  {es ? "Proponer horario" : "Suggest a schedule"}
                </legend>
                <label>
                  {es ? "Zona horaria IANA" : "IANA time zone"}
                  <input
                    value={scheduleZone}
                    onChange={(e) => setScheduleZone(e.target.value)}
                  />
                </label>
                <label>
                  {es ? "Nuevo inicio" : "New start"}
                  <input
                    type="datetime-local"
                    value={scheduleStart}
                    onChange={(e) => setScheduleStart(e.target.value)}
                  />
                </label>
                <label>
                  {es ? "Nuevo fin (opcional)" : "New end (optional)"}
                  <input
                    type="datetime-local"
                    value={scheduleEnd}
                    onChange={(e) => setScheduleEnd(e.target.value)}
                  />
                </label>
                <small>
                  {es
                    ? "Las horas inexistentes o ambiguas no se aceptan."
                    : "Missing or ambiguous local times are not accepted."}
                </small>
              </fieldset>
              {appointment.assignmentId && appointment.targets.length > 0 && (
                <label>
                  {es
                    ? "Proponer otro responsable"
                    : "Suggest another assignee"}
                  <select
                    value={targetAssigneeId}
                    onChange={(e) => setTargetAssigneeId(e.target.value)}
                  >
                    <option value="">
                      {es ? "Mantener mi asignación" : "Keep my assignment"}
                    </option>
                    {appointment.targets.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.alias}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          {(action === "reject" || action === "withdraw") && (
            <label>
              {t.resolutionReason}
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
          <div className="team-controls">
            <button className="primary">{t.review}</button>
            <button type="button" onClick={close}>
              {t.close}
            </button>
          </div>
        </form>
      )}
      {prepared && !status && (
        <div className="confirmation">
          <p>{t.warning}</p>
          {action === "invite" && <p>{email}</p>}
          {appointment ? (
            <>
              <strong>{appointment.title}</strong>
              {changes.map(
                ([label, current, value]) =>
                  value.trim() &&
                  value.trim() !== current && (
                    <p key={label}>
                      {label} · {current} → <strong>{value.trim()}</strong>
                    </p>
                  ),
              )}
              {scheduleStart && (
                <p>
                  {es ? "Horario propuesto" : "Proposed schedule"}:{" "}
                  {scheduleStart} – {scheduleEnd || "—"} ({scheduleZone})
                </p>
              )}
              <ReassignmentProposal
                patch={prepared.body.patch}
                targetAlias={target?.alias}
                locale={locale}
              />
            </>
          ) : (
            reason && <p>{reason}</p>
          )}
          <div className="team-controls">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void transmit()}
            >
              {busy ? t.sending : t.confirm}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPrepared(null);
                onLocked?.(false);
              }}
            >
              {t.back}
            </button>
          </div>
        </div>
      )}
      {prepared &&
        (status === "uncertain" || status === "unavailable") &&
        prepared.replaySafe && (
          <button type="button" disabled={busy} onClick={() => void transmit()}>
            {t.retry}
          </button>
        )}
      {prepared && status && (
        <button type="button" disabled={busy} onClick={close}>
          {t.close}
        </button>
      )}
    </div>
  );
}
