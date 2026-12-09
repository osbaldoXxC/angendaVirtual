const AUTH_ROOT = "/api/v1/auth";
let refreshPending = null;
let logoutPending = null;
let refreshUncertain = false;
const sessionIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseSessions(sessions, allowEmpty = false) {
  if (
    !Array.isArray(sessions) ||
    (!allowEmpty && sessions.length === 0) ||
    sessions.length > 5 ||
    !sessions.every(
      (session) =>
        typeof session?.id === "string" &&
        sessionIdPattern.test(session.id) &&
        (session.deviceLabel === null ||
          typeof session.deviceLabel === "string") &&
        typeof session.lastActivityAt === "string" &&
        Number.isFinite(Date.parse(session.lastActivityAt)),
    ) ||
    new Set(sessions.map((session) => session.id.toLowerCase())).size !==
      sessions.length
  ) {
    return null;
  }
  return sessions.map(({ id, deviceLabel, lastActivityAt }) => ({
    id,
    deviceLabel,
    lastActivityAt,
  }));
}

// Called only after the server has issued a new authenticated session.
export function markLoginSucceeded() {
  refreshUncertain = false;
}

export function clearLocalSession() {
  refreshUncertain = true;
}

async function sessionCsrf() {
  const response = await fetch(`${AUTH_ROOT}/csrf`, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });
  if (response.status === 401) return { status: "unauthorized" };
  if (response.status !== 200) return { status: "unavailable" };
  const body = await response.json();
  if (
    typeof body?.csrfToken !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(body.csrfToken)
  ) {
    return { status: "unavailable" };
  }
  return { status: "ok", token: body.csrfToken };
}

async function sessionPost(action, csrfToken) {
  return fetch(`${AUTH_ROOT}/${action}`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "X-Agenda-CSRF": csrfToken,
    },
    body: "{}",
  });
}

function withSessionLock(action, requireLock) {
  const locks = globalThis.navigator?.locks;
  if (typeof locks?.request !== "function") {
    // Without a cross-tab lock, two tabs could replay the same refresh cookie.
    return requireLock
      ? Promise.resolve({ status: "coordination-unavailable" })
      : action();
  }
  return locks
    .request("agenda:session-lifecycle:v1", action)
    .catch(() => ({ status: "unavailable" }));
}

export function refreshSession() {
  if (refreshPending) return refreshPending;
  if (refreshUncertain) return Promise.resolve({ status: "uncertain" });
  if (logoutPending) return Promise.resolve({ status: "unavailable" });
  refreshPending = withSessionLock(async () => {
    let csrf;
    try {
      csrf = await sessionCsrf();
    } catch {
      return { status: "unavailable" };
    }
    if (csrf.status !== "ok") return { status: csrf.status };
    try {
      const response = await sessionPost("refresh", csrf.token);
      if (response.status === 204) return { status: "refreshed" };
      if (response.status === 401) return { status: "unauthorized" };
      if (response.status >= 500) {
        refreshUncertain = true;
        return { status: "uncertain" };
      }
      return { status: "unavailable" };
    } catch {
      // A lost response may follow a committed rotation. Never replay it.
      refreshUncertain = true;
      return { status: "uncertain" };
    }
  }, true).finally(() => {
    refreshPending = null;
  });
  return refreshPending;
}

export function logoutSession() {
  if (logoutPending) return logoutPending;
  logoutPending = (async () => {
    if (refreshPending) await refreshPending;
    return withSessionLock(async () => {
      try {
        const csrf = await sessionCsrf();
        if (csrf.status !== "ok") return { status: csrf.status };
        const response = await sessionPost("logout", csrf.token);
        if (response.status === 204) return { status: "logged-out" };
        if (response.status === 401) return { status: "unauthorized" };
        return { status: "unavailable" };
      } catch {
        return { status: "unavailable" };
      }
    }, false);
  })().finally(() => {
    logoutPending = null;
    refreshUncertain = true;
  });
  return logoutPending;
}

export async function listSessions() {
  try {
    const response = await fetch(`${AUTH_ROOT}/sessions`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    });
    if (response.status === 401) return { status: "unauthorized" };
    if (response.status !== 200) return { status: "unavailable" };
    const body = await response.json();
    const sessions = parseSessions(body?.sessions, true);
    return sessions ? { status: "ok", sessions } : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

export async function revokeSession(sessionId) {
  if (typeof sessionId !== "string" || !sessionIdPattern.test(sessionId))
    return { status: "invalid" };
  if (logoutPending) return { status: "unavailable" };
  if (refreshPending) await refreshPending;
  return withSessionLock(async () => {
    let csrf;
    try {
      csrf = await sessionCsrf();
    } catch {
      return { status: "unavailable" };
    }
    if (csrf.status !== "ok") return { status: csrf.status };
    try {
      const response = await fetch(`${AUTH_ROOT}/sessions/${sessionId}`, {
        method: "DELETE",
        credentials: "include",
        cache: "no-store",
        headers: { "X-Agenda-CSRF": csrf.token },
      });
      if (response.status === 401) return { status: "unauthorized" };
      if (response.status === 404) return { status: "not-found" };
      if (response.status !== 204) return { status: "unavailable" };
      // The wire response does not identify the current session. Revalidate it.
      const current = await listSessions();
      if (current.status === "unauthorized") {
        clearLocalSession();
        return { status: "actor-unavailable" };
      }
      if (current.status !== "ok") {
        clearLocalSession();
        return { status: "uncertain" };
      }
      return { status: "revoked", sessions: current.sessions };
    } catch {
      // A lost DELETE response may follow a committed revocation.
      clearLocalSession();
      return { status: "uncertain" };
    }
  }, false);
}

async function post(path, body, signal) {
  return fetch(`${AUTH_ROOT}${path}`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "X-Agenda-CSRF": "1",
    },
    body: JSON.stringify(body),
    signal,
  });
}

export async function startLogin(email, password, signal) {
  const response = await post("/login", { email, password }, signal);
  if (response.status !== 202) return { status: "unavailable" };
  const body = await response.json();
  if (
    typeof body?.challengeId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      body.challengeId,
    ) ||
    typeof body?.attemptToken !== "string" ||
    !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(body.attemptToken)
  ) {
    return { status: "unavailable" };
  }
  return {
    status: "challenge",
    proof: { challengeId: body.challengeId, attemptToken: body.attemptToken },
  };
}

export async function verifyLogin(proof, code, signal, selectedSessionId) {
  const body = { ...proof, code };
  if (selectedSessionId !== undefined)
    body.selectedSessionId = selectedSessionId;
  let response;
  try {
    response = await post("/login/verify", body, signal);
  } catch {
    // The server may have issued a session even if the response was lost.
    return { status: "uncertain" };
  }
  if (response.status === 204) return { status: "verified" };
  if (response.status === 401) return { status: "denied" };
  if (response.status >= 500) return { status: "uncertain" };
  if (response.status === 409) {
    try {
      const result = await response.json();
      const sessions = parseSessions(result?.sessions);
      if (result?.status === "selection-required" && sessions) {
        return {
          status: "selection-required",
          sessions,
        };
      }
    } catch {
      // An empty or invalid 409 body does not grant a session selection.
    }
    return { status: "session-limit" };
  }
  return { status: "unavailable" };
}

export async function resendLogin(proof, requestId, signal) {
  const response = await post("/login/resend", { ...proof, requestId }, signal);
  return { status: response.status === 202 ? "sent" : "unavailable" };
}
