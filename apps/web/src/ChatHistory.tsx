import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Summary = { id: string; title: string | null; lastUsed: string };
type Message = { id: string; role: "user" | "assistant"; content: string };
const root = "/api/v1/ml/history/";
function selected() {
  const hash = window.location.hash.slice(6);
  return window.location.hash.startsWith("#chat=") &&
    (uuid.test(hash) || hash === "new")
    ? hash
    : null;
}
function remember(id: string | null) {
  if (
    new URLSearchParams(window.location.search).get("seccion") !== "asistente"
  )
    return;
  const url = new URL(window.location.href);
  url.hash = id ? "chat=" + id : "chat=new";
  window.history.replaceState(window.history.state, "", url);
}

export function useChatHistory(
  enabled: boolean,
  session: string,
  expire: () => void,
) {
  const [list, setList] = useState<Summary[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<"load" | "save" | null>(null);
  const generation = useRef(0);
  const owner = useRef("");
  const expired = useRef(expire);
  expired.current = expire;
  async function read(path: string, turn: number) {
    const response = await getWithSession(path);
    if (turn !== generation.current) throw Error();
    if (response.status === 401) {
      generation.current++;
      setMessages([]);
      setList([]);
      setActive(null);
      setError(null);
      expired.current();
      throw Error();
    }
    if (!response.ok) throw Error();
    return response.json();
  }
  async function index(turn: number) {
    const data = await read(root + "recent/" + owner.current, turn);
    if (!Array.isArray(data.conversations)) throw Error();
    const entries: Summary[] = data.conversations.slice(0, 10);
    if (
      !entries.every(
        (c) =>
          c &&
          uuid.test(c.id) &&
          (c.title === null || typeof c.title === "string") &&
          Number.isFinite(Date.parse(c.lastUsed)),
      )
    )
      throw Error();
    if (turn === generation.current) setList(entries);
    return entries;
  }
  async function show(id: string | null, turn: number) {
    const rows: Message[] = id
      ? (await read(root + owner.current + "/" + id, turn)).messages
      : [];
    if (
      !Array.isArray(rows) ||
      !rows.every(
        (m) =>
          m &&
          uuid.test(m.id) &&
          ["user", "assistant"].includes(m.role) &&
          typeof m.content === "string",
      )
    )
      throw Error();
    if (turn !== generation.current) return;
    setActive(id);
    setMessages(rows);
    setError(null);
  }
  useEffect(() => {
    if (!enabled) return;
    const turn = ++generation.current;
    setLoading(true);
    setList([]);
    setMessages([]);
    setActive(null);
    void (async () => {
      const data = await read("/api/v1/appointments/mine", turn);
      if (turn !== generation.current || !uuid.test(data.ownerId))
        throw Error();
      owner.current = data.ownerId;
      const entries = await index(turn);
      if (turn !== generation.current) return;
      const requested = selected();
      await show(
        requested === "new"
          ? null
          : (entries.find((c) => c.id === requested)?.id ??
              entries[0]?.id ??
              null),
        turn,
      );
    })()
      .catch(() => {
        if (turn === generation.current) setError("load");
      })
      .finally(() => {
        if (turn === generation.current) setLoading(false);
      });
    return () => {
      generation.current++;
      owner.current = "";
    };
  }, [enabled, session]);
  async function open(id: string | null, clear: () => void) {
    if (loading || (id && !list.some((c) => c.id === id))) return;
    const turn = ++generation.current;
    setLoading(true);
    try {
      await show(id, turn);
      if (turn === generation.current) {
        clear();
        remember(id);
      }
    } catch {
      if (turn === generation.current) setError("load");
    } finally {
      if (turn === generation.current) setLoading(false);
    }
  }
  function recorded(id: unknown) {
    if (typeof id !== "string" || !uuid.test(id)) {
      setError("save");
      return;
    }
    setActive(id);
    setError(null);
    remember(id);
    const turn = ++generation.current;
    void index(turn).catch(() => {
      if (turn === generation.current) setError("load");
    });
  }
  return { list, messages, active, loading, error, open, recorded };
}

export function ChatHistory({
  history,
  locale,
  busy,
  clear,
}: {
  history: ReturnType<typeof useChatHistory>;
  locale: Locale;
  busy: boolean;
  clear: () => void;
}) {
  const es = locale === "es-MX";
  const disabled = busy || history.loading;
  return (
    <>
      <div className="chat-history">
        <label>
          {es ? "Historial" : "History"}
          <select
            disabled={disabled}
            value={history.active ?? ""}
            onChange={(event) =>
              void history.open(event.target.value || null, clear)
            }
          >
            <option value="">{es ? "Nuevo chat" : "New chat"}</option>
            {history.list.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title ?? (es ? "Conversación" : "Conversation")} ·{" "}
                {new Date(c.lastUsed).toLocaleString(locale, {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void history.open(null, clear)}
        >
          {es ? "+ Nuevo chat" : "+ New chat"}
        </button>
      </div>
      {history.loading && (
        <p role="status">
          {es ? "Cargando conversación…" : "Loading conversation…"}
        </p>
      )}
      {history.error && (
        <p role="status">
          {history.error === "save"
            ? es
              ? "No se pudo guardar este mensaje en el historial."
              : "Could not save this message to history."
            : es
              ? "No se pudo cargar el historial."
              : "Could not load history."}
        </p>
      )}
      {history.messages.length > 0 && (
        <section
          className="chat-archive"
          aria-label={es ? "Mensajes anteriores" : "Previous messages"}
        >
          {history.messages.map((m) => (
            <p
              key={m.id}
              className={
                m.role === "user" ? "assistant-user-message" : "assistant-reply"
              }
            >
              {m.content}
            </p>
          ))}
        </section>
      )}
    </>
  );
}
