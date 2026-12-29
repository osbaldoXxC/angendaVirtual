import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Summary = {
  id: string;
  revision: number;
  title: string | null;
  lastUsed: string;
};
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
  function validate(response: Response, turn: number) {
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
  }
  async function read(path: string, turn: number) {
    const response = await getWithSession(path);
    validate(response, turn);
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
  const writing = useRef(false);
  async function change(
    item: Summary,
    title: string | null,
    clear: () => void,
  ) {
    if (writing.current || loading || !list.some((c) => c.id === item.id))
      return "failed";
    writing.current = true;
    const turn = ++generation.current;
    try {
      const conversationId = item.id;
      const response =
        title === null
          ? await post(root + "delete", {
              scope: "conversation",
              conversationId,
            })
          : await post(root + "rename", {
              ownerId: owner.current,
              conversationId,
              revision: item.revision,
              title,
            });
      validate(response, turn);
      if (response.status === 409 || response.status === 404) {
        if (response.status === 404 && active === item.id) {
          setMessages([]);
          setActive(null);
          remember(null);
          clear();
        }
        await index(turn);
        return "conflict";
      }
      if (title === null) {
        if (response.status !== 204) throw Error();
        setList((rows) => rows.filter((c) => c.id !== conversationId));
        if (active === conversationId) {
          setMessages([]);
          setActive(null);
          remember(null);
          clear();
        }
      } else {
        if (response.status !== 200) throw Error();
        const { revision } = await response.json();
        if (turn !== generation.current || !Number.isSafeInteger(revision))
          throw Error();
        setList((rows) =>
          rows.map((c) =>
            c.id === conversationId ? { ...c, title, revision } : c,
          ),
        );
      }
      setError(null);
      return "ok";
    } catch {
      return "failed";
    } finally {
      writing.current = false;
    }
  }
  return { list, messages, active, loading, error, open, recorded, change };
}

type History = ReturnType<typeof useChatHistory>;

