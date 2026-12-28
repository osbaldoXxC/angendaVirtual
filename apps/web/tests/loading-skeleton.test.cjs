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
    define: {
      "import.meta.env": JSON.stringify({ VITE_AGENDA_NLU_TEXT: "1" }),
    },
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
    let hasNotice = false;
    let denyCalendar = false;
    let paginated = true;
    await page.route("https://agenda-fixture.test/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>',
        });
      if (
        /^\/(ari-compact\.webp|agenda-mark\.webp|agenda-virtual\.webp|ari-landscapes\/[\w-]+\.webp)$/.test(
          path,
        )
      )
        return route.fulfill({ path: join(web, "public", path) });
      await gates.get(path);
      if (path === "/api/v1/appointment-search/") {
        if (denyCalendar) return route.fulfill({ status: 403 });
        if (route.request().postDataJSON().rangeStart.startsWith("2026-04-16"))
          return route.fulfill({ json: { items: [], nextCursor: null } });
        const more = !!route.request().postDataJSON().cursor;
        return route.fulfill({
          json: {
            items: [
              {
                id: more ? "second" : "first",
                title: more ? "Nueva cita" : "Cena con amigos",
                priority: "NORMAL",
                startsAt: "2026-04-15T20:00:00Z",
                endsAt: null,
                cancelledAt: null,
                completedAt: null,
              },
            ],
            nextCursor: more || !paginated ? null : "more",
          },
        });
      }
      if (path === "/api/v1/notifications/" && hasNotice)
        return route.fulfill({
          json: {
            items: [
              {
                id: "5135bbf0-2262-4366-9398-54ed634dd573",
                kind: "CHANGE_REQUEST_CREATED",
                createdAt: "2026-04-15T07:00:00Z",
              },
            ],
            nextCursor: null,
          },
        });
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
    await page.getByText("Comprobando sesión…").waitFor({ state: "attached" });
    assert.equal(await visible.count(), 0);
    assert.equal(await page.locator(".topbar").count(), 0);
    session();
    await page.locator(".calendar-days .av-skeleton").first().waitFor();
    calendar();
    await visible.first().waitFor({ state: "hidden" });
    const dinner = button("Cena con amigos");
    await dinner.waitFor();
    const more = hold("/api/v1/appointment-search/");
    await button("Más citas con hora").click();
    await waitForShape("event");
    assert.equal(await visible.count(), 1);
    assert.ok(await dinner.isVisible());
    more();
    await button("Nueva cita").waitFor();
    const update = hold("/api/v1/appointment-search/");
    await page.getByText("Más acciones", { exact: true }).first().click();
    await button("Actualizar citas con hora").click();
    await page.locator('.calendar-days[aria-busy="true"]').waitFor();
    assert.ok(await dinner.isVisible());
    assert.equal(await visible.count(), 0);
    paginated = false;
    update();
    await page.locator('.calendar-days[aria-busy="false"]').waitFor();
    const requests = hold("/api/v1/change-requests/");
    await nav("Equipo");
    await page
      .locator(".av-requests")
      .getByText("Consultando…")
      .first()
      .waitFor();
    assert.equal(await page.locator(".av-requests .av-skeleton").count(), 0);
    requests();
    await visible.first().waitFor({ state: "hidden" });
    const notices = hold("/api/v1/notifications/");
    await nav("Avisos");
    await page
      .locator('.av-inbox ul[aria-busy="true"]')
      .waitFor({ state: "attached" });
    assert.equal(await visible.count(), 0);
    await page.setViewportSize({ width: 320, height: 740 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      320,
    );
    const reminders = hold("/api/v1/reminders/mine");
    await button("Recordatorios").click();
    notices();
    await page.getByText("Cargando recordatorios…").waitFor();
    assert.equal(await page.locator(".av-alerts .av-skeleton").count(), 0);
    reminders();
    await page.getByText(/No se pudieron cargar los recordatorios/).waitFor();
    assert.equal(await visible.count(), 0);
    await page.emulateMedia({
      reducedMotion: "no-preference",
      colorScheme: "light",
    });
    await button("Notificaciones").click();
    await page.getByText("Estás al día").waitFor();
    const empty = hold("/api/v1/notifications/");
    await button("Actualizar").click();
    await page
      .locator('.av-inbox ul[aria-busy="true"]')
      .waitFor({ state: "attached" });
    assert.ok(await page.getByText("Estás al día").isVisible());
    assert.equal(await visible.count(), 0);
    empty();
    await page
      .locator('.av-inbox ul[aria-busy="false"]')
      .waitFor({ state: "attached" });
    hasNotice = true;
    const badge = page.waitForResponse((r) =>
      r.url().endsWith("/notifications/"),
    );
    await nav("Agenda");
    await badge;
    await page.waitForFunction(() =>
      document.querySelector(".av-rail nav")?.textContent.includes("1"),
    );
    const refresh = hold("/api/v1/notifications/");
    await nav("Avisos");
    await page
      .locator('.av-inbox ul[aria-busy="true"]')
      .waitFor({ state: "attached" });
    assert.equal(await page.locator(".av-inbox .av-skeleton").count(), 0);
    refresh();
    await page.locator(".av-notice-list li").first().waitFor();
    const history = hold("/api/v1/appointments/mine");
    await nav("Ari");
    await page.getByText("Cargando conversación…").waitFor();
    assert.equal(await page.locator(".av-assistant .av-skeleton").count(), 0);
    history();
    const settings = hold("/api/v1/reminder-preferences/");
    await nav("Configuración");
    await button("Recordatorios").click();
    await page.getByText("Actualizando…", { exact: true }).waitFor();
    assert.equal(
      await page.locator(".av-configuration .av-skeleton").count(),
      0,
    );
    settings();
    await nav("Avisos");
    await page.locator(".av-notice-list li").first().waitFor();
    await nav("Configuración");
    assert.equal(
      await button("Recordatorios").getAttribute("aria-pressed"),
      "true",
    );
    await nav("Agenda");
    await page.evaluate(() => {
      window.emptyFrames = 0;
      new MutationObserver((records) => {
        for (const record of records)
          for (const added of record.addedNodes) {
            if (
              added instanceof Element &&
              added.matches(".calendar-empty-day")
            )
              window.emptyFrames++;
          }
      }).observe(document.querySelector(".calendar-surface"), {
        childList: true,
        subtree: true,
      });
    });
    const anotherDay = hold("/api/v1/appointment-search/");
    await button("Período siguiente").click();
    await page.locator('.calendar-days[aria-busy="true"]').waitFor();
    assert.equal(await dinner.count(), 0);
    assert.equal(await page.evaluate(() => window.emptyFrames), 0);
    anotherDay();
    await page.locator(".calendar-empty-day").waitFor();
    await button("Período anterior").click();
    await dinner.waitFor();
    denyCalendar = true;
    await page.setViewportSize({ width: 1280, height: 850 });
    if (!(await button("Actualizar citas con hora").isVisible()))
      await page.getByText("Más acciones", { exact: true }).first().click();
    await button("Actualizar citas con hora").click();
    await page.getByText("No se pudieron cargar todas las citas.").waitFor();
    assert.equal(await dinner.count(), 0);
    assert.equal(await visible.count(), 0);
  } finally {
    await browser.close();
  }
});
