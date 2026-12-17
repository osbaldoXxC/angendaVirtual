import {
  createAgendaCacheKey,
  type AuthorizedAgendaScope,
} from "./agenda-keys.js";

type AgendaCacheLookup<T> =
  | { status: "hit"; value: T }
  | {
      status: "miss" | "cache-unavailable" | "denied" | "authority-unavailable";
    };

/** Resolve the live backend scope on every call, including after a cache hit. */
export async function readAgendaCache<T>(
  readAuthorizedScope: () => Promise<AuthorizedAgendaScope | null>,
  lookup: (key: string) => Promise<T | null>,
): Promise<AgendaCacheLookup<T>> {
  let key: string;
  try {
    const scope = await readAuthorizedScope();
    if (scope === null) return { status: "denied" };
    key = createAgendaCacheKey(scope);
  } catch {
    return { status: "authority-unavailable" };
  }

  let value: T | null;
  try {
    value = await lookup(key);
  } catch {
    return { status: "cache-unavailable" };
  }
  if (value === null) return { status: "miss" };

  // The asynchronous lookup can outlive the session or the data revision.
  try {
    const current = await readAuthorizedScope();
    if (current === null) return { status: "denied" };
    if (createAgendaCacheKey(current) !== key) return { status: "miss" };
    return { status: "hit", value };
  } catch {
    return { status: "authority-unavailable" };
  }
}

type AuthorizedSnapshot = Readonly<{
  scope: AuthorizedAgendaScope;
  value: string;
}>;

/** Share only an in-flight lookup of immutable bytes. Each caller supplies
 * its own live authority and its own authorized, consistent SQL snapshot.
 * A miss after a scope change requires the caller to restart the request. */
export function createAgendaReader(
  lookup: (key: string) => Promise<string | null>,
) {
  const pending = new Map<string, Promise<string | null>>();
  function sharedLookup(key: string) {
    const active = pending.get(key);
    if (active) return active;
    const read = lookup(key).finally(() => {
      pending.delete(key);
    });
    pending.set(key, read);
    return read;
  }
  return async function read(
    authorize: () => Promise<AuthorizedAgendaScope | null>,
    loadAuthorized: () => Promise<AuthorizedSnapshot | null>,
  ): Promise<AgendaCacheLookup<string> | { status: "fresh"; value: string }> {
    let initialKey: string | undefined;
    const result = await readAgendaCache(authorize, (key) => {
      initialKey = key;
      return sharedLookup(key);
    });
    if (result.status !== "miss" && result.status !== "cache-unavailable")
      return result;
    try {
      const current = await authorize();
      if (!current) return { status: "denied" };
      if (createAgendaCacheKey(current) !== initialKey)
        return { status: "miss" };
      const snapshot = await loadAuthorized();
      if (!snapshot) return { status: "denied" };
      const latest = await authorize();
      if (!latest) return { status: "denied" };
      if (
        createAgendaCacheKey(snapshot.scope) !== initialKey ||
        createAgendaCacheKey(latest) !== initialKey
      )
        return { status: "miss" };
      return { status: "fresh", value: snapshot.value };
    } catch {
      return { status: "authority-unavailable" };
    }
  };
}