export function ChatHistory({
  history,
  locale,
  busy,
  clear,
}: {
  history: History;
  locale: Locale;
  busy: boolean;
  clear: () => void;
}) {
  const es = locale === "es-MX";
  const [expanded, expand] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ item: Summary; remove: boolean } | null>(
    null,
  );
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const newChat = useRef<HTMLButtonElement>(null);
  const disabled = busy || history.loading || saving;
  const label = (item: Summary) =>
    item.title ?? (es ? "Conversación" : "Conversation");
  function choose(id: string | null) {
    setMenu(null);
    expand(false);
    if (!id || id !== history.active) void history.open(id, clear);
  }
  function start(item: Summary, remove: boolean) {
    setMenu(null);
    setIssue("");
    setEdit({ item, remove });
    setName(label(item));
  }
  useEffect(() => {
    if (!edit) return;
    dialog.current?.showModal();
    if (!edit.remove) {
      input.current?.focus();
      input.current?.select();
    }
  }, [edit]);
  function close() {
    dialog.current?.close();
    setEdit(null);
    window.requestAnimationFrame(() => {
      const previous = trigger.current;
      if (previous?.isConnected) previous.focus();
      else newChat.current?.focus();
    });
  }
  async function save() {
    if (!edit || disabled || (!edit.remove && !name.trim())) return;
    setSaving(true);
    const result = await history.change(
      edit.item,
      edit.remove ? null : name.trim(),
      clear,
    );
    setSaving(false);
    if (result === "ok") close();
    else
      setIssue(
        result === "conflict"
          ? es
            ? "El chat cambió. Cierra y vuelve a abrir sus opciones."
            : "The chat changed. Close and reopen its options."
          : es
            ? "No se pudo confirmar el cambio. Vuelve a intentarlo."
            : "Could not confirm the change. Try again.",
      );
  }
  return (
    <aside
      className="chat-history"
      aria-label={es ? "Historial de chats" : "Chat history"}
      data-expanded={expanded}
    >
      <div className="chat-tools">
        <button
          className="chat-toggle"
          type="button"
          aria-expanded={expanded}
          aria-controls="chat-recents"
          aria-label={es ? "Historial de chats" : "Chat history"}
          onClick={() => {
            expand(!expanded);
            setMenu(null);
          }}
        >
          ☰
        </button>
        <select
          aria-label={es ? "Cambiar de chat" : "Switch chat"}
          disabled={disabled}
          value={history.active ?? ""}
          onChange={(event) => choose(event.target.value || null)}
        >
          <option value="">{es ? "Nuevo chat" : "New chat"}</option>
          {history.list.map((c) => (
            <option key={c.id} value={c.id}>
              {label(c)} ·{" "}
              {new Date(c.lastUsed).toLocaleString(locale, {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </option>
          ))}
        </select>
        <button
          ref={newChat}
          type="button"
          className="chat-new"
          disabled={disabled}
          onClick={() => choose(null)}
        >
          {es ? "+ Nuevo chat" : "+ New chat"}
        </button>
      </div>
      <div id="chat-recents" className="chat-recents">
        <h2>{es ? "Tus chats" : "Your chats"}</h2>
        {history.loading && <LoadingSkeleton shape="list" />}
        {!history.loading && !history.list.length && (
          <p>
            {es
              ? "Tus conversaciones aparecerán aquí."
              : "Your conversations will appear here."}
          </p>
        )}
        <ul>
          {history.list.map((item) => (
            <li
              key={item.id}
              data-selected={item.id === history.active}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget))
                  setMenu((current) => (current === item.id ? null : current));
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && menu === item.id) {
                  setMenu(null);
                  trigger.current?.focus();
                }
              }}
            >
              <button
                type="button"
                className="chat-item"
                disabled={disabled}
                aria-current={item.id === history.active ? "true" : undefined}
                title={label(item)}
                onClick={() => choose(item.id)}
              >
                <span>{label(item)}</span>
                <time dateTime={item.lastUsed}>
                  {new Date(item.lastUsed).toLocaleString(locale, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </time>
              </button>
              <button
                type="button"
                className="chat-more"
                disabled={disabled}
                aria-label={
                  (es ? "Opciones de " : "Options for ") + label(item)
                }
                aria-expanded={menu === item.id}
                onClick={(e) => {
                  trigger.current = e.currentTarget;
                  setMenu(menu === item.id ? null : item.id);
                }}
              >
                •••
              </button>
              {menu === item.id && (
                <div className="chat-item-actions">
                  <button type="button" onClick={() => start(item, false)}>
                    {es ? "Renombrar" : "Rename"}
                  </button>
                  <button
                    type="button"
                    className="chat-danger"
                    onClick={() => start(item, true)}
                  >
                    {es ? "Eliminar" : "Delete"}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="chat-dialog-title"
        className="chat-dialog"
        onCancel={(e) => {
          e.preventDefault();
          if (!saving) close();
        }}
      >
        {edit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <h2 id="chat-dialog-title">
              {edit.remove
                ? es
                  ? "¿Eliminar chat?"
                  : "Delete chat?"
                : es
                  ? "Renombrar chat"
                  : "Rename chat"}
            </h2>
            {edit.remove ? (
              <p>
                {es
                  ? "Se eliminarán todos los mensajes de "
                  : "All messages will be deleted from "}
                <strong>«{label(edit.item)}»</strong>
                {es
                  ? ". Esta acción no se puede deshacer. Las citas no cambiarán."
                  : ". This cannot be undone. Appointments will not change."}
              </p>
            ) : (
              <label>
                {es ? "Nombre del chat" : "Chat name"}
                <input
                  required
                  ref={input}
                  disabled={saving}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            {issue && <p role="alert">{issue}</p>}
            <div>
              <button type="button" disabled={saving} onClick={close}>
                {es ? "Cancelar" : "Cancel"}
              </button>
              <button
                type="submit"
                className={edit.remove ? "chat-delete" : "primary"}
                disabled={disabled || (!edit.remove && !name.trim())}
              >
                {edit.remove
                  ? es
                    ? "Eliminar chat"
                    : "Delete chat"
                  : es
                    ? "Guardar"
                    : "Save"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </aside>
  );
}

export function ChatTranscript({
  history,
  locale,
}: {
  history: History;
  locale: Locale;
}) {
  const es = locale === "es-MX";
  return (
    <>
      {history.loading && (
        <p role="status">
          <LoadingSkeleton shape="chat" />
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
