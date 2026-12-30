import { useEffect } from "react";
import { getWithSession } from "./http";
import { images } from "./brand-assets";
import type { Locale } from "./messages";

export const routes = [
  "agenda",
  "requests",
  "alerts",
  "assistant",
  "settings",
] as const;
export type WorkspacePage = (typeof routes)[number];
const sections: Record<WorkspacePage, string> = {
  agenda: "agenda",
  requests: "solicitudes",
  alerts: "avisos",
  assistant: "asistente",
  settings: "configuracion",
};

export function currentSection(): WorkspacePage {
  if (typeof window === "undefined" || !window.location) return "agenda";
  const slug = new URLSearchParams(window.location.search).get("seccion");
  return routes.find((page) => sections[page] === slug) ?? "agenda";
}

export function navigateSection(page: WorkspacePage, replace = false) {
  if (
    typeof window === "undefined" ||
    !window.location ||
    !/^https?:$/.test(window.location.protocol)
  )
    return;
  const url = new URL(window.location.href);
  if (currentSection() === page && !replace) return;
  url.hash = "";
  url.searchParams.set("seccion", sections[page]);
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
}

const names = {
  "es-MX": {
    agenda: "Agenda",
    requests: "Equipo",
    alerts: "Avisos",
    assistant: "Ari",
    settings: "Configuración",
  },
  "en-US": {
    agenda: "Agenda",
    requests: "Team",
    alerts: "Notifications",
    assistant: "Ari",
    settings: "Settings",
  },
};
const paths = {
  agenda:
    "M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M3 9h18M9 9v12m6-12v12M3 15h18",
  requests:
    "M2 21v-2a6 6 0 0 1 12 0v2M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 4a4 4 0 0 1 0 7m1 3q5 1 5 7",
  search: "M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0m-2 6 6 6",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 5v2",
  moon: "M21 14A9.5 9.5 0 0 1 10 3 9.5 9.5 0 1 0 21 14Z",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
  left: "m15 6-6 6 6 6",
  right: "m9 6 6 6-6 6",
  plus: "M12 4v16M4 12h16",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6",
  stop: "M6 6h12v12H6z",
  alerts: "M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0M12 2v1",
  assistant: "M10 4q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9ZM19 1v6m-3-3h6",
  settings:
    "M9 2h6l.6 2.6L18 6l2.5-.7 2 4-2 1.5v2.4l2 1.5-2 4L18 18l-2.4 1.4L15 22H9l-.6-2.6L6 18l-2.5.7-2-4 2-1.5v-2.4l-2-1.5 2-4L6 6l2.4-1.4ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  logout: "M10 3H4v18h6m-1-9h12m-5-5 5 5-5 5",
  retry: "M21 4v6h-6M21 10a9 9 0 1 0 0 5",
  back: "M21 12H3m8-8-8 8 8 8",
  language: "M2 12h20M12 2a10 10 0 1 0 .01 0M12 2q-9 10 0 20 9-10 0-20",
  theme: "M12 2a10 10 0 1 0 .01 0M12 2v20M15 4v16m3-14v12",
};
export function Glyph({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="19"
      height="19"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
type NavProps = {
  unread?: number;
  readIds?: Set<string>;
  onCount?(count: number): void;
  onUnauthorized?(): void;
  night?: boolean;
  toggleNight?: () => void;
  locale: Locale;
  page: WorkspacePage;
  go: (page: WorkspacePage) => void;
};
export function WorkspaceNavigation({
  locale,
  page,
  go,
  night,
  toggleNight,
  unread = 0,
  readIds,
  onCount,
  onUnauthorized,
}: NavProps) {
  const es = locale === "es-MX";
  const inboxOpen = page === "alerts";
  useEffect(() => {
    if (inboxOpen || !readIds || !onCount) return;
    let live = true;
    async function update() {
      const ids = new Set<string>();
      const cursors = new Set<string>();
      let path = "/api/v1/notifications/";
      while (live) {
        const response = await getWithSession(path);
        if (!live) return;
        if (response.status === 401) {
          onUnauthorized?.();
          return;
        }
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!live) return;
        if (!Array.isArray(data.items)) throw Error();
        for (const row of data.items) {
          if (typeof row?.id !== "string") throw Error();
          if (!readIds?.has(row.id)) ids.add(row.id);
        }
        if (data.nextCursor === null) {
          onCount?.(ids.size);
          return;
        }
        if (
          typeof data.nextCursor !== "string" ||
          !/^[a-f0-9-]{36}$/i.test(data.nextCursor) ||
          cursors.has(data.nextCursor)
        )
          throw Error();
        cursors.add(data.nextCursor);
        path = "/api/v1/notifications/page/" + data.nextCursor;
      }
    }
    void update().catch(() => {
      if (live) onCount(0);
    });
    return () => {
      live = false;
    };
  }, [inboxOpen, readIds, onCount]);
  const link = (route: WorkspacePage) => (
    <button
      type="button"
      key={route}
      aria-label={names[locale][route]}
      aria-description={
        route === "alerts" && unread
          ? unread + (es ? " sin leer" : " unread")
          : undefined
      }
      aria-current={route === page ? "page" : undefined}
      onClick={() => go(route)}
    >
      <Glyph name={route} />
      {(route === "settings" && es) || (route === "alerts" && !es) ? (
        <>
          <span className="av-long-name">{names[locale][route]}</span>
          <span
            aria-hidden="true"
            className="av-short-name"
            data-label={es ? "Ajustes" : "Alerts"}
          />
        </>
      ) : (
        <span>{names[locale][route]}</span>
      )}
      {route === "alerts" && unread > 0 && (
        <b className="av-unread-count" aria-hidden="true">
          {unread > 99 ? "99+" : unread}
        </b>
      )}
    </button>
  );
  return (
    <aside className="av-rail">
      <div className="av-identity">
        <AgendaLogo />
      </div>
      <nav aria-label={es ? "Navegación principal" : "Main navigation"}>
        {routes.map(link)}
      </nav>
      {toggleNight && (
        <button
          className="av-theme-switch"
          role="switch"
          type="button"
          aria-checked={night}
          onClick={toggleNight}
          aria-label={es ? "Modo oscuro" : "Dark mode"}
        >
          <Glyph name="moon" />
          <span>{es ? "Modo oscuro" : "Dark mode"}</span>
          <i aria-hidden="true" />
        </button>
      )}
    </aside>
  );
}
export function PageHeading({
  locale,
  page,
}: {
  locale: Locale;
  page: WorkspacePage;
}) {
  const es = locale === "es-MX";
  const captions = {
    agenda: "",
    requests: "",
    alerts: "",
    assistant: "",
    settings: es
      ? "Adapta Agenda Virtual a tus preferencias."
      : "Customize Agenda Virtual to suit your preferences.",
  };
  return (
    <div className="av-heading">
      <div className="av-page-title">
        <h1>
          <Glyph name={page} />
          {names[locale][page]}
        </h1>
      </div>
      {captions[page] && <p>{captions[page]}</p>}
    </div>
  );
}

export function AgendaLogo() {
  return (
    <span className="av-logo">
      <img src={images.mark} alt="Agenda Virtual" width="80" height="80" />
      <span
        aria-hidden="true"
        style={{ maskImage: "url(" + images.logo + ")" }}
      />
    </span>
  );
}
