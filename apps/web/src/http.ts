/** Private web transport: credentials stay in HttpOnly cookies; never cache bodies. */
let refreshInFlight: Promise<boolean> | null = null;

function send(path: string, options: RequestInit = {}): Promise<Response> {
  if (!path.startsWith("/api/v1/") || path.startsWith("//") || /[?#]/.test(path)) {
    throw new TypeError("Invalid API path");
  }
  return fetch(path, {
    ...options, credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { Accept: "application/json", ...(options.body ? { "Content-Type": "application/json", "X-Agenda-CSRF": "1" } : {}), ...options.headers },
  });
}

export function post(path: string, body: object): Promise<Response> {
  return send(path, { method: "POST", body: JSON.stringify(body) });
}

/** Only safe reads are retried, and refresh itself is never retried. */
export async function getWithSession(path: string): Promise<Response> {
  let response = await send(path);
  if (response.status !== 401) return response;
  if (!refreshInFlight) {
    refreshInFlight = post("/api/v1/auth/refresh", {}).then((result) => result.status === 204).finally(() => { refreshInFlight = null; });
  }
  if (!(await refreshInFlight)) return response;
  response = await send(path);
  return response;
}
