import {
  createAgendaCacheKey,
  type AuthorizedAgendaScope,
} from "./agenda-keys.js";

type AgendaCacheLookup<T> =
  | { status: "hit"; value: T }
  | {
      status: "miss" | "cache-unavailable" | "denied" | "authority-unavailable";
    };

/** The authority callback must resolve the live scope from the backend. */
export async function readAgendaCache<T>(
  readAuthorizedScope: () => Promise<AuthorizedAgendaScope | null>,
  lookup: (key: string) => Promise<T | null>,
): Promise<AgendaCacheLookup<T>> {
  let scope: AuthorizedAgendaScope | null;
  try {
    scope = await readAuthorizedScope();
  } catch {
    return { status: "authority-unavailable" };
  }
  if (scope === null) return { status: "denied" };

  const key = createAgendaCacheKey(scope);
  try {
    const value = await lookup(key);
    return value === null ? { status: "miss" } : { status: "hit", value };
  } catch {
    return { status: "cache-unavailable" };
  }
}
