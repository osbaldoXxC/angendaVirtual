import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useId, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import { sessionMessages } from "./session-messages";
import type { Locale } from "./messages";

type Session = {
  id: string;
  deviceLabel: string | null;
  createdAt: string;
  lastActivityAt: string;
};
type Props = { locale: Locale; onUnauthorized(): void; onRevocation?(): void };

export function SessionManager({
  locale,
  onUnauthorized,
  onRevocation,
}: Props) {
  const t = sessionMessages[locale];
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [current, setCurrent] = useState("");
  const [selected, setSelected] = useState<Session | null>(null);
  const [status, setStatus] = useState<
    "idle" | "loading" | "error" | "uncertain" | "absent" | "others-revoked"
  >("idle");
  const [confirmOthers, setConfirmOthers] = useState(false);
  const [editingLabel, setEditingLabel] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const labelInput = useRef<HTMLInputElement>(null);
  const labelHelpId = useId();
  const labelButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const closePanelButton = useRef<HTMLButtonElement>(null);
  const restoreLabelFocus = useRef(false);
  useEffect(() => {
    if (busy || status === "loading") return;
    if (editingLabel) {
      labelInput.current?.focus();
      return;
    }
    if (!restoreLabelFocus.current) return;
    restoreLabelFocus.current = false;
    if (document.activeElement === document.body) {
      const target =
        refreshButton.current ??
        labelButton.current ??
        closePanelButton.current;
      target?.focus();
    }
  }, [editingLabel, status, busy]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(expectedAbsent?: string) {
    const turn = ++generation.current;
    setSessions([]);
    setCurrent("");
    setStatus("loading");
    try {
      const response = await getWithSession("/api/v1/auth/sessions");
      if (turn !== generation.current) return;
      if (response.status === 401) {
        setSessions([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setStatus(expectedAbsent ? "uncertain" : "error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.sessions) ||
        typeof data.currentSessionId !== "string" ||
        data.sessions.some(
          (item: unknown) =>
            !item ||
            typeof item !== "object" ||
            typeof (item as Session).id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              (item as Session).id,
            ) ||
            !(
              (item as Session).deviceLabel === null ||
              typeof (item as Session).deviceLabel === "string"
            ) ||
            typeof (item as Session).createdAt !== "string" ||
            typeof (item as Session).lastActivityAt !== "string",
        )
      ) {
        setStatus(expectedAbsent ? "uncertain" : "error");
        return;
      }
      const rows = data.sessions as Session[];
      setSessions(rows);
      setCurrent(data.currentSessionId);
      setStatus(
        expectedAbsent
          ? rows.some((item) => item.id === expectedAbsent)
            ? "uncertain"
            : "absent"
          : "idle",
      );
    } catch {
      if (turn === generation.current)
        setStatus(expectedAbsent ? "uncertain" : "error");
    }
  }
  async function revoke() {
    if (!selected || busy || selected.id === current) return;
    onRevocation?.();
    setBusy(true);
    const id = selected.id;
    setSelected(null);
    const turn = generation.current;
    try {
      const response = await post(`/api/v1/auth/sessions/${id}/revoke`, {});
      if (turn !== generation.current) return;
      if (response.status === 401) {
        setSessions([]);
        onUnauthorized();
        return;
      }
      if (response.status !== 204) {
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
        return;
      }
      await load(id);
    } catch {
      if (turn === generation.current) {
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
      }
    } finally {
      setBusy(false);
    }
  }
  async function revokeOthers() {
    if (!confirmOthers || busy) return;
    onRevocation?.();
    setBusy(true);
    setConfirmOthers(false);
    const turn = generation.current;
    try {
      const response = await post("/api/v1/auth/sessions/revoke-others", {});
      if (turn !== generation.current) return;
      if (response.status === 401) {
        setSessions([]);
        onUnauthorized();
        return;
      }
      setSessions([]);
      setCurrent("");
      setStatus(response.status === 204 ? "others-revoked" : "uncertain");
    } catch {
      if (turn === generation.current) {
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
      }
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  async function saveLabel() {
    if (!editingLabel || busy) return;
    const value = label.trim();
    if (value.length > 100 || /[\u0000-\u001f\u007f-\u009f]/.test(value)) {
      setStatus("error");
      return;
    }
    setBusy(true);
    const turn = generation.current;
    try {
      const response = await post("/api/v1/auth/sessions/current/label", {
        label: value || null,
      });
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      setEditingLabel(false);
      setLabel("");
      if (response.status !== 204) {
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
        return;
      }
      setBusy(false);
      await load();
    } catch {
      if (turn === generation.current) {
        setEditingLabel(false);
        setLabel("");
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
      }
    } finally {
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
    <section className="session-manager" aria-labelledby="sessions-title">
      <h2 id="sessions-title">{t.title}</h2>
      {!open ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            void load();
          }}
        >
          {t.show}
        </button>
      ) : (
        <>
          <button
            type="button"
            disabled={busy}
            ref={closePanelButton}
            onClick={() => {
              generation.current++;
              restoreLabelFocus.current = false;
              setOpen(false);
              setSessions([]);
              setSelected(null);
              setConfirmOthers(false);
              setEditingLabel(false);
              setLabel("");
              setCurrent("");
              setStatus("idle");
            }}
          >
            {t.hide}
          </button>
          {status === "loading" && (
            <p role="status">
              <LoadingSkeleton shape="list" />
              {t.loading}
            </p>
          )}
          {status === "error" && <p role="alert">{t.error}</p>}
          {status === "uncertain" && <p role="alert">{t.uncertain}</p>}
          {status === "absent" && <p role="status">{t.absent}</p>}
          {status === "others-revoked" && (
            <p role="status">{t.othersRevoked}</p>
          )}
          {(status === "error" ||
            status === "uncertain" ||
            status === "others-revoked") && (
            <button
              type="button"
              disabled={busy}
              ref={refreshButton}
              onClick={() => {
                if (
                  !editingLabel &&
                  document.activeElement === refreshButton.current
                )
                  restoreLabelFocus.current = true;
                void load();
              }}
            >
              {t.refresh}
            </button>
          )}
          {sessions.some((item) => item.id !== current) &&
            !selected &&
            !confirmOthers &&
            !editingLabel && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmOthers(true)}
              >
                {t.closeOthers}
              </button>
            )}
          {confirmOthers && (
            <div className="confirmation">
              <p>{t.confirmOthersText}</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void revokeOthers()}
              >
                {t.confirm}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmOthers(false)}
              >
                {t.cancel}
              </button>
            </div>
          )}
          {editingLabel && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveLabel();
              }}
            >
              <label>
                {t.deviceLabel}
                <input
                  disabled={busy}
                  value={label}
                  ref={labelInput}
                  aria-describedby={labelHelpId}
                  maxLength={100}
                  onChange={(event) => setLabel(event.target.value)}
                />
              </label>
              <p id={labelHelpId}>{t.labelHelp}</p>
              <button type="submit" disabled={busy}>
                {t.saveLabel}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditingLabel(false);
                  setLabel("");
                }}
              >
                {t.cancel}
              </button>
            </form>
          )}
          <ul>
            {sessions.map((item) => (
              <li key={item.id}>
                <strong>{item.deviceLabel || t.unnamed}</strong>
                {item.id === current && <> · {t.current}</>}
                <p>
                  {t.created}: {fmt(item.createdAt)}
                  <br />
                  {t.activity}: {fmt(item.lastActivityAt)}
                </p>
                {item.id === current && (
                  <button
                    type="button"
                    ref={labelButton}
                    disabled={
                      busy || editingLabel || selected !== null || confirmOthers
                    }
                    onClick={() => {
                      restoreLabelFocus.current = true;
                      setLabel(item.deviceLabel ?? "");
                      setEditingLabel(true);
                    }}
                  >
                    {t.editLabel}
                  </button>
                )}
                {item.id !== current && (
                  <button
                    type="button"
                    disabled={
                      busy || selected !== null || confirmOthers || editingLabel
                    }
                    onClick={() => setSelected(item)}
                  >
                    {t.closeOther}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {selected && (
            <div className="confirmation">
              <p>
                {t.confirmText}{" "}
                <strong>{selected.deviceLabel || t.unnamed}</strong>
                <br />
                {t.created}: {fmt(selected.createdAt)}
                <br />
                {t.activity}: {fmt(selected.lastActivityAt)}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void revoke()}
              >
                {t.confirm}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                {t.cancel}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
