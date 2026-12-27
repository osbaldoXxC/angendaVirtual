const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");

test("skeletons follow real loads, reduced motion, navigation and errors", async () => {
  const web = join(__dirname, "..");
  const { outputFiles } = await build({
    entryPoints: [join(web, "src/main.tsx")],
    outdir: join(web, "dist"),
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    define: { "import.meta.env": "{}" },
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 850 },
      timezoneId: "UTC",
      colorScheme: "light",
    });
    page.setDefaultTimeout(6000);
    await page.clock.setFixedTime(new Date("2026-04-15T09:00:00Z"));
    const gates = new Map();
    function hold(path) {
      const gate = Promise.withResolvers();
      gates.set(path, gate.promise);
      return () => {
        gates.delete(path);
        gate.resolve();
      };
    }
    const session = hold("/api/v1/auth/sessions");
    const calendar = hold("/api/v1/appointment-search/");
    await page.route("https://agenda-fixture.test/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>',
        });
      if (
        /^\/(ari\.webp|agenda-mark\.webp|agenda-virtual\.webp|ari-landscapes\/[\w-]+\.webp)$/.test(
          path,
        )
      )
        return route.fulfill({ path: join(web, "public", path) });
      await gates.get(path);
      if (path === "/api/v1/reminders/mine")
        return route.fulfill({ status: 503 });
      return route.fulfill({
        json: {
          items: [],
          nextCursor: null,
          colors: [],
          sessionId: "session",
          calendarId: "agenda",
          currentSessionId: "session",
        },
      });
    });
    await page.goto("https://agenda-fixture.test/");
    await page.addStyleTag({
      content: outputFiles.find((f) => f.path.endsWith(".css")).text,
    });
    await page.addScriptTag({
      content: outputFiles.find((f) => f.path.endsWith(".js")).text,
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const nav = (name) =>
      page
        .locator(".av-rail nav")
        .getByRole("button", { name, exact: true })
        .press("Enter");
    const visible = page.locator(".av-skeleton:visible");
    const waitForShape = async (shape) => {
      const node = page
        .locator('.av-skeleton[data-shape="' + shape + '"]:visible')
        .first();
      await node.waitFor();
      assert.equal(await node.locator("button, a, input").count(), 0);
      assert.equal(
        await node
          .locator(".av-skeleton-row")
          .first()
          .evaluate((el) => getComputedStyle(el).animationName),
        "none",
      );
    };
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await waitForShape("session");
    session();
    await page.locator(".calendar-days .av-skeleton").first().waitFor();
    calendar();
    await visible.first().waitFor({ state: "hidden" });
    const requests = hold("/api/v1/change-requests/");
    await nav("Equipo");
    await waitForShape("list");
    requests();
    await visible.first().waitFor({ state: "hidden" });
    const notices = hold("/api/v1/notifications/");
    await nav("Avisos");
    await waitForShape("list");
    await page.setViewportSize({ width: 320, height: 740 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      320,
    );
    const reminders = hold("/api/v1/reminders/mine");
    await button("Recordatorios").click();
    notices();
    await page.locator(".av-reminder-feed .av-skeleton").waitFor();
    reminders();
    await page.getByText(/No se pudieron cargar los recordatorios/).waitFor();
    assert.equal(await visible.count(), 0);
    await page.emulateMedia({
      reducedMotion: "no-preference",
      colorScheme: "light",
    });
    const refresh = hold("/api/v1/notifications/");
    await button("Notificaciones").click();
    const row = page.locator(".av-inbox .av-skeleton-row").first();
    await row.waitFor();
    assert.equal(
      await row.evaluate((el) => getComputedStyle(el).animationName),
      "av-skeleton-pulse",
    );
    refresh();
    await page.getByText("Estás al día").waitFor();
    assert.equal(await visible.count(), 0);
  } finally {
    await browser.close();
  }
});
