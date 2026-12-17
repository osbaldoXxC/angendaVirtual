const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { join } = require("node:path");
const { test } = require("node:test");

const web = join(__dirname, "..");
const requireWeb = createRequire(join(web, "package.json"));
const esbuild = requireWeb("esbuild");
const { chromium } = requireWeb("playwright-core");
const bundle = esbuild.buildSync({
  stdin: {
    contents: `
    import { createRoot } from "react-dom/client";
    import { AgendaApp } from "./src/AgendaApp";
    createRoot(document.querySelector("#app")).render(<AgendaApp/>);
  `,
    resolveDir: web,
    loader: "tsx",
  },
  jsx: "automatic",
  loader: { ".css": "empty" },
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
});
const css = readFileSync(join(web, "src/agenda.css"), "utf8");
const html = readFileSync(join(web, "index.html"), "utf8")
  .replace('id="root"', 'id="app"')
  .replace(/<script[^>]*><\/script>/, "");

test("monthly navigation localizes weekdays, uses memory-only theme and adapts without dropping dates", async (t) => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    t.diagnostic("Microsoft Edge " + browser.version());
    const page = await browser.newPage({
      viewport: { width: 1600, height: 900 },
      timezoneId: "UTC",
      colorScheme: "light",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-04-15T12:00:00Z"));
    await page.route("http://agenda-fixture.test/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({ contentType: "text/html", body: html });
      const json =
        path === "/api/v1/auth/sessions"
          ? { currentSessionId: "test-session" }
          : {
              items: [],
              nextCursor: null,
              calendarId: "test-calendar",
              currentSessionId: "test-session",
            };
      return route.fulfill({ json });
    });
    await page.goto("http://agenda-fixture.test/");
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const calendar = page.locator(".calendar-views");
    await calendar.getByRole("button", { name: "Mes", exact: true }).waitFor();
    const days = calendar.locator(".calendar-days > li");
    const first = days.first();
    const weekday = calendar.locator(".calendar-weekdays span").first();
    assert.equal(await days.count(), 30);
    assert.equal(
      await first.locator("time").getAttribute("datetime"),
      "2026-04-01",
    );
    assert.match(await weekday.textContent(), /^lun/i);
    assert.equal(await weekday.isVisible(), true);
    assert.equal(
      await first.evaluate((item) => getComputedStyle(item).gridColumnStart),
      "3",
    );
    assert.equal(
      await calendar
        .getByRole("button", { name: "Mes", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );

    const openDate = async (iso, label) => {
      const control = days
        .locator("button.calendar-open-day")
        .filter({ has: page.locator('time[datetime="' + iso + '"]') });
      await control.focus({ timeout: 4000 });
      assert.match(await control.getAttribute("aria-label"), label);
      await page.keyboard.press("Enter");
      await calendar
        .locator('.calendar-controls button[aria-pressed="true"]:focus')
        .waitFor({ timeout: 4000 });
      assert.equal(await days.count(), 1);
      assert.equal(await first.locator("time").getAttribute("datetime"), iso);
    };
    await openDate("2026-04-30", /abril/);
    await calendar.getByRole("button", { name: "Semana", exact: true }).click();
    assert.equal(
      await first.locator("time").getAttribute("datetime"),
      "2026-04-27",
    );
    await openDate("2026-05-01", /mayo/);
    await calendar.getByRole("button", { name: "Hoy", exact: true }).click();
    await calendar.getByRole("button", { name: "Mes", exact: true }).click();
    await page.getByLabel(/^Idioma/).selectOption("en-US");
    const previous = calendar.getByRole("button", { name: "Previous period" });
    await previous.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    assert.equal(
      await previous.evaluate(
        (item) =>
          item === document.activeElement &&
          getComputedStyle(item).outlineStyle === "solid",
      ),
      true,
    );
    assert.match(await weekday.textContent(), /^mon/i);
    await calendar.getByRole("button", { name: "Next period" }).click();
    assert.equal(
      await first.locator("time").getAttribute("datetime"),
      "2026-05-01",
    );
    assert.equal(await days.count(), 31);
    await calendar.getByRole("button", { name: "Today", exact: true }).click();
    await calendar.getByRole("button", { name: "Week", exact: true }).click();
    assert.equal(
      await first.locator("time").getAttribute("datetime"),
      "2026-04-13",
    );
    assert.equal(await days.count(), 7);
    await calendar.getByRole("button", { name: "Month", exact: true }).click();
    await page.getByLabel(/^Theme/).selectOption("dark");
    assert.equal(
      await page
        .locator(".agenda-app")
        .evaluate((app) => getComputedStyle(app).colorScheme),
      "dark",
    );
    assert.deepEqual(
      await page.evaluate(() => [localStorage.length, sessionStorage.length]),
      [0, 0],
    );

    await page.setViewportSize({ width: 360, height: 760 });
    assert.equal(await weekday.isVisible(), false);
    assert.equal(
      await calendar
        .locator(".calendar-days")
        .evaluate((list) => getComputedStyle(list).display),
      "flex",
    );
    assert.match(
      await first.locator(".calendar-date-full").innerText(),
      /Wednesday/,
    );
    assert.equal(await days.count(), 30);
    assert.equal(
      await calendar.evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
    );
    await openDate("2026-04-03", /April/);
    // Narrow CSS viewport, independent of the host's zoom and theme settings.
    await page.setViewportSize({ width: 320, height: 256 });
    await page.emulateMedia({ forcedColors: "active" });
    for (const [locale, label] of [
      ["en-US", "Calendar navigation"],
      ["es-MX", "Navegación del calendario"],
    ]) {
      await page.getByLabel(/^(Language|Idioma)/).selectOption(locale);
      const controls = calendar.getByRole("group", { name: label });
      const buttons = controls.getByRole("button");
      assert.equal(await buttons.count(), 6);
      await calendar.locator("#calendar-title").focus();
      for (const [step, index] of [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 0].entries()) {
        await page.keyboard.press(step < 6 ? "Tab" : "Shift+Tab");
        assert.equal(
          await buttons.nth(index).evaluate((button) => {
            const box = button.getBoundingClientRect();
            const style = getComputedStyle(button);
            return (
              matchMedia("(forced-colors: active)").matches &&
              button === document.activeElement &&
              style.outlineStyle === "solid" &&
              parseFloat(style.outlineWidth) > 0 &&
              document.elementFromPoint(
                box.x + box.width / 2,
                box.y + box.height / 2,
              ) === button &&
              document.documentElement.scrollWidth <= innerWidth
            );
          }),
          true,
          locale + " keyboard focus at control " + index,
        );
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("calendar states, keyboard detail, and editor reflow stay consistent across locales", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 320, height: 680 },
      timezoneId: "America/New_York",
      colorScheme: "light",
    });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-03-08T12:00:00Z"));
    const event = {
      id: "22222222-2222-4222-8222-222222222222",
      title: "Visita",
      timeZone: "America/New_York",
      startsAt: "2026-03-08T06:30:00Z",
      endsAt: "2026-03-08T07:30:00Z",
      reason: "Prueba",
      place: "Sala",
      modality: "VIRTUAL",
      priority: "URGENT",
      visibility: "PRIVATE",
      version: 1,
      cancelledAt: null,
      completedAt: null,
    };
    const origin = "https://agenda-fixture.test";
    const requests = [];
    const pending = Promise.withResolvers();
    let detailStatus = 200;
    await page.route(origin + "/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({ contentType: "text/html", body: html });
      if (path === "/api/v1/appointments/" + event.id)
        return route.fulfill({
          status: detailStatus,
          json: detailStatus === 200 ? event : {},
        });
      if (path === "/api/v1/appointment-search/") {
        const query = route.request().postDataJSON();
        if (
          query.type === "TIMED" &&
          query.rangeStart?.startsWith("2026-03-08")
        ) {
          requests.push(query);
          if (requests.length === 1) {
            await pending.promise;
            return route.fulfill({ status: 503 });
          }
          return route.fulfill({
            json: query.cursor
              ? { items: [], nextCursor: null }
              : { items: [event], nextCursor: "more" },
          });
        }
      }
      return route.fulfill({
        json: {
          currentSessionId: "test-session",
          calendarId: "test-calendar",
          items: [],
          nextCursor: null,
        },
      });
    });
    await page.goto(origin);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const calendar = page.locator(".calendar-views");
    const status = calendar.getByRole("status");
    const nav = page.locator(".agenda-shortcuts");
    const scheme = () =>
      page
        .locator(".agenda-app")
        .evaluate((el) => getComputedStyle(el).colorScheme);
    const checkWidth = async () =>
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    const jump = async (name, id) => {
      await nav.getByRole("link", { name, exact: true }).press("Enter");
      await page.locator("#" + id + ":focus").waitFor();
    };
    await status.getByText("No hay citas en este período.").waitFor();
    await checkWidth();
    assert.equal(await scheme(), "light");
    await page.emulateMedia({ colorScheme: "dark" });
    assert.equal(await scheme(), "dark");
    await page.getByLabel(/^Tema/).selectOption("light");
    assert.equal(await scheme(), "light");
    await jump("Citas cargadas", "list-title");
    await jump("Calendario", "calendar-title");
    await calendar.locator('button[aria-current="date"]').press("Enter");
    await status.getByText("Cargando citas…").waitFor();
    pending.resolve();
    await calendar.getByRole("alert").waitFor();
    assert.match(await status.innerText(), /No se pudieron cargar/);
    await calendar.getByRole("button", { name: "Reintentar" }).press("Enter");
    await status.getByText(/Vista parcial/).waitFor();
    await page.getByLabel(/^Idioma/).selectOption("en-US");
    assert.match(await status.innerText(), /Partial view/);
    assert.match(await calendar.innerText(), /Time zone: America\/New_York/);
    assert.match(await calendar.innerText(), /1:30 AM.*3:30 AM/);
    await calendar
      .getByRole("button", { name: "More timed appointments" })
      .click();
    await calendar.locator('ul[aria-busy="false"]').waitFor();
    assert.equal(await status.innerText(), "");
    assert.equal(requests.length, 3);
    assert.deepEqual(requests[0], {
      type: "TIMED",
      rangeStart: "2026-03-08T05:00:00.000Z",
      rangeEnd: "2026-03-09T04:00:00.000Z",
    });
    assert.deepEqual(requests[1], requests[0]);
    assert.deepEqual(requests[2], { ...requests[0], cursor: "more" });
    const open = calendar.getByRole("button", { name: event.title });
    await open.press("Enter");
    await page.locator(".appointment h3:focus").waitFor();
    await checkWidth();
    const create = page
      .locator(".detail")
      .getByRole("button", { name: "Create appointment", exact: true });
    await create.press("Enter");
    await page.locator("#editor-title:focus").waitFor();
    const editor = page.locator(".editor");
    const title = editor.getByLabel("Title", { exact: true });
    await title.fill("Draft");
    for (const width of [1280, 768, 320]) {
      await page.setViewportSize({ width, height: 720 });
      await checkWidth();
      assert.equal(
        await title.evaluate((el) => el === document.activeElement),
        true,
      );
      assert.equal(await title.inputValue(), "Draft");
    }
    await jump("Back to editor", "editor-title");
    await editor
      .getByRole("button", { name: "Back", exact: true })
      .press("Enter");
    await page.locator(".detail > button:focus").waitFor();
    assert.equal(
      await create.evaluate((el) => el === document.activeElement),
      true,
    );
    for (const code of [403, 404]) {
      detailStatus = code;
      await open.press("Enter");
      await page
        .locator(".detail")
        .getByText("No appointment is available for this account.")
        .waitFor();
      assert.equal(await page.locator(".appointment").count(), 0);
    }
    detailStatus = 401;
    await open.press("Enter");
    await page
      .getByText("Your session is no longer available. Sign in again.")
      .waitFor();
    assert.equal(await calendar.count(), 0);
    assert.equal(await page.getByText("Visita").count(), 0);
    assert.equal(await page.locator("#auth-title:focus").count(), 1);
    await page.keyboard.press("Tab");
    assert.equal(await page.locator('input[type="email"]:focus').count(), 1);
    assert.deepEqual(
      await page.evaluate(() => [localStorage.length, sessionStorage.length]),
      [0, 0],
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("keyboard focus follows the sign-in steps and returns to email", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const origin = "https://agenda-fixture.test";
    await page.route(origin + "/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({ contentType: "text/html", body: html });
      if (path === "/api/v1/auth/login")
        return route.fulfill({
          status: 202,
          json: { challengeId: "fixture", attemptToken: "fixture" },
        });
      if (path === "/api/v1/auth/login/verify")
        return route.fulfill({
          status: 409,
          json: {
            status: "selection-required",
            sessions: [
              {
                id: "test",
                deviceLabel: "Equipo",
                lastActivityAt: "2026-01-01T00:00:00Z",
              },
            ],
          },
        });
      return route.fulfill({ status: 401 });
    });
    await page.goto(origin);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const step = async (selector) => {
      await page.locator("#auth-title:focus").waitFor();
      await page.keyboard.press("Tab");
      await page.locator(".auth-panel " + selector + ":focus").waitFor();
    };
    await page.locator('input[type="email"]').fill("fixture@example.invalid");
    await page.locator('input[type="password"]').fill("synthetic");
    await page.keyboard.press("Enter");
    await step('input[autocomplete="one-time-code"]');
    await page.keyboard.type("ABCDEFGH");
    await page.keyboard.press("Enter");
    await step("select");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await step('input[type="email"]');
    assert.equal(await page.locator('input[type="password"]').inputValue(), "");
  } finally {
    await browser.close();
  }
});

test("late editor callbacks cannot sign out or reload a newer session", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    for (const status of [401, 200]) {
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      const origin = "https://agenda-fixture.test";
      const current = {
        id: "22222222-2222-4222-8222-222222222222",
        calendarId: "11111111-1111-4111-8111-111111111111",
        title: "Anterior",
        timeZone: "UTC",
        startsAt: "2028-04-01T09:00:00Z",
        endsAt: null,
        reason: "Prueba",
        place: "Sala",
        modality: "VIRTUAL",
        priority: "NORMAL",
        visibility: "PRIVATE",
        version: 1,
        cancelledAt: null,
        completedAt: null,
      };
      let session = "first",
        reloads = 0;
      const edit = "/api/v1/appointments/" + current.id + "/edit";
      const held = Promise.withResolvers();
      await page.route(origin + "/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/")
          return route.fulfill({ contentType: "text/html", body: html });
        if (path === "/api/v1/auth/sessions")
          return route.fulfill({ json: { currentSessionId: session } });
        if (path === "/api/v1/appointments/list") {
          if (session === "second") reloads++;
          return route.fulfill({
            json: {
              calendarId: current.calendarId,
              items: [
                {
                  ...current,
                  title: session === "first" ? "Anterior" : "Actual",
                },
              ],
              nextCursor: null,
            },
          });
        }
        if (path === "/api/v1/appointments/" + current.id)
          return route.fulfill({ json: current });
        if (path === edit) {
          await held.promise;
          return route.fulfill({
            status,
            json: status === 200 ? { version: 2 } : {},
          });
        }
        return route.fulfill({ json: { items: [], nextCursor: null } });
      });
      await page.goto(origin);
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const list = page.locator(".agenda-list");
      await list.getByRole("button", { name: /^Anterior ·/ }).click();
      await page
        .getByRole("button", { name: "Editar cita", exact: true })
        .click();
      const editor = page.locator(".editor");
      await editor.getByRole("checkbox", { name: /Acepto/ }).check();
      await editor
        .getByLabel("Título", { exact: true })
        .fill("Cambio anterior");
      const started = page.waitForRequest(origin + edit);
      await editor.getByRole("button", { name: "Guardar" }).click();
      await started;
      session = "second";
      await page.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
      const active = list.getByRole("button", { name: /^Actual ·/ });
      await active.waitFor();
      assert.equal(await editor.count(), 0);
      const response = page.waitForResponse(origin + edit);
      held.resolve();
      await (await response).finished();
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      assert.equal(
        await active.count(),
        1,
        "a stale " + status + " displaced the active session",
      );
      assert.equal(reloads, 1, "a previous session reloaded the current list");
      assert.equal(await page.locator('input[type="password"]').count(), 0);
      assert.deepEqual(
        await page.evaluate(() => [localStorage.length, sessionStorage.length]),
        [0, 0],
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
