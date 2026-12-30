import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import { deletedMessages } from "./deleted-messages";
import type { Locale } from "./messages";

type Deleted = {
  id: string;
  title: string;
  startsAt: string;
  deletedAt: string;
  restorableUntil: string;
  version: number;
};
type Pending = { id: string; baseVersion: number; requestKey: string };
type Status =
  | "idle"
  | "loading"
  | "ready"
  | "error"
  | "success"
  | "conflict"
  | "unavailable"
  | "uncertain"
  | "unavailableKey";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function DeletedAppointments({
  locale,
  onUnauthorized,
  onChanged,
}: {
  locale: Locale;
  onUnauthorized(): void;
  onChanged(): void;
}) {
  const t = deletedMessages[locale];
  const [items, setItems] = useState<Deleted[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Deleted | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const inFlight = useRef(false);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(next?: string) {
    const turn = ++generation.current;
    setStatus("loading");
    setSelected(null);
    if (!next) {
      setItems([]);
      setCursor(null);
    }
    try {
      const response = await getWithSession(
        next
          ? `/api/v1/appointments/deleted/page/${next}`
          : "/api/v1/appointments/deleted",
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
        setStatus("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Deleted) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            typeof item.title === "string" &&
            typeof item.startsAt === "string" &&
            typeof item.deletedAt === "string" &&
            typeof item.restorableUntil === "string" &&
            Number.isInteger(item.version) &&
            item.version > 0,
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
      ) {
        setItems([]);
        setCursor(null);
        setStatus("error");
        return;
      }
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setStatus("ready");
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setStatus("error");
      }
    }
  }
  async function transmit(operation: Pending) {
    if (inFlight.current) return;
    inFlight.current = true;
    const turn = generation.current;
    setBusy(true);
    setStatus("loading");
    try {
      const response = await post(
        `/api/v1/appointments/${operation.id}/restore`,
        {
          requestKey: operation.requestKey,
          baseVersion: operation.baseVersion,
          confirmed: true,
        },
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        setItems([]);
        onUnauthorized();
        return;
      }
      if (response.status === 200) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          !Number.isInteger(data.version) ||
          data.version !== operation.baseVersion + 1
        ) {
          setStatus("uncertain");
          return;
        }
        setPending(null);
        setSelected(null);
        setItems([]);
        setCursor(null);
        setStatus("success");
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        setSelected(null);
        setItems([]);
        setCursor(null);
        setStatus("conflict");
        return;
      }
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      if (turn === generation.current) setStatus("uncertain");
    } finally {
      inFlight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function confirm() {
    if (!selected || pending || busy || inFlight.current) return;
    if (!globalThis.crypto?.randomUUID) {
      setStatus("unavailableKey");
      return;
    }
    const operation = {
      id: selected.id,
      baseVersion: selected.version,
      requestKey: globalThis.crypto.randomUUID(),
    };
    setPending(operation);
    void transmit(operation);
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
    <section className="deleted-list" aria-labelledby="deleted-title">
      <h2 id="deleted-title">{t.title}</h2>
      <p>{t.description}</p>
      <button
        type="button"
        disabled={busy || Boolean(pending)}
        onClick={() => void load()}
      >
        {t.load}
      </button>
      {status === "loading" && (
        <p role="status">
          <LoadingSkeleton shape="list" />
          {t.loading}
        </p>
      )}
      {status === "ready" && items.length === 0 && <p>{t.empty}</p>}
      {[
        "error",
        "conflict",
        "unavailable",
        "uncertain",
        "unavailableKey",
        "success",
      ].includes(status) && (
        <p role={status === "success" ? "status" : "alert"}>
          {
            t[
              status as
                | "error"
                | "conflict"
                | "unavailable"
                | "uncertain"
                | "unavailableKey"
                | "success"
            ]
          }
        </p>
      )}
      {status === "ready" && (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <p>
                {t.startsAt}: {fmt(item.startsAt)}
                <br />
                {t.deletedAt}: {fmt(item.deletedAt)}
                <br />
                {t.until}: {fmt(item.restorableUntil)}
              </p>
              <button
                type="button"
                disabled={busy || Boolean(pending) || Boolean(selected)}
                onClick={() => setSelected(item)}
              >
                {t.restore}
              </button>
            </li>
          ))}
        </ul>
      )}
      {status === "ready" && cursor && (
        <button
          type="button"
          disabled={busy || Boolean(pending) || Boolean(selected)}
          onClick={() => void load(cursor)}
        >
          {t.more}
        </button>
      )}
      {selected && !pending && (
        <div>
          <p>
            {t.warning} <strong>{selected.title}</strong>
          </p>
          <button type="button" disabled={busy} onClick={confirm}>
            {t.confirm}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setSelected(null)}
          >
            {t.back}
          </button>
        </div>
      )}
      {pending && (status === "unavailable" || status === "uncertain") && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void transmit(pending)}
        >
          {t.retry}
        </button>
      )}
    </section>
  );
}
