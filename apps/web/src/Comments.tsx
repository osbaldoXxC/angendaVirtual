import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { getWithSession, post } from "./http";
import { appointmentIconLabel } from "./AppointmentIcon";
import { commentsMessages } from "./comments-messages";
import type { Locale } from "./messages";

type Comment = {
  id: string;
  authorId: string;
  text: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};
type Mode = "create" | "edit" | "delete";
type Pending = {
  mode: Mode;
  path: string;
  body: Record<string, unknown>;
  expectedId?: string;
  expectedVersion: number;
};
type Status =
  | "invalid"
  | "unavailable"
  | "conflict"
  | "uncertain"
  | "noKey"
  | "success"
  | null;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Scope is supplied by a freshly authorized appointment detail, not by a user role. */
export function Comments({
  locale,
  appointmentId,
  appointmentVersion,
  onUnauthorized,
  onScopeLost,
}: {
  locale: Locale;
  appointmentId: string;
  appointmentVersion: number;
  onUnauthorized(): void;
  onScopeLost(): void;
}) {
  const t = commentsMessages[locale];
  const [items, setItems] = useState<Comment[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [status, setStatus] = useState<Status>(null);
  const [mode, setMode] = useState<Mode>("create");
  const [selected, setSelected] = useState<Comment | null>(null);
  const [draft, setDraft] = useState("");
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
  function clearListing() {
    setItems([]);
    setCursor(null);
    setState("idle");
  }
  function clearDraft() {
    setSelected(null);
    setDraft("");
    setMode("create");
  }
  async function load(next?: string) {
    if (pending || flight.current) return;
    const turn = ++generation.current;
    setState("loading");
    setStatus(null);
    if (!next) {
      setItems([]);
      setCursor(null);
    }
    try {
      const path = `/api/v1/appointments/${appointmentId}/comments`;
      const response = await getWithSession(
        next ? `${path}/page/${next}` : path,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        clearListing();
        onUnauthorized();
        return;
      }
      if (response.status === 403 || response.status === 404) {
        clearDraft();
        clearListing();
        onScopeLost();
        return;
      }
      if (!response.ok) {
        setItems([]);
        setCursor(null);
        clearDraft();
        setState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Comment) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            typeof item.authorId === "string" &&
            uuid.test(item.authorId) &&
            typeof item.text === "string" &&
            Number.isInteger(item.version) &&
            item.version > 0 &&
            typeof item.createdAt === "string" &&
            typeof item.updatedAt === "string",
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
      ) {
        setItems([]);
        setCursor(null);
        clearDraft();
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
        clearDraft();
        setState("error");
      }
    }
  }
  function review(event: FormEvent) {
    event.preventDefault();
    if (pending || flight.current) return;
    if (
      !uuid.test(appointmentId) ||
      !Number.isInteger(appointmentVersion) ||
      appointmentVersion < 1 ||
      ((mode === "create" || mode === "edit") &&
        (!draft.trim() || draft.length > 4096)) ||
      (mode !== "create" && !selected)
    ) {
      setStatus("invalid");
      return;
    }
    if (!globalThis.crypto?.randomUUID) {
      setStatus("noKey");
      return;
    }
    generation.current++;
    setStatus(null);
    setItems([]);
    setCursor(null);
    setState("idle");
    const base = `/api/v1/appointments/${appointmentId}/comments`;
    const common = {
      requestKey: globalThis.crypto.randomUUID(),
      appointmentVersion,
    };
    const operation: Pending =
      mode === "create"
        ? {
            mode,
            path: base,
            body: { ...common, text: draft },
            expectedVersion: 1,
          }
        : {
            mode,
            path: `${base}/${selected!.id}/${mode}`,
            body: {
              ...common,
              commentVersion: selected!.version,
              ...(mode === "delete" ? { confirmed: true } : { text: draft }),
            },
            expectedId: selected!.id,
            expectedVersion: selected!.version + 1,
          };
    setPending(operation);
  }
  async function transmit(operation: Pending) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = generation.current;
    try {
      const response = await post(operation.path, operation.body);
      if (turn !== generation.current) return;
      if (response.status === 401) {
        clearListing();
        onUnauthorized();
        return;
      }
      if (response.status === 200 || response.status === 201) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          typeof data.id !== "string" ||
          !uuid.test(data.id) ||
          (operation.expectedId && data.id !== operation.expectedId) ||
          data.version !== operation.expectedVersion
        ) {
          setStatus("uncertain");
          return;
        }
        setPending(null);
        setSelected(null);
        setDraft("");
        setMode("create");
        clearListing();
        setStatus("success");
        return;
      }
      if (response.status === 400) {
        setPending(null);
        setStatus("invalid");
        return;
      }
      if ([403, 404, 412].includes(response.status)) {
        setPending(null);
        clearDraft();
        clearListing();
        onScopeLost();
        return;
      }
      if (response.status === 409) {
        setPending(null);
        setSelected(null);
        setDraft("");
        clearListing();
        setStatus("conflict");
        return;
      }
      clearListing();
      clearDraft();
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      if (turn === generation.current) {
        clearListing();
        clearDraft();
        setStatus("uncertain");
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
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
  return (
    <section className="comments" aria-labelledby={`comments-${appointmentId}`}>
      <h3 id={`comments-${appointmentId}`}>{t.title}</h3>
      <button
        className="av-comment-load"
        type="button"
        disabled={Boolean(pending) || busy}
        onClick={() => void load()}
      >
        {appointmentIconLabel("comments", t.load)}
      </button>
      {state === "loading" && (
        <p role="status">
          <LoadingSkeleton shape="chat" />
          {t.loading}
        </p>
      )}
      {state === "error" && <p role="alert">{t.error}</p>}
      {state === "ready" && items.length === 0 && <p>{t.empty}</p>}
      {status && (
        <p role={status === "success" ? "status" : "alert"} className="notice">
          {t[status]}
        </p>
      )}
      {state === "ready" && (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <p>
                {t.author}: <code>{item.authorId}</code> · {t.revision}:{" "}
                {item.version}
              </p>
              <p className="comment-text">{item.text}</p>
              <p>
                {t.created}: {fmt(item.createdAt)} · {t.updated}:{" "}
                {fmt(item.updatedAt)}
              </p>
              <button
                className="av-detail-icon-button"
                type="button"
                title={t.edit}
                disabled={Boolean(pending) || busy}
                onClick={() => {
                  setMode("edit");
                  setSelected(item);
                  setDraft(item.text);
                  setStatus(null);
                }}
              >
                {appointmentIconLabel("edit", t.edit)}
              </button>{" "}
              <button
                className="av-detail-icon-button"
                type="button"
                title={t.delete}
                disabled={Boolean(pending) || busy}
                onClick={() => {
                  setMode("delete");
                  setSelected(item);
                  setDraft("");
                  setStatus(null);
                }}
              >
                {appointmentIconLabel("delete", t.delete)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {cursor && state === "ready" && (
        <button
          type="button"
          disabled={Boolean(pending) || busy}
          onClick={() => void load(cursor)}
        >
          {t.more}
        </button>
      )}
      {!pending && (
        <form onSubmit={review}>
          {mode !== "delete" && (
            <label>
              {t.text}
              <textarea
                maxLength={4096}
                required
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
          )}
          {selected && (
            <p>
              {t.author}: <code>{selected.authorId}</code> · {t.revision}:{" "}
              {selected.version}
            </p>
          )}
          <button type="submit">
            {appointmentIconLabel(
              mode === "create" ? "send" : mode === "edit" ? "edit" : "delete",
              mode === "create"
                ? t.create
                : mode === "edit"
                  ? t.edit
                  : t.delete,
            )}
          </button>
          {mode !== "create" && (
            <button
              type="button"
              onClick={() => {
                setMode("create");
                setSelected(null);
                setDraft("");
              }}
            >
              {t.back}
            </button>
          )}
        </form>
      )}
      {pending && !status && (
        <div>
          <p>{pending.mode === "delete" ? t.deleteWarning : t.warning}</p>
          {pending.mode === "delete" && selected && (
            <p className="comment-text">{selected.text}</p>
          )}
          {pending.mode !== "delete" &&
            typeof pending.body.text === "string" && (
              <p className="comment-text">{pending.body.text}</p>
            )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void transmit(pending)}
          >
            {t.confirm}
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
      {pending && (status === "unavailable" || status === "uncertain") && (
        <>
          <p>{t.locked}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void transmit(pending)}
          >
            {t.retry}
          </button>
        </>
      )}
    </section>
  );
}
