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
