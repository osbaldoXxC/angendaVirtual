import { ReassignmentProposal } from "./ReassignmentProposal";
import { ApproveChangeRequest } from "./ApproveChangeRequest";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import { collaborationListMessages } from "./collaboration-list-messages";
import type { Locale } from "./messages";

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
  patch?: { title?: unknown; reason?: unknown; place?: unknown };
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
  active = false,
  locale,
  onUnauthorized,
  onUseLink,
  onUseRequest,
}: {
  view?: "links" | "requests";
  onLocked?(locked: boolean): void;
  active?: boolean;
  locale: Locale;
  onUnauthorized(): void;
  onUseLink(id: string): void;
  onUseRequest(id: string, action: "reject" | "withdraw"): void;
}) {
  const t = collaborationListMessages[locale];
  const [bucket, setBucket] = useState<"pending" | "history" | "all">(
    active ? "pending" : "all",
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
    if (active) void load(view ?? "requests");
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
      kind !== "requests" ||
      bucket === "all" ||
      ("status" in item &&
        (item.status === "PENDING") === (bucket === "pending")),
  );
  const es = locale === "es-MX";
  return (
    <div className="collaboration-list">
      {!view && <h3>{t.title}</h3>}
      {view !== "links" && (
        <div className="av-filters">
          {active && kind === "requests" && (
            <>
              {(["pending", "history"] as const).map((key) => (
                <button
                  type="button"
                  key={key}
                  disabled={approvalLocked}
                  aria-pressed={kind === "requests" && bucket === key}
                  onClick={() => {
                    setBucket(key);
                    setDetail(null);
                    void load("requests");
                  }}
                >
                  {key === "pending"
                    ? es
                      ? "Pendientes"
                      : "Pending"
                    : es
                      ? "Historial"
                      : "History"}
                </button>
              ))}
            </>
          )}
          {!view && (
            <button
              type="button"
              disabled={approvalLocked}
              aria-pressed={kind === "links"}
              onClick={() => void load("links")}
            >
              {t.links}
            </button>
          )}
          <button
            type="button"
            disabled={approvalLocked}
            aria-pressed={kind === "requests" && bucket === "all"}
            onClick={() => {
              setBucket("all");
              void load("requests");
            }}
          >
            {view ? (es ? "Todas" : "All") : t.requests}
          </button>
        </div>
      )}
      {state === "loading" && <p role="status">{t.loading}</p>}
      {state === "error" && <p role="alert">{t.error}</p>}
      {state === "ready" && visible.length === 0 && !detail && (
        <p>
          {!view || cursor
            ? t.empty
            : view === "links"
              ? es
                ? "No hay vínculos activos."
                : "No active links."
              : bucket === "pending"
                ? es
                  ? "No hay solicitudes pendientes."
                  : "No pending requests."
                : bucket === "history"
                  ? es
                    ? "El historial está vacío."
                    : "History is empty."
                  : es
                    ? "No hay solicitudes."
                    : "No requests."}
        </p>
      )}
      <ul>
        {state === "ready" &&
          visible.map((item) => (
            <li key={item.id}>
              {active && "status" in item && (
                <strong className="av-status">{stateLabel(item.status)}</strong>
              )}
              {kind === "links" ? (
                <>
                  <p>
                    {t.role}:{" "}
                    {(item as Link).role === "OWNER" ? t.owner : t.assistant}
                    <br />
                    {t.ownerId}: {(item as Link).ownerId}
                    <br />
                    {t.assistantId}: {(item as Link).assistantId}
                  </p>
                  {(item as Link).role === "OWNER" && (
                    <button
                      type="button"
                      onClick={() => onUseLink((item as Link).assistantId)}
                    >
                      {t.useId}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <p>
                    {t.requestId}: {item.id}
                    <br />
                    {t.appointmentId}: {(item as Change).appointmentId}
                    <br />
                    {t.status}: {stateLabel((item as Change).status)}
                  </p>
                  <button
                    type="button"
                    onClick={() => void showDetail(item.id)}
                  >
                    {t.details}
                  </button>{" "}
                  {(item as Change).status === "PENDING" && (
                    <button
                      type="button"
                      onClick={() =>
                        onUseRequest(
                          item.id,
                          (item as Change).role === "OWNER"
                            ? "reject"
                            : "withdraw",
                        )
                      }
                    >
                      {(item as Change).role === "OWNER"
                        ? locale === "es-MX"
                          ? "Rechazar solicitud"
                          : "Reject request"
                        : locale === "es-MX"
                          ? "Retirar solicitud"
                          : "Withdraw request"}
                    </button>
                  )}
                </>
              )}
            </li>
          ))}
      </ul>
      {cursor && kind && state === "ready" && (
        <button type="button" onClick={() => void load(kind, cursor)}>
          {t.more}
        </button>
      )}
      {detail && (
        <div>
          {detail.status === "PENDING" && (
            <button
              type="button"
              disabled={approvalLocked}
              onClick={() =>
                onUseRequest(
                  detail.id,
                  detail.role === "OWNER" ? "reject" : "withdraw",
                )
              }
            >
              {detail.role === "OWNER"
                ? locale === "es-MX"
                  ? "Rechazar solicitud"
                  : "Reject request"
                : locale === "es-MX"
                  ? "Retirar solicitud"
                  : "Withdraw request"}
            </button>
          )}
          <h4>{t.patch}</h4>
          <p>
            {t.requestId}: {detail.id}
            <br />
            {t.status}: {stateLabel(detail.status)}
            <br />
            {t.expires}: {detail.expiresAt}
          </p>
          {!detail.versionMatches && (
            <p role="alert">
              {locale === "es-MX"
                ? "La cita cambió desde esta solicitud; revisa la versión actual."
                : "The appointment changed since this request; review the current version."}
            </p>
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
              <div key={key}>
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
        </div>
      )}
    </div>
  );
}
