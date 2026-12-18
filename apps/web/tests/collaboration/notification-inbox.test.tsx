import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const webRoot = fileURLToPath(new URL("../../", import.meta.url));
const syntheticOrigin = "https://agenda-inbox.test";
const itemId = "00000000-0000-4000-8000-000000000014";
const appointmentId = "00000000-0000-4000-8000-000000000015";
const privateTitle = "Detalle privado ficticio";
const notification = {
  id: itemId,
  createdAt: "2026-12-16T05:00:00.000Z",
  kind: "ASSIGNMENT_CREATED",
};
const messages = [
  {
    locale: "es-MX",
    inbox: "Buzón",
    refresh: "Actualizar",
    empty: "No hay notificaciones.",
    item: "Nueva asignación",
    detail: "Consultar detalle",
    error: "No se pudo cargar el buzón.",
    denied: "No tienes acceso al buzón.",
  },
  {
    locale: "en-US",
    inbox: "Inbox",
    refresh: "Refresh",
    empty: "No notifications.",
    item: "New assignment",
    detail: "View detail",
    error: "Could not load the inbox.",
    denied: "You don’t have access to the inbox.",
  },
] as const;

let browser: Browser;
let bundle: string;

beforeAll(async () => {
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
        const locale = new URLSearchParams(location.search).get("locale");
        createRoot(document.getElementById("root")).render(
          <NotificationInbox
            locale={locale === "es-MX" ? "es-MX" : "en-US"}
            onUnauthorized={() => { document.body.dataset.sessionExpired = "true"; }}
          />
        );
      `,
    },
  });
  bundle = result.outputFiles[0]!.text;
  browser = await chromium.launch({ channel: "msedge", headless: true });
}, 20_000);

afterAll(async () => {
  await browser?.close();
}, 25_000);

async function createFixture(locale: (typeof messages)[number]["locale"]) {
  const page = await browser.newPage();
  try {
    const server = {
      listStatus: 200,
      detailStatus: 200,
      items: [] as (typeof notification)[],
    };
    await page.route(`${syntheticOrigin}/**`, async (route) => {
      switch (new URL(route.request().url()).pathname) {
        case "/":
          return route.fulfill({
            contentType: "text/html; charset=utf-8",
            body: '<div id="root"></div><script src="/fixture.js"></script>',
          });
        case "/fixture.js":
          return route.fulfill({
            contentType: "application/javascript",
            body: bundle,
          });
        case "/api/v1/notifications/":
          return route.fulfill({
            status: server.listStatus,
            json: { items: server.items, nextCursor: null },
          });
        case `/api/v1/notifications/${itemId}/assigned-appointment`:
          return route.fulfill({
            status: server.detailStatus,
            json: {
              appointmentId,
              title: privateTitle,
              startsAt: notification.createdAt,
            },
          });
        case "/api/v1/auth/refresh":
          return route.fulfill({ status: 401 });
        default:
          return route.fulfill({ status: 404 });
      }
    });
    await page.goto(`${syntheticOrigin}/?locale=${locale}`);
    return { page, server };
  } catch (error) {
    await page.close();
    throw error;
  }
}

describe("notification inbox states in Edge", () => {
  it.each(messages)(
    "announces empty and recoverable error in $locale",
    async (copy) => {
      const { page, server } = await createFixture(copy.locale);
      try {
        const inbox = page.getByRole("region", { name: copy.inbox });
        const refresh = inbox.getByRole("button", { name: copy.refresh });
        await refresh.focus();
        await page.keyboard.press("Enter");
        const empty = inbox.getByRole("status").filter({ hasText: copy.empty });
        await empty.waitFor();
        server.items = [notification];
        await refresh.press("Enter");
        const row = inbox.getByRole("listitem").filter({ hasText: copy.item });
        await row.waitFor();
        await row.getByRole("button", { name: copy.detail }).press("Enter");
        await inbox.getByText(privateTitle, { exact: false }).waitFor();
        server.listStatus = 503;
        await refresh.press("Enter");
        await inbox
          .getByRole("alert")
          .filter({ hasText: copy.error })
          .waitFor();
        expect(await row.count()).toBe(0);
        expect(
          await inbox.getByText(privateTitle, { exact: false }).count(),
        ).toBe(0);
        expect(await empty.count()).toBe(0);
        server.listStatus = 200;
        server.items = [];
        await refresh.press("Enter");
        await empty.waitFor();
      } finally {
        await page.close();
      }
    },
    20_000,
  );

  it.each(messages)(
    "clears prior notification data when access is denied in $locale",
    async (copy) => {
      const { page, server } = await createFixture(copy.locale);
      try {
        const inbox = page.getByRole("region", { name: copy.inbox });
        const refresh = inbox.getByRole("button", { name: copy.refresh });
        server.items = [notification];
        await refresh.press("Enter");
        const row = inbox.getByRole("listitem").filter({ hasText: copy.item });
        const detail = row.getByRole("button", { name: copy.detail });
        await detail.press("Enter");
        const privateText = inbox.getByText(privateTitle, { exact: false });
        await privateText.waitFor();
        server.detailStatus = 403;
        await detail.press("Enter");
        await inbox
          .getByRole("alert")
          .filter({ hasText: copy.denied })
          .waitFor();
        expect(await row.count()).toBe(0);
        expect(await privateText.count()).toBe(0);
        expect(
          await page.locator("body").getAttribute("data-session-expired"),
        ).toBe(null);

        await refresh.press("Enter");
        await row.waitFor();
        server.listStatus = 401;
        await refresh.press("Enter");
        await page.locator('body[data-session-expired="true"]').waitFor();
        await inbox
          .getByRole("alert")
          .filter({ hasText: copy.denied })
          .waitFor();
        expect(await row.count()).toBe(0);
        expect(await privateText.count()).toBe(0);
      } finally {
        await page.close();
      }
    },
    20_000,
  );
});
