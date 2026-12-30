import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { getWithSession, post } from "./http";
import { assignmentMessages } from "./assignment-messages";
import type { Locale } from "./messages";

type Pending = { assigneeId: string; requestKey: string; baseVersion: number };
type Link = {
  alias?: string;
  id: string;
  assistantId: string;
  role: "OWNER" | "ASSISTANT";
};
type Status =
  | "invalid"
  | "unavailable"
  | "conflict"
  | "denied"
  | "uncertain"
  | "noKey"
  | "success"
  | null;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function AssignResponsible({
  locale,
  appointmentId,
  baseVersion,
  onUnauthorized,
  onChanged,
  onClose,
}: {
  locale: Locale;
  appointmentId: string;
  baseVersion: number;
  onUnauthorized(): void;
  onChanged(): void;
  onClose(): void;
}) {
  const t = assignmentMessages[locale];
  const [self, setSelf] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [linksState, setLinksState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    void load();
  }, []);
  async function load(next?: string) {
    const turn = ++generation.current;
    setLinksState("loading");
    if (!next) {
      setLinks([]);
      setCursor(null);
    }
    try {
      const response = await getWithSession(
        next
          ? `/api/v1/assistant-links/page/${next}`
          : "/api/v1/assistant-links/",
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        setLinks([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setLinks([]);
        setCursor(null);
        setLinksState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Link) =>
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.assistantId === "string" &&
            uuid.test(item.assistantId) &&
            (item.role === "OWNER" || item.role === "ASSISTANT"),
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
      ) {
        setLinks([]);
        setCursor(null);
        setLinksState("error");
        return;
      }
      const own = data.items.filter((item: Link) => item.role === "OWNER");
      setLinks((old) => (next ? [...old, ...own] : own));
      setCursor(data.nextCursor);
      setLinksState("ready");
    } catch {
      if (turn === generation.current) {
        setLinks([]);
        setCursor(null);
        setLinksState("error");
      }
    }
  }
  async function selectSelf() {
    if (flight.current || pending || busy) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = ++generation.current;

    try {
      const response = await getWithSession("/api/v1/appointments/mine");
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setStatus("unavailable");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (typeof data.ownerId !== "string" || !uuid.test(data.ownerId)) {
        setStatus("unavailable");
        return;
      }
      setSelf(data.ownerId.toLowerCase());
      setAssigneeId(data.ownerId.toLowerCase());
    } catch {
      if (turn === generation.current) setStatus("unavailable");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function prepare(event: FormEvent) {
    event.preventDefault();
    if (flight.current || pending) return;
    if (!uuid.test(assigneeId) || !chosen) {
      setStatus("invalid");
      return;
    }
    if (!globalThis.crypto?.randomUUID) {
      setStatus("noKey");
      return;
    }
    generation.current++;
    setStatus(null);

    setPending({
      assigneeId,
      baseVersion,
      requestKey: globalThis.crypto.randomUUID(),
    });
  }
  async function transmit() {
    if (!pending || flight.current) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = generation.current;
    try {
      const response = await post(
        `/api/v1/appointments/${appointmentId}/assign`,
        pending,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 200) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          !Number.isInteger(data.version) ||
          data.version !== pending.baseVersion + 1
        ) {
          setStatus("uncertain");
          return;
        }
        setPending(null);
        setStatus("success");
        onChanged();
        return;
      }
      if (response.status === 400) {
        setPending(null);
        setStatus("invalid");
        return;
      }
      if (response.status === 404 || response.status === 403) {
        setPending(null);
        setStatus("denied");
        return;
      }
      if (response.status === 409 || response.status === 412) {
        setPending(null);
        setStatus("conflict");
        return;
      }
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      if (turn === generation.current) setStatus("uncertain");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const chosen =
    assigneeId === self
      ? locale === "es-MX"
        ? "Yo"
        : "Me"
      : links.find((l) => l.assistantId === assigneeId)?.alias;
  return (
    <section className="assignment-editor" aria-labelledby="assign-title">
      <h3 id="assign-title">{t.assign}</h3>
      <p>{t.description}</p>
      {status && (
        <p role={status === "success" ? "status" : "alert"} className="notice">
          {t[status]}
        </p>
      )}
      {!pending && status !== "success" && (
        <>
          <button
            type="button"
            disabled={busy || linksState === "loading"}
            onClick={() => void selectSelf()}
          >
            {t.selectSelf}
          </button>
          {linksState === "error" && (
            <button type="button" disabled={busy} onClick={() => void load()}>
              {t.links}
            </button>
          )}
          {linksState === "loading" && (
            <p role="status">
              <LoadingSkeleton shape="field" />
              {t.loading}
            </p>
          )}
          {linksState === "error" && <p role="alert">{t.linkError}</p>}
          {linksState === "ready" && links.length === 0 && !cursor && (
            <p>{t.noLinks}</p>
          )}
          {cursor && linksState === "ready" && (
            <button type="button" onClick={() => void load(cursor)}>
              {t.more}
            </button>
          )}
          <form onSubmit={prepare}>
            <label>
              {t.id}
              <select
                required
                disabled={busy}
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
              >
                <option value="">{t.select}</option>
                {self && (
                  <option value={self}>
                    {locale === "es-MX" ? "Yo" : "Me"}
                  </option>
                )}
                {links.map((link) => (
                  <option
                    key={link.id}
                    value={link.assistantId}
                    disabled={!link.alias}
                  >
                    {link.alias || t.unavailable}
                  </option>
                ))}
              </select>
            </label>
            <button className="primary" disabled={busy}>
              {t.assign}
            </button>
          </form>
        </>
      )}
      {pending && !status && (
        <div>
          <p>
            {t.warning} <strong>{chosen}</strong>
          </p>
          <button
            className="primary"
            disabled={busy}
            type="button"
            onClick={() => void transmit()}
          >
            {t.confirm}
          </button>
          <button
            disabled={busy}
            type="button"
            onClick={() => setPending(null)}
          >
            {t.back}
          </button>
        </div>
      )}
      {pending && (status === "uncertain" || status === "unavailable") && (
        <button type="button" disabled={busy} onClick={() => void transmit()}>
          {t.retry}
        </button>
      )}
      <button
        type="button"
        disabled={busy || Boolean(pending && status !== null)}
        onClick={onClose}
      >
        {t.close}
      </button>
    </section>
  );
}
