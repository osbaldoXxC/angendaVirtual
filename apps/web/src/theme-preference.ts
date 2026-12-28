export type ThemePreference = "auto" | "light" | "dark";
const cookieName = "__Host-agenda-theme";

// Public display preference only. Authentication cookies stay HttpOnly.
export function readTheme(): ThemePreference {
  try {
    const pair = document.cookie
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(cookieName + "="));
    const value = pair?.slice(cookieName.length + 1);
    if (value === "light" || value === "dark") return value;
  } catch {
    // Storage may be disabled by the browser.
  }
  return "auto";
}
export function saveTheme(value: ThemePreference) {
  const choice = value === "light" || value === "dark" ? value : "";
  try {
    document.cookie =
      cookieName +
      "=" +
      choice +
      "; Path=/; Secure; SameSite=Strict; Max-Age=" +
      (choice ? 31536000 : 0);
  } catch {
    // The React preference still works for the current document.
  }
}
