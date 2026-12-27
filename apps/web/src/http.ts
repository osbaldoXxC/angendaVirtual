/** Private web transport: credentials stay in HttpOnly cookies; never cache bodies. */
let refreshInFlight: Promise<boolean> | null = null;

function send(path: string, options: RequestInit = {}): Promise<Response> {
  if (
    !path.startsWith("/api/v1/") ||
    path.startsWith("//") ||
    /[?#]/.test(path)
  ) {
    throw new TypeError("Invalid API path");
  }
  return fetch(path, {
    ...options,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: {
      Accept: "application/json",
      ...(options.body
        ? { "Content-Type": "application/json", "X-Agenda-CSRF": "1" }
        : {}),
      ...options.headers,
    },
  });
}

export function post(path: string, body: object): Promise<Response> {
  const remember = [
    "/api/v1/auth/email/verify",
    "/api/v1/auth/login",
    "/api/v1/auth/login/verify",
  ].includes(path);
  return send(path, {
    method: "POST",
    body: JSON.stringify(body),
    ...(remember ? { headers: { "X-Agenda-Remember": "1" } } : {}),
  });
}

/** A small preference write may finish while the document reloads. */
export function postColorChange(change: object): Promise<Response> {
  return send("/api/v1/appointment-colors/update", {
    method: "POST",
    body: JSON.stringify(change),
    keepalive: true,
  });
}

/** Only safe reads are retried, and refresh itself is never retried. */
async function readWithSession(path: string, body?: object): Promise<Response> {
  const read = () => (body ? post(path, body) : send(path));
  let response = await read();
  if (response.status !== 401) return response;
  if (!refreshInFlight) {
    refreshInFlight = post("/api/v1/auth/refresh", {})
      .then((result) => result.status === 204)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  if (!(await refreshInFlight)) return response;
  response = await read();
  return response;
}

export function getWithSession(path: string): Promise<Response> {
  return readWithSession(path);
}
/** Only explicitly read-only POST routes may be retried after refresh. */
export function postReadWithSession(
  path: string,
  body: object,
): Promise<Response> {
  const fixed = [
    "/api/v1/appointment-search/",
    "/api/v1/appointment-search/tolerant/",
    "/api/v1/appointments/civil/recurrence-preview",
  ];
  const window =
    /^\/api\/v1\/civil-series-drafts\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/window$/i;
  if (!fixed.includes(path) && !window.test(path))
    throw new TypeError("Invalid read");
  return readWithSession(path, body);
}
/** Conditional private reads are never replayed after a 401. */
export function getConditionalAppointment(
  path: string,
  etag?: string,
): Promise<Response> {
  return send(path, { headers: etag ? { "If-None-Match": etag } : {} });
}
/** This POST is read-only; ordinary mutations are never retried. */
export function listAppointments(cursor?: string): Promise<Response> {
  return readWithSession("/api/v1/appointments/list", {
    limit: 25,
    ...(cursor ? { cursor } : {}),
  });
}
