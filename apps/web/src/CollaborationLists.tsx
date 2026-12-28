import { LoadingSkeleton } from "./LoadingSkeleton";
import { AppointmentIcon } from "./AppointmentIcon";
import { ReassignmentProposal } from "./ReassignmentProposal";
import { ApproveChangeRequest } from "./ApproveChangeRequest";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import { collaborationListMessages } from "./collaboration-list-messages";
import type { Locale } from "./messages";

type Link = {
  thumbnail?: string;
  id: string;
  alias?: string;
  ownerId: string;
  assistantId: string;
  role: "OWNER" | "ASSISTANT";
};
type Change = {
  id: string;
  alias?: string;
  appointmentId: string;
  appointmentTitle?: string;
  targetAlias?: string;
  reason?: string;
  role: "OWNER" | "REQUESTER";
  status: string;
  expiresAt: string;
  current?: {
    title: string;
    reason: string;
    place: string;
    version: number;
    startsAt?: string;
    endsAt?: string | null;
    timeZone?: string;
  };
  versionMatches?: boolean;
  patch?: {
    title?: unknown;
    reason?: unknown;
    place?: unknown;
    schedule?: unknown;
  };
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function approvable(patch: unknown): boolean {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return false;
  const entries = Object.entries(patch);
  return (
    entries.length > 0 &&
    entries.every(([key, value]) => {
      if (["title", "reason", "place"].includes(key))
        return typeof value === "string" && value.trim().length > 0;
      if (key === "schedule") {
        if (!value || typeof value !== "object" || Array.isArray(value))
          return false;
        const schedule = value as Record<string, unknown>;
        return (
          Object.keys(schedule).length === 3 &&
          typeof schedule.startsAt === "string" &&
          (schedule.endsAt === null || typeof schedule.endsAt === "string") &&
          typeof schedule.timeZone === "string"
        );
      }
      if (
        key !== "reassignment" ||
        !value ||
        typeof value !== "object" ||
        Array.isArray(value)
      )
        return false;
      const item = value as Record<string, unknown>;
      return (
        Object.keys(item).every((name) =>
          ["assignmentId", "targetAssigneeId", "targetLinkRevision"].includes(
            name,
          ),
        ) &&
        typeof item.assignmentId === "string" &&
        uuid.test(item.assignmentId) &&
        typeof item.targetAssigneeId === "string" &&
        uuid.test(item.targetAssigneeId) &&
        Number.isInteger(item.targetLinkRevision) &&
        (item.targetLinkRevision as number) > 0
      );
    })
  );
}

export function CollaborationLists({
  view,
  onLocked,
  initialRequest,
  initialBucket = "received",
  active = false,
  locale,
  onUnauthorized,
  onUseLink,
  onUseRequest,
}: {
  view?: "links" | "requests";
  onLocked?(locked: boolean): void;
  initialRequest?: string;
  initialBucket?: "received" | "sent";
  active?: boolean;
  locale: Locale;
  onUnauthorized(): void;
  onUseLink(id: string, label?: string): void;
  onUseRequest(id: string, action: "reject" | "withdraw", label?: string): void;
}) {
  const t = collaborationListMessages[locale];
  const [bucket, setBucket] = useState<"received" | "sent" | "history" | "all">(
    active ? initialBucket : "all",
  );
  const [kind, setKind] = useState<"links" | "requests" | null>(null);
  const [items, setItems] = useState<Array<Link | Change>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [detail, setDetail] = useState<Change | null>(null);
  const [approvalLocked, setApprovalLocked] = useState(false);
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
  useEffect(() => {
    if (
      active &&
      initialRequest &&
      uuid.test(initialRequest) &&
      view === "requests"
    ) {
      setKind("requests");
      void showDetail(initialRequest);
    } else if (active) void load(view ?? "requests");
  }, [active, view]);
  async function load(target: "links" | "requests", next?: string) {
    if (approvalLocked) return;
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
      const response = await getWithSession(
        next ? `${base}/page/${next}` : `${base}/`,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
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
    if (approvalLocked) return;
    const turn = ++generation.current;
    setDetail(null);
    setItems([]);
    setCursor(null);
    setState("loading");
    try {
      const response = await getWithSession(`/api/v1/change-requests/${id}`);
      if (turn !== generation.current) return;
      if (response.status === 401) {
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
      if (active)
        setBucket(
          data.status !== "PENDING"
            ? "history"
            : data.role === "OWNER"
              ? "received"
              : "sent",
        );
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
  const visible = items.filter(
    (item) =>
      !("status" in item) ||
      bucket === "all" ||
      (bucket === "history"
        ? item.status !== "PENDING"
        : item.status === "PENDING" &&
          item.role === (bucket === "received" ? "OWNER" : "REQUESTER")),
  );
  const es = locale === "es-MX";
  const date = (value: string) =>
    Number.isFinite(Date.parse(value))
      ? new Date(value).toLocaleString(locale, {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "—";
  const tabs = [
    ["received", es ? "Recibidas" : "Received", "comments"],
    ["sent", es ? "Enviadas" : "Sent", "send"],
    ["history", es ? "Historial" : "History", "history"],
  ] as const;
  return (
    <div className="collaboration-list">
      {!view && (
        <>
          <h3>{t.title}</h3>
          <button disabled={approvalLocked} onClick={() => void load("links")}>
            {t.links}
          </button>
          <button
            disabled={approvalLocked}
            onClick={() => void load("requests")}
          >
            {t.requests}
          </button>
        </>
      )}
      {view === "requests" && (
        <div className="av-filters team-tabs">
          {tabs.map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              aria-pressed={bucket === key}
              disabled={approvalLocked}
              onClick={() => {
                setBucket(key);
                void load("requests");
              }}
            >
              <AppointmentIcon name={icon} />
              {label}
            </button>
          ))}
        </div>
      )}
      {state === "loading" && (
        <p role="status">
          <LoadingSkeleton shape="list" />
          {t.loading}
        </p>
      )}
      {state === "error" && (
        <>
          <p role="alert">{t.error}</p>
          <button
            type="button"
            onClick={() => void load(view ?? kind ?? "requests")}
          >
            {es ? "Reintentar" : "Retry"}
          </button>
        </>
      )}
      {state === "ready" && !visible.length && !detail && (
        <section className="team-empty" role="status">
          <AppointmentIcon
            name={
              view === "links"
                ? "assign"
                : bucket === "history"
                  ? "history"
                  : bucket === "sent"
                    ? "send"
                    : "comments"
            }
          />
          <strong>
            {!view || cursor
              ? t.empty
              : view === "links"
                ? es
                  ? "Aún no tienes colaboradores"
                  : "No collaborators yet"
                : bucket === "received"
                  ? es
                    ? "No tienes solicitudes por revisar"
                    : "No requests to review"
                  : bucket === "sent"
                    ? es
                      ? "No tienes solicitudes enviadas pendientes"
                      : "No pending sent requests"
                    : es
                      ? "El historial está vacío"
                      : "History is empty"}
          </strong>
          {view && !cursor && (
            <span>
              {view === "links"
                ? es
                  ? "En Invitaciones puedes agregar a un asistente o aceptar una invitación."
                  : "Go to Invitations to invite an assistant or accept an invitation."
                : bucket === "sent"
                  ? es
                    ? "Abre una cita compartida en Agenda para proponer un cambio."
                    : "Open a shared appointment in Agenda to suggest a change."
                  : bucket === "received"
                    ? es
                      ? "Aquí podrás comparar y responder las propuestas de tus asistentes."
                      : "Compare and respond to suggestions from your assistants here."
                    : es
                      ? "Aquí verás cómo se resolvieron las solicitudes."
                      : "Resolved requests will appear here."}
            </span>
          )}
        </section>
      )}
      {state === "ready" &&
        kind === "links" &&
        (["OWNER", "ASSISTANT"] as const).map((role) => {
          const people = visible.filter(
            (item): item is Link => !("status" in item) && item.role === role,
          );
          return people.length ? (
            <section key={role}>
              <h3>
                {role === "OWNER"
                  ? es
                    ? "Mis asistentes"
                    : "My assistants"
                  : es
                    ? "Personas a las que asisto"
                    : "People I assist"}
              </h3>
              <ul>
                {people.map((item) => (
                  <li className="team-row" key={item.id}>
                    {item.thumbnail &&
                    typeof item.thumbnail === "string" &&
                    item.thumbnail.length <= 21848 &&
                    /^[A-Za-z0-9+/]+=*$/.test(item.thumbnail) ? (
                      <img
                        className="team-photo"
                        width="48"
                        height="48"
                        decoding="async"
                        alt=""
                        src={"data:image/webp;base64," + item.thumbnail}
                      />
                    ) : (
                      <AppointmentIcon name="assign" />
                    )}
                    <strong>
                      {item.alias || (role === "OWNER" ? t.assistant : t.owner)}
                    </strong>
                    {role === "OWNER" && item.alias && (
                      <button
                        type="button"
                        onClick={() => onUseLink(item.assistantId, item.alias)}
                      >
                        {t.useId}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null;
        })}
      {state === "ready" && kind === "requests" && (
        <ul>
          {visible.map(
            (item) =>
              "status" in item && (
                <li key={item.id} className="team-row">
                  <div>
                    <strong>{item.appointmentTitle || t.patch}</strong>
                    <p>
                      {item.alias} ·{" "}
                      {item.role === "OWNER"
                        ? es
                          ? "Recibida"
                          : "Received"
                        : es
                          ? "Enviada"
                          : "Sent"}{" "}
                      · {t.expires} {date(item.expiresAt)}
                    </p>
                  </div>
                  <span className="av-status">{stateLabel(item.status)}</span>
                  <button
                    type="button"
                    onClick={() => void showDetail(item.id)}
                  >
                    {t.details}
                    <AppointmentIcon name="forward" />
                  </button>
                </li>
              ),
          )}
        </ul>
      )}
      {cursor && kind && state === "ready" && (
        <button type="button" onClick={() => void load(kind, cursor)}>
          {t.more}
        </button>
      )}
      {detail && (
        <div className="team-detail">
          <button
            type="button"
            disabled={approvalLocked}
            onClick={() => void load("requests")}
          >
            {es ? "Volver a solicitudes" : "Back to requests"}
          </button>
          <h3>{detail.current?.title}</h3>
          <p>
            {detail.alias} · {stateLabel(detail.status)} · {t.expires}{" "}
            {date(detail.expiresAt)}
          </p>
          {typeof detail.reason === "string" && <p>{detail.reason}</p>}
          <h4>{t.patch}</h4>
          {!detail.versionMatches && (
            <p role="alert">
              {locale === "es-MX"
                ? "La cita cambió desde esta solicitud; revisa la versión actual."
                : "The appointment changed since this request; review the current version."}
            </p>
          )}
          <ReassignmentProposal
            patch={detail.patch}
            targetAlias={detail.targetAlias}
            locale={locale}
          />
          {(
            [
              ["title", t.titleField],
              ["reason", t.reasonField],
              ["place", t.placeField],
            ] as const
          ).map(([key, label]) =>
            typeof detail.patch?.[key] === "string" && detail.current ? (
              <div key={key} className="team-change">
                <p>
                  <strong>{label}</strong>
                </p>
                <p>
                  {locale === "es-MX" ? "Actual" : "Current"}:{" "}
                  {detail.current[key]}
                </p>
                <p>
                  {locale === "es-MX" ? "Propuesto" : "Proposed"}:{" "}
                  {detail.patch[key] as string}
                </p>
              </div>
            ) : null,
          )}
          {detail.patch?.schedule &&
            detail.current &&
            (() => {
              const schedule = detail.patch.schedule as {
                startsAt?: unknown;
                endsAt?: unknown;
                timeZone?: unknown;
              };
              return (
                <div className="team-change">
                  <strong>{es ? "Horario" : "Schedule"}</strong>
                  <p>
                    {es ? "Actual" : "Current"}:{" "}
                    {detail.current.startsAt ?? "—"} –{" "}
                    {detail.current.endsAt ?? "—"} ({detail.current.timeZone})
                  </p>
                  <p>
                    {es ? "Propuesto" : "Proposed"}:{" "}
                    {String(schedule.startsAt ?? "—")} –{" "}
                    {String(schedule.endsAt ?? "—")} (
                    {String(schedule.timeZone ?? "—")})
                  </p>
                  <p>
                    {es
                      ? "Al aprobar se cancelarán los avisos pendientes y se solicitarán nuevos acuses. Un solapamiento impedirá aprobar."
                      : "Approval cancels pending reminders and requests new acknowledgments. A conflict prevents approval."}
                  </p>
                </div>
              );
            })()}
          <footer className="team-resolution">
            {detail.status === "PENDING" && (
              <button
                type="button"
                disabled={approvalLocked}
                onClick={() =>
                  onUseRequest(
                    detail.id,
                    detail.role === "OWNER" ? "reject" : "withdraw",
                    [detail.current?.title, detail.alias]
                      .filter(Boolean)
                      .join(" · "),
                  )
                }
              >
                <AppointmentIcon
                  name={detail.role === "OWNER" ? "cancel" : "history"}
                />
                {detail.role === "OWNER"
                  ? es
                    ? "Rechazar solicitud"
                    : "Reject request"
                  : es
                    ? "Retirar solicitud"
                    : "Withdraw request"}
              </button>
            )}
            {detail.role === "OWNER" &&
              detail.status === "PENDING" &&
              detail.versionMatches &&
              approvable(detail.patch) && (
                <ApproveChangeRequest
                  key={detail.id}
                  requestId={detail.id}
                  locale={locale}
                  onUnauthorized={onUnauthorized}
                  onLockChange={(locked) => {
                    setApprovalLocked(locked);
                    onLocked?.(locked);
                  }}
                  onApplied={() => {
                    setApprovalLocked(false);
                    onLocked?.(false);
                    setDetail((old) =>
                      old ? { ...old, status: "APPLIED" } : old,
                    );
                  }}
                />
              )}
          </footer>
        </div>
      )}
    </div>
  );
}
