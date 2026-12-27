import { LoadingSkeleton } from "./LoadingSkeleton";
import { AppointmentIcon } from "./AppointmentIcon";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import { acknowledgmentMessages } from "./acknowledgment-messages";
import type { Locale } from "./messages";

type Item = {
  alias?: string;
  isMine?: boolean;
  id: string;
  assigneeId: string;
  acknowledgment: "pending" | "acknowledged" | "unavailable";
  acknowledgedAt: string | null;
  completedAt: string | null;
};
type Pending = {
  id: string;
  revision: number;
  action: "acknowledge" | "complete" | "remove";
  appointmentId?: string;
  assigneeId?: string;
  requestKey?: string;
};
type Notice =
  | "success"
  | "conflict"
  | "uncertain"
  | "blocked"
  | "completionUncertain"
  | "completionBlocked"
  | "ownComplete"
  | "allComplete"
  | "removeBlocked"
  | "removeUncertain"
  | "removeSuccess"
  | "noKey"
  | null;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function AssignmentPanel({
  locale,
  onUnauthorized,
  onChanged,
  appointmentId,
  readOnly = false,
}: {
  locale: Locale;
  onUnauthorized(): void;
  onChanged(): void;
  appointmentId: string;
  readOnly?: boolean;
}) {
  const t = acknowledgmentMessages[locale];
  const es = locale === "es-MX";
  const [scope, setScope] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [revision, setRevision] = useState<number | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [notice, setNotice] = useState<Notice>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(id: string, next?: string, afterRemoval = false) {
    if (!uuid.test(id) || (pending && !afterRemoval)) {
      if (!uuid.test(id)) setState("error");
      return;
    }
    const turn = ++generation.current;
    const oldRevision = revision;
    setState("loading");
    if (!afterRemoval) setNotice(null);
    if (!next) {
      setItems([]);
      setCursor(null);
      setRevision(null);
      setScope(id);
    }
    try {
      const response = await getWithSession(
        next
          ? `/api/v1/appointments/${id}/assignments/page/${next}`
          : `/api/v1/appointments/${id}/assignments`,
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
        setRevision(null);
        setState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Number.isInteger(data.revision) ||
        data.revision < 1 ||
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Item) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            typeof item.assigneeId === "string" &&
            uuid.test(item.assigneeId) &&
            ["pending", "acknowledged", "unavailable"].includes(
              item.acknowledgment,
            ) &&
            (item.acknowledgedAt === null ||
              typeof item.acknowledgedAt === "string") &&
            (item.completedAt === null || typeof item.completedAt === "string"),
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        ) ||
        (next && oldRevision !== data.revision)
      ) {
        setItems([]);
        setCursor(null);
        setRevision(null);
        setState("error");
        return;
      }
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setRevision(data.revision);
      setScope(id);
      setState("ready");
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setRevision(null);
        setState("error");
      }
    }
  }
  function prepareRemoval(item: Item) {
    if (flight.current || pending || revision === null || !uuid.test(scope))
      return;
    if (!globalThis.crypto?.randomUUID) {
      setNotice("noKey");
      return;
    }
    setNotice(null);
    setPending({
      id: item.id,
      assigneeId: item.assigneeId,
      appointmentId: scope,
      revision,
      action: "remove",
      requestKey: globalThis.crypto.randomUUID(),
    });
  }
  async function acknowledge(operation: Pending) {
    if (flight.current) return;
    if (
      operation.action === "remove" &&
      (!operation.appointmentId ||
        !uuid.test(operation.appointmentId) ||
        !operation.requestKey ||
        !uuid.test(operation.requestKey))
    ) {
      setPending(null);
      setNotice("conflict");
      return;
    }
    flight.current = true;
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    try {
      const path =
        operation.action === "remove"
          ? `/api/v1/appointments/${operation.appointmentId}/assignments/${operation.id}/remove`
          : `/api/v1/assignments/${operation.id}/${operation.action}`;
      const body =
        operation.action === "remove"
          ? {
              requestKey: operation.requestKey,
              baseVersion: operation.revision,
              confirmed: true,
            }
          : operation.action === "complete"
            ? { revision: operation.revision, confirmed: true }
            : { revision: operation.revision };
      const response = await post(path, body);
      if (turn !== generation.current) return;
      if (response.status === 401) {
        setItems([]);
        onUnauthorized();
        return;
      }
      if (response.status === 200) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (operation.action === "remove") {
          if (
            !operation.appointmentId ||
            !Number.isInteger(data.version) ||
            data.version !== operation.revision + 1
          ) {
            setNotice("removeUncertain");
            return;
          }
          setPending(null);
          setItems([]);
          setCursor(null);
          setRevision(null);
          setState("idle");
          setNotice("removeSuccess");
          onChanged();
          setBusy(false);
          await load(operation.appointmentId, undefined, true);
          return;
        }
        if (
          data.revision !== operation.revision ||
          (operation.action === "acknowledge"
            ? typeof data.acknowledgedAt !== "string"
            : typeof data.completedAt !== "string" ||
              typeof data.appointmentCompleted !== "boolean")
        ) {
          setNotice(
            operation.action === "complete"
              ? "completionUncertain"
              : "uncertain",
          );
          return;
        }
        setPending(null);
        setItems([]);
        setCursor(null);
        setRevision(null);
        setState("idle");
        setNotice(
          operation.action === "acknowledge"
            ? "success"
            : data.appointmentCompleted
              ? "allComplete"
              : "ownComplete",
        );
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        setItems([]);
        setCursor(null);
        setRevision(null);
        setState("idle");
        setNotice("conflict");
        return;
      }
      setNotice(
        operation.action === "remove"
          ? response.status === 503
            ? "removeBlocked"
            : "removeUncertain"
          : operation.action === "complete"
            ? response.status === 503
              ? "completionBlocked"
              : "completionUncertain"
            : response.status === 503
              ? "blocked"
              : "uncertain",
      );
    } catch {
      if (turn === generation.current)
        setNotice(
          operation.action === "remove"
            ? "removeUncertain"
            : operation.action === "complete"
              ? "completionUncertain"
              : "uncertain",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <section className="assignment-panel" aria-labelledby="ack-title">
      <button
        id="ack-title"
        type="button"
        disabled={Boolean(pending) || busy || state === "loading"}
        onClick={() => void load(appointmentId)}
      >
        <AppointmentIcon name="assign" />
        {t.load}
      </button>
      {state === "loading" && (
        <p role="status">
          <LoadingSkeleton shape="list" />
          {t.loading}
        </p>
      )}
      {state === "error" && <p role="alert">{t.error}</p>}
      {state === "ready" && items.length === 0 && <p>{t.empty}</p>}
      {notice && (
        <p
          role={
            notice === "success" ||
            notice === "ownComplete" ||
            notice === "allComplete" ||
            notice === "removeSuccess"
              ? "status"
              : "alert"
          }
        >
          {t[notice]}
        </p>
      )}
      {state === "ready" && (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <p>
                {t.person}:{" "}
                <strong>
                  {item.isMine ? (es ? "Yo" : "Me") : item.alias || t.person}
                </strong>{" "}
                · {t[item.acknowledgment]}
                {item.completedAt && <> · {t.completed}</>}
              </p>
              {!readOnly &&
                item.isMine &&
                item.acknowledgment === "pending" &&
                revision !== null && (
                  <button
                    type="button"
                    disabled={busy || Boolean(pending)}
                    onClick={() =>
                      setPending({
                        id: item.id,
                        revision,
                        action: "acknowledge",
                      })
                    }
                  >
                    {t.acknowledge}
                  </button>
                )}
              {!readOnly &&
                item.isMine &&
                item.acknowledgment === "acknowledged" &&
                !item.completedAt &&
                revision !== null && (
                  <button
                    type="button"
                    disabled={busy || Boolean(pending)}
                    onClick={() =>
                      setPending({ id: item.id, revision, action: "complete" })
                    }
                  >
                    {t.completeOwn}
                  </button>
                )}
              {!readOnly && !item.completedAt && revision !== null && (
                <button
                  type="button"
                  disabled={busy || Boolean(pending)}
                  onClick={() => prepareRemoval(item)}
                >
                  {t.remove}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {cursor && state === "ready" && (
        <button
          type="button"
          disabled={busy || Boolean(pending)}
          onClick={() => void load(scope, cursor)}
        >
          {t.more}
        </button>
      )}
      {pending && !notice && (
        <div>
          <p>
            {pending.action === "remove"
              ? t.removeWarning
              : pending.action === "complete"
                ? t.completeWarning
                : t.warning}
            {pending.action === "remove" && (
              <>
                {" "}
                <strong>
                  {items.find((item) => item.id === pending.id)?.alias ||
                    t.person}
                </strong>
              </>
            )}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void acknowledge(pending)}
          >
            {pending.action === "remove"
              ? t.confirmRemove
              : pending.action === "complete"
                ? t.confirmComplete
                : t.confirm}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setPending(null)}
          >
            {t.back}
          </button>
        </div>
      )}
      {pending &&
        (notice === "uncertain" ||
          notice === "blocked" ||
          notice === "completionUncertain" ||
          notice === "completionBlocked" ||
          notice === "removeBlocked" ||
          notice === "removeUncertain") && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void acknowledge(pending)}
          >
            {t.retryAction}
          </button>
        )}
    </section>
  );
}
