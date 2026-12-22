export type RefreshStore = {
  readDevice?(): Promise<string | null>;
  writeDevice?(token: string): Promise<void>;
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  remove(): Promise<void>;
};
type Tokens = { accessToken: string; refreshToken: string };
const tokenPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/** No URLs, cookies, credentials or private payloads are persisted here. */
export function createMobileSession(origin: string, store: RefreshStore) {
  const base = new URL(origin);
  if (
    base.protocol !== "https:" ||
    base.origin !== origin ||
    base.username ||
    base.password
  )
    throw new TypeError("HTTPS API origin required");
  let accessToken: string | null = null;
  let privateAccess = false;
  let generation = 0;
  let refreshInFlight: Promise<boolean> | null = null;
  let writes = Promise.resolve();
  const locked = () => {
    generation++;
    privateAccess = false;
    accessToken = null;
  };
  const serialize = <T>(work: () => Promise<T>) => {
    const next = writes.then(work, work);
    writes = next.then(
      () => {},
      () => {},
    );
    return next;
  };
  function request(path: string, options: RequestInit = {}) {
    if (
      !path.startsWith("/api/v1/") ||
      path.startsWith("//") ||
      /[?#]/.test(path)
    )
      throw new TypeError("Invalid API path");
    return fetch(new URL(path, base).toString(), {
      ...options,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
  }
  async function deviceRequest(path: string, body: object, turn: number) {
    const enabled = !!(store.readDevice && store.writeDevice);
    const device =
      enabled && path === "/api/v1/auth/login"
        ? await store.readDevice?.().catch(() => null)
        : null;
    if (generation !== turn) throw Error("Session locked");
    const response = await request(path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: {
        ...(enabled ? { "X-Agenda-Remember": "1" } : {}),
        ...(device && tokenPattern.test(device)
          ? { "X-Agenda-Device": device }
          : {}),
      },
    });
    if (
      enabled &&
      generation === turn &&
      (response.status === 204 || response.status === 200)
    ) {
      const token = response.headers?.get("X-Agenda-Device");
      if (token && tokenPattern.test(token))
        await serialize(async () => {
          if (generation === turn) await store.writeDevice?.(token);
        }).catch(() => undefined);
    }
    return response;
  }
  async function install(tokens: Tokens, turn: number) {
    if (
      !tokenPattern.test(tokens.accessToken) ||
      !tokenPattern.test(tokens.refreshToken) ||
      generation !== turn
    )
      throw new Error("Session unavailable");
    await serialize(async () => {
      if (generation !== turn) throw new Error("Session locked");
      await store.write(tokens.refreshToken);
    });
    if (generation !== turn) throw new Error("Session locked");
    accessToken = tokens.accessToken;
  }
  async function refresh() {
    if (refreshInFlight) return refreshInFlight;
    const turn = generation;
    refreshInFlight = (async () => {
      const refreshToken = await store.read();
      if (!refreshToken || generation !== turn) return false;
      const response = await request("/api/v1/auth/refresh", {
        method: "POST",
        body: JSON.stringify({ refreshToken }),
      });
      if (response.status === 401) {
        await serialize(async () => {
          if (generation === turn) await store.remove();
        });
        return false;
      }
      if (response.status !== 200) throw new Error("Refresh unavailable");
      await install(await response.json(), turn);
      return true;
    })().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }
  async function read(path: string, body?: object) {
    if (
      body &&
      ![
        "/api/v1/appointments/list",
        "/api/v1/appointment-search/",
        "/api/v1/appointment-search/tolerant/",
        "/api/v1/appointments/civil/recurrence-preview",
      ].includes(path) &&
      !/^\/api\/v1\/civil-series-drafts\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/window$/i.test(
        path,
      )
    )
      throw new TypeError("Invalid read");
    if (!privateAccess) return null;
    const turn = generation;
    if (!accessToken && !(await refresh())) return null;
    if (generation !== turn || !accessToken) return null;
    const sendRead = () =>
      request(path, {
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    let response = await sendRead();
    if (response.status === 401 && generation === turn) {
      accessToken = null;
      if (!(await refresh()) || generation !== turn || !accessToken)
        return null;
      response = await sendRead();
    }
    if (generation !== turn) return null;
    return response;
  }
  return {
    lock: locked,
    /** Called only after the foreground device authentication succeeds. */
    async resumeAfterDeviceAuthentication() {
      const turn = generation;
      try {
        const resumed = await refresh();
        if (!resumed || generation !== turn) return false;
        privateAccess = true;
        return true;
      } catch (error) {
        if (generation !== turn) return false;
        throw error;
      }
    },
    /** Public registration routes are fixed; no bearer token or automatic retry. */
    async registerAccount(email: string) {
      return request("/api/v1/auth/register", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
    },
    async resendRegistration(email: string) {
      return request("/api/v1/auth/email/resend", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
    },
    async verifyRegistration(email: string, code: string, password: string) {
      return deviceRequest(
        "/api/v1/auth/email/verify",
        { email, code, password },
        generation,
      );
    },
    async start(email: string, password: string, selectedSessionId?: string) {
      const turn = generation;
      const response = await deviceRequest(
        "/api/v1/auth/login",
        {
          email,
          password,
          ...(selectedSessionId ? { selectedSessionId } : {}),
        },
        turn,
      );
      if (response.status === 200) {
        await install(await response.json(), turn);
        if (turn !== generation) throw Error("Session locked");
        privateAccess = true;
      }
      return response;
    },
    async verify(input: {
      challengeId: string;
      attemptToken: string;
      code: string;
      selectedSessionId?: string;
    }) {
      const turn = generation;
      const response = await deviceRequest(
        "/api/v1/auth/login/verify",
        input,
        turn,
      );
      if (response.status !== 200) return response;
      await install(await response.json(), turn);
      if (generation !== turn) throw new Error("Session locked");
      privateAccess = true;
      return response;
    },
    read,
    async loadCurrentSession(): Promise<
      | { status: "active"; id: string }
      | { status: "login" | "offline" | "error" | "stale" }
    > {
      const turn = generation;
      const fail = (status: "login" | "offline" | "error") => {
        if (turn !== generation) return { status: "stale" } as const;
        locked();
        return { status };
      };
      let response: Response | null;
      try {
        response = await read("/api/v1/auth/sessions");
      } catch {
        return fail("offline");
      }
      if (!response || response.status === 401) return fail("login");
      if (!response.ok) return fail("offline");
      try {
        const data = await response.json();
        if (turn !== generation) return { status: "stale" };
        const id = data?.currentSessionId;
        if (typeof id !== "string" || !id.trim()) return fail("error");
        return { status: "active", id };
      } catch {
        return fail("error");
      }
    },
    async write(path: string, body: object) {
      const turn = generation;
      const token = accessToken;
      if (!privateAccess || !token) return null;
      const response = await request(path, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      return generation === turn ? response : null;
    },
    async purge() {
      locked();
      await serialize(() => store.remove());
    },
    async signOut(): Promise<boolean> {
      locked();
      // Remove the local secret even if reading it fails; do not wait on the
      // network while private credentials remain in secure storage.
      const refreshToken = await serialize(async () => {
        let value: string | null = null;
        try {
          value = await store.read();
        } catch {
          /* Revocation cannot be confirmed without the token. */
        }
        await store.remove();
        return value;
      });
      if (!refreshToken || !tokenPattern.test(refreshToken)) return false;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        return (
          (
            await request("/api/v1/auth/logout", {
              method: "POST",
              body: JSON.stringify({ refreshToken }),
              signal: controller.signal,
            })
          ).status === 204
        );
      } catch {
        return false;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
