const AUTH_ROOT = "/api/v1/auth";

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
  const response = await post("/login/verify", body, signal);
  if (response.status === 204) return { status: "verified" };
  if (response.status === 401) return { status: "denied" };
  if (response.status === 409) {
    try {
      const result = await response.json();
      const uuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (
        result?.status === "selection-required" &&
        Array.isArray(result.sessions) &&
        result.sessions.length > 0 &&
        result.sessions.length <= 5 &&
        result.sessions.every(
          (session) =>
            typeof session?.id === "string" &&
            uuid.test(session.id) &&
            (session.deviceLabel === null ||
              typeof session.deviceLabel === "string") &&
            typeof session.lastActivityAt === "string" &&
            Number.isFinite(Date.parse(session.lastActivityAt)),
        ) &&
        new Set(result.sessions.map((session) => session.id.toLowerCase()))
          .size === result.sessions.length
      ) {
        return {
          status: "selection-required",
          sessions: result.sessions.map(
            ({ id, deviceLabel, lastActivityAt }) => ({
              id,
              deviceLabel,
              lastActivityAt,
            }),
          ),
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
