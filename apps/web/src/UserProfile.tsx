import { useEffect, useState, useRef, type FormEvent } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";
import { preparePortrait } from "./profile-image";
import "./profile.css";
type Profile = {
  username: string | null;
  version: number;
  photo: string | null;
};
export function UserProfile({
  locale,
  sessionId,
  onUnauthorized,
}: {
  locale: Locale;
  sessionId: string;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [saved, setSaved] = useState<Profile | null>(null);
  const [username, setUsername] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [status, setStatus] = useState<
    | "load"
    | "ready"
    | "readError"
    | "image"
    | "badImage"
    | "saving"
    | "saved"
    | "taken"
    | "stale"
    | "error"
  >("load");
  const [retry, setRetry] = useState(0);
  const [takenName, setTakenName] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const turn = useRef(0);
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  useEffect(() => {
    const id = ++turn.current;
    setTakenName(null);
    setStatus("load");
    void (async () => {
      try {
        const response = await getWithSession("/api/v1/profile/");
        if (turn.current !== id) return;
        if (response.status === 401 || response.status === 403)
          return unauthorized.current();
        if (!response.ok) throw Error();
        const data = await response.json();
        if (turn.current !== id) return;
        if (data.sessionId !== sessionId) return unauthorized.current();
        if (
          !Number.isInteger(data.version) ||
          !(data.username === null || typeof data.username === "string") ||
          !(data.photo === null || typeof data.photo === "string")
        )
          throw Error();
        setSaved(data);
        setUsername(data.username ?? "");
        setPhoto(data.photo);
        setStatus("ready");
      } catch {
        if (turn.current === id) setStatus("readError");
      }
    })();
    return () => {
      turn.current++;
    };
  }, [sessionId, retry]);
  const busy =
    status === "saving" ||
    status === "image" ||
    status === "load" ||
    status === "stale";
  const valid = /^[a-z][a-z0-9_]{2,23}$/.test(username);
  const changed =
    username !== (saved?.username ?? "") || photo !== saved?.photo;
  const taken = takenName === username;
  const canSave = !!saved && valid && changed && !busy && !taken;
  useEffect(() => {
    if (status === "taken") nameInput.current?.focus();
  }, [status]);
  async function choose(input: HTMLInputElement) {
    const selected = input.files?.[0];
    input.value = "";
    if (!selected || busy) return;
    const id = turn.current;
    setStatus("image");
    try {
      const next = await preparePortrait(selected);
      if (id !== turn.current) return;
      setPhoto(next);
      setStatus("ready");
    } catch {
      if (id === turn.current) setStatus("badImage");
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!saved || !canSave) return;
    const id = turn.current;
    setStatus("saving");
    try {
      const r = await post("/api/v1/profile/update", {
        sessionId,
        version: saved.version,
        username,
        ...(photo !== saved.photo ? { photo } : {}),
      });
      if (id !== turn.current) return;
      if (r.status === 401 || r.status === 403) return unauthorized.current();
      if (r.status === 409) {
        setTakenName(username);
        return setStatus("taken");
      }
      if (r.status === 412) return setStatus("stale");
      if (r.status !== 204) throw Error();
      setSaved({ username, photo, version: saved.version + 1 });
      setStatus("saved");
    } catch {
      if (id === turn.current) setStatus("error");
    }
  }
  const text = {
    load: es ? "Cargando perfil…" : "Loading profile…",
    ready: "",
    readError: es
      ? "No se pudo abrir tu perfil."
      : "Could not open your profile.",
    image: es ? "Preparando foto…" : "Preparing photo…",
    badImage: es
      ? "No se pudo leer la foto. Elige un JPG, PNG o WebP de hasta 8 MB."
      : "Choose a readable JPG, PNG or WebP up to 8 MB.",
    saving: es ? "Guardando…" : "Saving…",
    saved: es ? "Perfil guardado." : "Profile saved.",
    taken: es
      ? "Este usuario ya está ocupado. Prueba con otro."
      : "That username is taken. Try another.",
    stale: es
      ? "Tu perfil cambió en otra pestaña. Vuelve a cargarlo antes de editar."
      : "Your profile changed elsewhere. Reload it before editing.",
    error: es
      ? "No se pudo guardar. Inténtalo de nuevo."
      : "Could not save. Please try again.",
  };
  const hint = es
    ? "De 3 a 24 caracteres. Empieza con una letra y usa solo a–z, números o guion bajo."
    : "3–24 characters. Start with a letter and use a–z, numbers or underscores.";
  return (
    <section className="personal-profile" aria-labelledby="profile-heading">
      <h2 id="profile-heading">{es ? "Mi perfil" : "My profile"}</h2>
      <p>
        {es
          ? "Solo tus colaboradores activos ven tu usuario y tu foto."
          : "Only people with an active agenda connection can see your username and photo."}
      </p>
      {saved && status !== "readError" && (
        <form onSubmit={save}>
          <div className="profile-portrait">
            {photo ? (
              <img
                width="112"
                height="112"
                alt={es ? "Vista previa de tu foto" : "Your photo preview"}
                src={"data:image/webp;base64," + photo}
              />
            ) : (
              <span aria-hidden="true">
                {username[0]?.toUpperCase() || (
                  <svg
                    width="48"
                    height="48"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 21v-2a8 6 0 0 1 16 0v2" />
                  </svg>
                )}
              </span>
            )}
            <div>
              <div className="profile-actions">
                <input
                  hidden
                  ref={file}
                  type="file"
                  aria-label={es ? "Foto de perfil" : "Profile photo"}
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void choose(e.currentTarget)}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => file.current?.click()}
                >
                  <svg
                    aria-hidden="true"
                    width="21"
                    height="21"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                  >
                    <path d="M3 6h4l2-3h6l2 3h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z" />
                    <circle cx="12" cy="13" r="4" />
                  </svg>
                  {photo
                    ? es
                      ? "Cambiar foto"
                      : "Change photo"
                    : es
                      ? "Subir foto"
                      : "Upload photo"}
                </button>
                {photo && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPhoto(null);
                      setStatus("ready");
                    }}
                  >
                    {es ? "Quitar foto" : "Remove photo"}
                  </button>
                )}
              </div>
              <small>
                {es
                  ? "JPG, PNG o WebP · Hasta 8 MB · Recorte centrado"
                  : "JPG, PNG or WebP · Up to 8 MB · Center crop"}
              </small>
            </div>
          </div>
          <label htmlFor="profile-name">
            {es ? "Nombre de usuario" : "Username"}
          </label>
          <div className="profile-name">
            <span aria-hidden="true">@</span>
            <input
              id="profile-name"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="ana_lopez"
              required
              ref={nameInput}
              value={username}
              disabled={busy}
              aria-describedby="name-hint"
              aria-invalid={(!!username && !valid) || taken}
              onChange={(e) => {
                const next = e.target.value.replace(/^@/, "").toLowerCase();
                if (next !== username) setTakenName(null);
                setUsername(next);
                setStatus("ready");
              }}
            />
          </div>
          <small id="name-hint" aria-live="polite">
            {username.length > 24
              ? es
                ? "El nombre supera los 24 caracteres. Acórtalo para guardar."
                : "Shorten the username to 24 characters or fewer."
              : taken && status !== "taken"
                ? text.taken
                : hint}
          </small>
          <div className="profile-actions">
            <button className="primary" type="submit" disabled={!canSave}>
              {es ? "Guardar cambios" : "Save changes"}
            </button>
            {changed && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setUsername(saved.username ?? "");
                  setPhoto(saved.photo);
                  setStatus("ready");
                }}
              >
                {es ? "Descartar" : "Discard"}
              </button>
            )}
          </div>
        </form>
      )}
      {text[status] && (
        <p
          role={
            ["badImage", "taken", "stale", "error", "readError"].includes(
              status,
            )
              ? "alert"
              : "status"
          }
        >
          {text[status]}
        </p>
      )}
      {(status === "stale" || status === "readError") && (
        <button type="button" onClick={() => setRetry((n) => n + 1)}>
          {es ? "Recargar perfil" : "Reload profile"}
        </button>
      )}
    </section>
  );
}
