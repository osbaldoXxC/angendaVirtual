// A cache belongs to one mounted, authenticated agenda and never outlives it.
export function createAgendaReadCache() {
  const entries = new Map();
  const requests = new Set();
  let generation = 0;

  function clear() {
    generation += 1;
    entries.clear();
    for (const request of requests) request.abort();
    requests.clear();
  }

  async function get(path, allowRetry = true) {
    const current = generation;
    const entry = entries.get(path);
    const controller = new AbortController();
    requests.add(controller);
    try {
      const response = await fetch(path, {
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
        headers: entry ? { "If-None-Match": entry.etag } : {},
      });
      if (current !== generation) throw new Error("cancelled");
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        clear();
        return response;
      }
      if (response.status === 304) {
        if (!entry || entries.get(path) !== entry || response.headers.get("ETag") !== entry.etag) {
          entries.delete(path);
          if (allowRetry && current === generation) return await get(path, false);
          throw new Error("invalid revalidation");
        }
        return new Response(JSON.stringify(entry.body), { status: 200, headers: response.headers });
      }
      if (response.status !== 200) {
        entries.delete(path);
        return response;
      }
      const etag = response.headers.get("ETag");
      if (!etag) {
        entries.delete(path);
        return response;
      }
      const body = await response.clone().json();
      if (current !== generation) throw new Error("cancelled");
      entries.delete(path);
      entries.set(path, { etag, body });
      if (entries.size > 32) entries.delete(entries.keys().next().value);
      return response;
    } finally {
      requests.delete(controller);
    }
  }

  return { clear, get };
}
