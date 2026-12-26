import { SelectAssignedForRequest } from "./SelectAssignedForRequest";
import { ReassignmentProposal } from "./ReassignmentProposal";
import { useState, type FormEvent, type ReactNode } from "react";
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

export function Collaboration({
  children,
  active = false,
  locale,
  onUnauthorized,
}: {
  children?: ReactNode;
  active?: boolean;
  locale: Locale;
  onUnauthorized(): void;
}) {
  const t = collaborationMessages[locale];
  const es = locale === "es-MX";
  const [section, setSection] = useState<
    "requests" | "links" | "invitations" | "assigned"
  >("requests");
  const [approvalLocked, setApprovalLocked] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(!active);
  const actions: Action[] =
    section === "requests"
      ? ["create", "reject", "withdraw"]
      : section === "links"
        ? ["revoke"]
        : ["invite", "accept"];
  const [action, setAction] = useState<Action>(active ? "create" : "invite");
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
  function prepare(event: FormEvent) {
    event.preventDefault();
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
        (uuid.test(assignmentId) && uuid.test(targetAssigneeId))) &&
      typeof globalThis.crypto?.randomUUID === "function"
    ) {
      value = {
        action,
        path: "/api/v1/change-requests/",
        body: {
          appointmentId,
          requestKey: crypto.randomUUID(),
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
      const response = await post(prepared.path, prepared.body);
      if (response.status === 401) {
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
  function sectionButton(
    key: typeof section,
    label: string,
    selected: boolean,
  ) {
    return (
      <button
        type="button"
        aria-pressed={selected}
        disabled={!!prepared || busy || approvalLocked}
        onClick={() => {
          if (key === section || (key === "links" && selected)) return;
          clear();
          setSection(key);
          setActionsOpen(key === "invitations");
          setAction(
            key === "requests"
              ? "create"
              : key === "links"
                ? "revoke"
                : "invite",
          );
        }}
      >
        {label}
      </button>
    );
  }

  return (
    <>
      {active && (
        <>
          <nav className="av-subnav" aria-label={t.title}>
            {sectionButton(
              "requests",
              es ? "Solicitudes" : "Requests",
              section === "requests",
            )}
            {sectionButton(
              "links",
              es ? "Colaboración" : "Collaboration",
              section === "links" || section === "invitations",
            )}
            {children &&
              sectionButton(
                "assigned",
                es ? "Citas de equipo" : "Team appointments",
                section === "assigned",
              )}
          </nav>
          {(section === "links" || section === "invitations") && (
            <div
              className="av-filters"
              role="group"
              aria-label={es ? "Colaboración" : "Collaboration"}
            >
              {sectionButton(
                "links",
                es ? "Vínculos" : "Links",
                section === "links",
              )}
              {sectionButton(
                "invitations",
                es ? "Invitaciones" : "Invitations",
                section === "invitations",
              )}
            </div>
          )}
        </>
      )}
      {section === "assigned" ? (
        children
      ) : (
        <section
          className="collaboration"
          aria-labelledby="collaboration-title"
        >
          <h2 id="collaboration-title">
            {!active
              ? t.title
              : section === "requests"
                ? es
                  ? "Solicitudes de cambio"
                  : "Change requests"
                : section === "links"
                  ? es
                    ? "Vínculos activos"
                    : "Active links"
                  : es
                    ? "Invitaciones"
                    : "Invitations"}
          </h2>
          {status && (
            <p role={finalized ? "status" : "alert"} className="notice">
              {t[status]}
            </p>
          )}
          {result && (
            <p>
              {t.resultId}: <code>{result.id}</code>
              <br />
              {t.expires}:{" "}
              {new Intl.DateTimeFormat(locale, {
                dateStyle: "medium",
                timeStyle: "short",
                hour12: true,
              }).format(new Date(result.expiresAt))}
            </p>
          )}
          {!prepared && section !== "invitations" && (
            <CollaborationLists
              key={section}
              view={active ? section : undefined}
              onLocked={setApprovalLocked}
              active={active}
              locale={locale}
              onUnauthorized={onUnauthorized}
              onUseLink={(id) => {
                setActionsOpen(true);
                setAssistantId(id);
                setAction("revoke");
                setStatus(null);
              }}
              onUseRequest={(id, nextAction) => {
                setActionsOpen(true);
                setRequestId(id);
                setReason("");
                setAction(nextAction);
                setStatus(null);
              }}
            />
          )}
          {!prepared && (
            <div className="av-team-actions">
              {active && (
                <div
                  role="group"
                  aria-label={t.choose}
                  className="av-action-choices"
                >
                  {actions.map((key) => (
                    <button
                      key={key}
                      type="button"
                      disabled={approvalLocked}
                      aria-pressed={actionsOpen && key === action}
                      onClick={() => {
                        if (key !== action) clear();
                        setAction(key);
                        setActionsOpen(key !== action || !actionsOpen);
                      }}
                    >
                      {t[key]}
                    </button>
                  ))}
                </div>
              )}
              {actionsOpen && !approvalLocked && (
                <form onSubmit={prepare}>
                  {active ? (
                    <h3>{t[action]}</h3>
                  ) : (
                    <label>
                      {t.choose}
                      <select
                        value={action}
                        onChange={(e) => {
                          setAction(e.target.value as Action);
                          setStatus(null);
                        }}
                      >
                        <option value="invite">{t.invite}</option>
                        <option value="accept">{t.accept}</option>
                        <option value="revoke">{t.revoke}</option>
                        <option value="create">{t.create}</option>
                        <option value="reject">{t.reject}</option>
                        <option value="withdraw">{t.withdraw}</option>
                      </select>
                    </label>
                  )}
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
                      <input
                        required
                        type="password"
                        autoComplete="off"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                      />
                    </label>
                  )}
                  {action === "revoke" && (
                    <label>
                      {t.assistantId}
                      <input
                        required
                        value={assistantId}
                        onChange={(e) => setAssistantId(e.target.value)}
                      />
                    </label>
                  )}
                  {action === "create" && (
                    <>
                      <SelectAssignedForRequest
                        locale={locale}
                        onUnauthorized={onUnauthorized}
                        onSelect={(value) => {
                          setAppointmentId(value.appointmentId);
                          setAssignmentId(value.assignmentId);
                          setVersion(String(value.version));
                        }}
                      />
                      <label>
                        {t.appointmentId}
                        <input
                          required
                          value={appointmentId}
                          onChange={(e) => {
                            setAppointmentId(e.target.value);
                            setAssignmentId("");
                          }}
                        />
                      </label>
                      <label>
                        {t.baseVersion}
                        <input
                          required
                          inputMode="numeric"
                          value={version}
                          onChange={(e) => setVersion(e.target.value)}
                        />
                      </label>
                      <label>
                        {t.titleField}
                        <input
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                        />
                      </label>
                      <label>
                        {t.reasonField}
                        <input
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </label>
                      <label>
                        {t.placeField}
                        <input
                          value={place}
                          onChange={(e) => setPlace(e.target.value)}
                        />
                      </label>
                      <p>
                        {locale === "es-MX"
                          ? "Reasignación opcional: indica la asignación actual y el colaborador de destino. Requiere aprobación del propietario."
                          : "Optional reassignment: enter the current assignment and destination collaborator. Owner approval is required."}
                      </p>
                      <label>
                        {locale === "es-MX"
                          ? "ID de asignación"
                          : "Assignment ID"}
                        <input
                          value={assignmentId}
                          onChange={(e) => setAssignmentId(e.target.value)}
                        />
                      </label>
                      <label>
                        {locale === "es-MX"
                          ? "ID del colaborador de destino"
                          : "Destination collaborator ID"}
                        <input
                          value={targetAssigneeId}
                          onChange={(e) => setTargetAssigneeId(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  {(action === "reject" || action === "withdraw") && (
                    <>
                      <label>
                        {t.requestId}
                        <input
                          required
                          value={requestId}
                          onChange={(e) => setRequestId(e.target.value)}
                        />
                      </label>
                      <label>
                        {t.resolutionReason}
                        <input
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  <button className="primary">{t.review}</button>
                </form>
              )}
            </div>
          )}
          {prepared && !status && (
            <div className="confirmation">
              <p>{t.warning}</p>
              <p>
                <strong>{t[prepared.action]}</strong>{" "}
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
              </p>
              <ReassignmentProposal
                patch={prepared.body.patch}
                locale={locale}
              />
              <button
                className="primary"
                disabled={busy}
                type="button"
                onClick={() => void transmit()}
              >
                {busy ? t.sending : t.confirm}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPrepared(null)}
              >
                {t.back}
              </button>
            </div>
          )}
          {prepared &&
            (status === "uncertain" || status === "unavailable") &&
            prepared.replaySafe && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void transmit()}
              >
                {t.retry}
              </button>
            )}
          {prepared && status && (
            <button type="button" disabled={busy} onClick={clear}>
              {t.close}
            </button>
          )}
        </section>
      )}
    </>
  );
}
