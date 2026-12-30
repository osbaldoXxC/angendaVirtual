// Validate the decoded representation before any domain parser sees it.
// The Unicode flag makes a valid surrogate pair one scalar (including emoji).
const loneSurrogate = /[\uD800-\uDFFF]/u;
const controls = /[\p{Cc}]/u;

function readable(value: string): boolean {
  return (
    !loneSurrogate.test(value) && !controls.test(value.replace(/[\t\n\r]/g, ""))
  );
}

export function validRouteParameters(params: Record<string, unknown>): boolean {
  return Object.values(params).every(
    (value) =>
      typeof value === "string" &&
      !loneSurrogate.test(value) &&
      !controls.test(value),
  );
}

// Walk iteratively so deeply nested input never consumes the JS call stack.
// Passwords retain their own length/normalization contract, including spaces.
export function validJsonText(body: unknown): boolean {
  const pending: unknown[] = [body];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === "string") {
      if (!readable(value)) return false;
    } else if (typeof value === "number") {
      if (!Number.isFinite(value)) return false;
    } else if (value !== null && typeof value === "object") {
      for (const [key, field] of Object.entries(value)) {
        if (loneSurrogate.test(key) || controls.test(key)) return false;
        if (value === body && key === "password" && typeof field === "string") {
          if (loneSurrogate.test(field)) return false;
        } else pending.push(field);
      }
    }
  }
  return true;
}
