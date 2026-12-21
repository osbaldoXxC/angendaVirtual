import { useState } from "react";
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
    requests: "Solicitudes",
    alerts: "Avisos",
    assistant: "Asistente",
    settings: "Configuración",
  },
  "en-US": {
    agenda: "Agenda",
    requests: "Requests",
    alerts: "Notifications",
    assistant: "Assistant",
    settings: "Settings",
  },
};
const paths = {
  agenda:
    "M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M3 9h18M9 9v12m6-12v12M3 15h18",
  requests: "M5 3h14v18H5zM8 8h8M8 12h8m-8 4h5",
  alerts: "M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0M12 2v1",
  assistant: "M10 4q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9ZM19 1v6m-3-3h6",
  settings:
    "M9 2h6l.6 2.6L18 6l2.5-.7 2 4-2 1.5v2.4l2 1.5-2 4L18 18l-2.4 1.4L15 22H9l-.6-2.6L6 18l-2.5.7-2-4 2-1.5v-2.4l-2-1.5 2-4L6 6l2.4-1.4ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  logout: "M10 3H4v18h6m-1-9h12m-5-5 5 5-5 5",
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
  locale: Locale;
  page: WorkspacePage;
  go: (page: WorkspacePage) => void;
  shared: () => void;
};
export function WorkspaceNavigation({ locale, page, go, shared }: NavProps) {
  const es = locale === "es-MX",
    [expanded, setExpanded] = useState(false);
  const personal = es ? "Agenda personal" : "Personal agenda";
  const link = (route: WorkspacePage) => (
    <button
      type="button"
      key={route}
      aria-current={route === page ? "page" : undefined}
      onClick={() => {
        setExpanded(false);
        go(route);
      }}
    >
      <Glyph name={route} />
      {names[locale][route]}
    </button>
  );
  return (
    <aside className="av-rail">
      <div className="av-identity">
        <AgendaLogo />
      </div>
      <div
        className="av-switch"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setExpanded(false);
            e.currentTarget.querySelector("button")?.focus();
          }
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false);
        }}
      >
        <span>{es ? "Espacio de trabajo" : "Workspace"}</span>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <span aria-hidden="true">◉</span>
          <span>
            {personal}
            <small>{es ? "Mi espacio" : "My space"}</small>
          </span>
          <span aria-hidden="true">⌄</span>
        </button>
        {expanded && (
          <div className="av-space-options">
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                go("agenda");
              }}
            >
              {personal}
            </button>
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                shared();
              }}
            >
              {es ? "Agenda compartida" : "Shared agenda"}
            </button>
          </div>
        )}
      </div>
      <nav aria-label={es ? "Navegación principal" : "Main navigation"}>
        {routes.slice(0, 4).map(link)}
      </nav>
      <div className="av-rail-foot">
        {link("settings")}
        <button
          className="av-account"
          type="button"
          onClick={() => go("settings")}
        >
          <b>AV</b>
          <span>
            {es ? "Mi cuenta" : "My account"}
            <small>{personal}</small>
          </span>
        </button>
      </div>
    </aside>
  );
}
export function LocationLabel({
  locale,
  page,
  configure,
}: {
  locale: Locale;
  page: WorkspacePage;
  configure: () => void;
}) {
  const es = locale === "es-MX";
  return (
    <>
      <div className="av-crumb">
        <span>{es ? "Mi espacio" : "My space"} / </span>
        {names[locale][page]}
      </div>
      <div className="av-mobile-brand">
        <span className="av-symbol" aria-hidden="true">
          <img src="/agenda-virtual.webp" alt="" />
        </span>
        <div>
          <strong>{es ? "Asistente de agenda" : "Agenda assistant"}</strong>
          <small>
            {es
              ? "Organiza citas con tus palabras"
              : "Organize appointments in your own words"}
          </small>
        </div>
        <button
          type="button"
          aria-label={names[locale].settings}
          onClick={configure}
        >
          <Glyph name="settings" />
        </button>
      </div>
    </>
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
    requests: es
      ? "Revisa los cambios que necesitan tu atención."
      : "Review changes that need your attention.",
    alerts: es
      ? "Recordatorios y novedades de tu agenda."
      : "Reminders and updates from your agenda.",
    assistant: es
      ? "Organiza citas mediante lenguaje natural."
      : "Use natural language to organize appointments.",
    settings: es
      ? "Adapta Agenda Virtual a tus preferencias."
      : "Customize Agenda Virtual to suit your preferences.",
  };
  return (
    <div className="av-heading">
      <h1>{names[locale][page]}</h1>
      <p>{captions[page]}</p>
    </div>
  );
}

export function AgendaLogo() {
  const src = "/agenda-virtual.webp";
  return (
    <span className="av-logo">
      <img src={src} alt="Agenda Virtual" width="240" height="80" />
      <span aria-hidden="true" style={{ maskImage: "url(" + src + ")" }} />
    </span>
  );
}
