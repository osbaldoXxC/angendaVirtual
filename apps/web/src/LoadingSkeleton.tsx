import type { Locale } from "./messages";

type Shape =
  "session" | "list" | "detail" | "field" | "chat" | "reply" | "event";

// When the parent already announces a localized status, only draw the placeholder.
export function LoadingSkeleton({
  shape = "list",
  locale,
}: {
  shape?: Shape;
  locale?: Locale;
}) {
  const rows =
    shape === "list" || shape === "chat" || shape === "session"
      ? 3
      : shape === "detail"
        ? 4
        : 1;
  return (
    <span
      className="av-skeleton"
      data-shape={shape}
      aria-hidden={locale ? undefined : true}
      role={locale ? "status" : undefined}
    >
      {locale && (
        <span className="av-skeleton-label">
          {locale === "es-MX" ? "Cargando…" : "Loading…"}
        </span>
      )}
      {Array.from({ length: rows }, (_, index) => (
        <span className="av-skeleton-row" aria-hidden="true" key={index}>
          <span />
          <span />
        </span>
      ))}
    </span>
  );
}
