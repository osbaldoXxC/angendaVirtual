/** RAM-only revalidation coordinator. The transport is a trusted integration boundary. */
export function createRevalidatedCache({ request, maxEntries }) {
  if (
    typeof request !== "function" ||
    !Number.isSafeInteger(maxEntries) ||
    maxEntries < 1
  ) {
    throw new TypeError("A transport and positive entry limit are required");
  }
  const entries = new Map();
  const active = new Map();
  let generation = 0;
  const dimensions = [
    "sessionId",
    "actorId",
    "ownerId",
    "representation",
    "parameters",
  ];

  function keyFor(scope) {
    const values = dimensions.map((field) => scope?.[field]);
    if (
      values.some((value) => typeof value !== "string" || value.length === 0)
    ) {
      throw new TypeError("Incomplete cache scope");
    }
    return JSON.stringify(values);
  }

  function clear() {
    generation++;
    entries.clear();
    for (const controller of active.values()) controller.abort();
    active.clear();
  }

  function invalidate(scope) {
    const key = keyFor(scope);
    entries.delete(key);
    active.get(key)?.abort();
    active.delete(key);
  }

  async function read(scope) {
    const key = keyFor(scope);
    const context = Object.freeze(
      Object.fromEntries(dimensions.map((name) => [name, scope[name]])),
    );
    // A newer read supersedes an older one, even if its transport ignores abort.
    active.get(key)?.abort();
    const controller = new AbortController();
    active.set(key, controller);
    const epoch = generation;
    const current = () =>
      generation === epoch &&
      !controller.signal.aborted &&
      active.get(key) === controller;
    const ensureCurrent = () => {
      if (!current()) throw new Error("Cache context changed");
    };
    try {
      let snapshot = entries.get(key);
      let response = await request({
        scope: context,
        etag: snapshot?.etag,
        signal: controller.signal,
      });
      ensureCurrent();
      // A 304 without a usable matching snapshot must be retried unconditionally once.
      if (response?.status === 304 && !snapshot) {
        response = await request({
          scope: context,
          etag: undefined,
          signal: controller.signal,
        });
        ensureCurrent();
      }
      if (
        response?.status === 304 &&
        snapshot &&
        response.etag === snapshot.etag &&
        response.body === undefined
      ) {
        return structuredClone(snapshot.body);
      }
      if (
        response?.status !== 200 ||
        typeof response.etag !== "string" ||
        !response.etag ||
        response.body === undefined
      ) {
        throw new Error("Response cannot be safely revalidated");
      }
      const body = structuredClone(response.body);
      ensureCurrent();
      entries.delete(key);
      entries.set(key, { etag: response.etag, body });
      while (entries.size > maxEntries)
        entries.delete(entries.keys().next().value);
      return structuredClone(body);
    } catch (error) {
      // An obsolete request must not erase a newer request's snapshot.
      if (current()) entries.delete(key);
      throw error;
    } finally {
      if (active.get(key) === controller) active.delete(key);
    }
  }
  return Object.freeze({ read, invalidate, clear });
}
