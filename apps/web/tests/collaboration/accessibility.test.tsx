import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { expect, it } from "vitest";

const webRoot = fileURLToPath(new URL("../../", import.meta.url));
const expectedSha256 =
  "29348999450cdf2849a8e70b7912fc2da85a849da39c0d0d5394f51d4a9ed95c";
const axePath = process.env.AGENDA_W02_AXE_SCRIPT;

it.runIf(Boolean(axePath))(
  "audits synthetic inbox, acknowledgment and preferences regions in Edge",
  async () => {
    const axe = await readFile(axePath!);
    expect(createHash("sha256").update(axe).digest("hex")).toBe(expectedSha256);
    const result = await build({
      absWorkingDir: webRoot,
      bundle: true,
      write: false,
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
      stdin: {
        resolveDir: webRoot,
        loader: "tsx",
        contents: `
          import { createRoot } from "react-dom/client";
          import { NotificationInbox } from "./src/NotificationInbox";
          import { SharedAcknowledge } from "./src/SharedAcknowledge";
          import { ReminderPreferences } from "./src/ReminderPreferences";
          const locale = new URLSearchParams(location.search).get("locale") === "es-MX" ? "es-MX" : "en-US";
          const noop = () => {};
          createRoot(document.getElementById("root")).render(<main>
            <div id="inbox"><NotificationInbox locale={locale} onUnauthorized={noop} /></div>
            <div id="ack"><SharedAcknowledge locale={locale} assignmentId="fixture" revision={1}
              onUnauthorized={noop} onScopeLost={noop} onPendingChange={noop} onAcknowledged={noop} /></div>
            <div id="preferences"><ReminderPreferences locale={locale} onUnauthorized={noop} /></div>
          </main>);
        `,
      },
    });
    const browser = await chromium.launch({
      channel: "msedge",
      headless: true,
    });
    try {
      for (const locale of ["es-MX", "en-US"]) {
        const page = await browser.newPage();
        try {
          await page.route(
            "https://w02-accessibility.test/**",
            async (route) => {
              const path = new URL(route.request().url()).pathname;
              if (path === "/")
                return route.fulfill({
                  contentType: "text/html",
                  body:
                    '<html lang="' +
                    (locale === "es-MX" ? "es" : "en") +
                    '"><title>Fixture</title><div id="root"></div><script src="/fixture.js"></script></html>',
                });
              if (path === "/fixture.js")
                return route.fulfill({
                  contentType: "text/javascript",
                  body: result.outputFiles[0]!.text,
                });
              if (path === "/api/v1/notifications/")
                return route.fulfill({ json: { items: [], nextCursor: null } });
              if (path === "/api/v1/reminder-preferences/")
                return route.fulfill({ json: { offsetsMs: [60000] } });
              return route.fulfill({ status: 404 });
            },
          );
          await page.goto("https://w02-accessibility.test/?locale=" + locale);
          await page.addScriptTag({ content: axe.toString("utf8") });
          await page
            .getByRole("region", {
              name: locale === "es-MX" ? "Buzón" : "Inbox",
            })
            .getByRole("button", {
              name: locale === "es-MX" ? "Actualizar" : "Refresh",
            })
            .press("Enter");
          await page
            .getByText(
              locale === "es-MX"
                ? "No hay notificaciones."
                : "No notifications.",
            )
            .waitFor();
          await page
            .getByRole("button", {
              name:
                locale === "es-MX"
                  ? "Acusar asignación"
                  : "Acknowledge assignment",
            })
            .press("Enter");
          await page
            .getByRole("button", {
              name:
                locale === "es-MX" ? "Cargar preferencias" : "Load preferences",
            })
            .press("Enter");
          await page
            .getByLabel(
              locale === "es-MX"
                ? "Intervalos en milisegundos"
                : "Offsets in milliseconds",
            )
            .waitFor();
          for (const region of ["#inbox", "#ack", "#preferences"]) {
            const audit = await page.evaluate(async (selector) => {
              const runtime = (
                window as unknown as {
                  axe: {
                    run(
                      selector: string,
                      options: object,
                    ): Promise<{
                      violations: unknown[];
                      incomplete: unknown[];
                    }>;
                  };
                }
              ).axe;
              return runtime.run(selector, {
                runOnly: {
                  type: "tag",
                  values: [
                    "wcag2a",
                    "wcag2aa",
                    "wcag21a",
                    "wcag21aa",
                    "wcag22aa",
                  ],
                },
              });
            }, region);
            expect(
              audit.violations,
              locale + " " + region + " violations",
            ).toEqual([]);
            expect(
              audit.incomplete,
              locale + " " + region + " incomplete",
            ).toEqual([]);
          }
        } finally {
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  },
  60_000,
);
