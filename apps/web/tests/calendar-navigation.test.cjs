const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { join } = require("node:path");
const { test } = require("node:test");

const web = join(__dirname, "..");
const requireWeb = createRequire(join(web, "package.json"));
const esbuild = requireWeb("esbuild");
const { chromium } = requireWeb("playwright-core");
const measuring = process.env.W01_COVERAGE === "1";
const bundleOptions = {
  jsx: "automatic",
  loader: { ".css": "empty" },
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
  outfile: join(web, "w01.js"),
  sourcemap: measuring ? "external" : false,
};
const bundle = esbuild.buildSync({
  ...bundleOptions,
  entryPoints: [join(web, "src/main.tsx")],
});
const pendingBundle = esbuild.buildSync({
  ...bundleOptions,
  sourcemap: false,
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client";
      import { AgendaApp } from "./AgendaApp";
      createRoot(document.getElementById("root")).render(<AgendaApp showPendingAgendaTools />);
    `,
    resolveDir: join(web, "src"),
    loader: "tsx",
  },
});
async function mountPendingTools(page) {
  await page.addScriptTag({ content: pendingBundle.outputFiles[0].text });
}
const mount = measuring
  ? require("./w01-coverage.cjs")(bundle)
  : async (page) => {
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
    };
const css = ["agenda", "theme-tokens", "ui-primitives"]
  .map((name) => readFileSync(join(web, "src/" + name + ".css"), "utf8"))
  .join("\n");
const html = readFileSync(join(web, "index.html"), "utf8").replace(
  /<script[^>]*><\/script>/,
  "",
);

const settings = async (page) =>
  page
    .locator(".av-rail nav")
    .getByRole("button", { name: /^(Configuración|Settings)$/ })
    .press("Enter");
async function preference(page, label, value) {
  await settings(page);
  await page.getByLabel(label).selectOption(value);
  await page.locator(".av-rail nav button").first().press("Enter");
}
const showList = async (page) =>
  page.locator(".av-loaded>summary").press("Enter");
const moreActions = async (page) =>
  page.locator(".appointment-actions summary").press("Enter");

test("monthly navigation localizes weekdays, respects the selected theme and adapts without dropping dates", async (t) => {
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
    const finish = await mount(page);
    const calendar = page.locator(".calendar-views");
    await calendar.getByRole("button", { name: "Mes", exact: true }).waitFor();
    assert.equal(await calendar.locator(".calendar-days>li").count(), 1);
    await calendar.getByRole("button", { name: "Mes", exact: true }).click();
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
    await preference(page, /^Idioma/, "en-US");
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
    await preference(page, /^Theme/, "dark");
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
      await preference(page, /^(Language|Idioma)/, locale);
      const controls = calendar.getByRole("group", { name: label });
      const buttons = controls.getByRole("button");
      assert.equal(await buttons.count(), 6);
      await controls.focus();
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
    await finish?.();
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
    let queryDay = false;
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
          query.rangeStart?.startsWith("2026-03-08") &&
          queryDay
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
    await mountPendingTools(page);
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
    await calendar.getByRole("button", { name: "Mes", exact: true }).click();
    await status.getByText("No hay citas en este período.").waitFor();
    await checkWidth();
    assert.equal(await scheme(), "light");
    await page.emulateMedia({ colorScheme: "dark" });
    assert.equal(await scheme(), "dark");
    await preference(page, /^Tema/, "light");
    assert.equal(await scheme(), "light");
    await jump("Citas cargadas", "list-title");
    await jump("Calendario", "calendar-title");
    queryDay = true;
    await calendar.locator('button[aria-current="date"]').press("Enter");
    await status.getByText("Cargando citas…").waitFor();
    pending.resolve();
    await calendar.getByRole("alert").waitFor();
    assert.match(await status.innerText(), /No se pudieron cargar/);
    await calendar.getByRole("button", { name: "Reintentar" }).press("Enter");
    await status.getByText(/Vista parcial/).waitFor();
    await preference(page, /^Idioma/, "en-US");
    assert.match(await status.innerText(), /Partial view/);
    assert.match(await calendar.innerText(), /Time zone: America\/New_York/);
    assert.match(
      (await calendar.innerText()).replace(/\s+/g, " "),
      /1:30 AM.*3:30 AM/,
    );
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
      await page.waitForFunction(
        () => {
          const active = document.activeElement;
          if (!active?.closest(".editor")) return false;
          const { top, bottom, left, right } = active.getBoundingClientRect();
          const style = getComputedStyle(active);
          const ring =
            parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
          return (
            ring > 0 &&
            top >= ring &&
            left >= ring &&
            bottom + ring <= innerHeight &&
            right + ring <= innerWidth
          );
        },
        null,
        { timeout: 3000 },
      );
    }
    const detailDialog = page.getByRole("dialog");
    assert.equal(await detailDialog.locator("#editor-title").isVisible(), true);
    assert.equal(
      await nav
        .getByRole("link", { name: "Back to editor" })
        .evaluate((link) => {
          link.focus();
          return link === document.activeElement;
        }),
      false,
    );
    await editor
      .getByRole("button", { name: "Back", exact: true })
      .press("Enter");
    await page.locator(".detail > button:focus").waitFor();
    assert.equal(
      await create.evaluate((el) => el === document.activeElement),
      true,
    );
    await page.keyboard.press("Escape");
    await detailDialog.waitFor({ state: "hidden" });
    for (const code of [403, 404]) {
      detailStatus = code;
      await open.press("Enter");
      await page
        .locator(".detail")
        .getByText("No appointment is available for this account.")
        .waitFor();
      assert.equal(await page.locator(".appointment").count(), 0);
      await page.keyboard.press("Escape");
      await detailDialog.waitFor({ state: "hidden" });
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
    const finish = await mount(page);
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
    await finish?.();
  } finally {
    await browser.close();
  }
});

test("switching tabs preserves sign-in and registration but locks an authenticated agenda", async () => {
  let sessionChecks = 0;
  let signedIn = false;
  const submissions = [];
  await scenario(
    (path, request) => {
      if (path === "/api/v1/auth/sessions") {
        sessionChecks++;
        return signedIn
          ? { json: { currentSessionId: "session" } }
          : { status: 401 };
      }
      if (path === "/api/v1/auth/refresh") return { status: 401 };
      if (path === "/api/v1/auth/register") return { status: 202 };
      if (path === "/api/v1/auth/login")
        return {
          status: 202,
          json: { challengeId: "fixture", attemptToken: "attempt" },
        };
      if (path === "/api/v1/auth/login/verify") {
        submissions.push(request.postDataJSON());
        if (submissions.length === 1)
          return {
            status: 409,
            json: {
              status: "selection-required",
              sessions: [
                {
                  id: "old",
                  deviceLabel: "Equipo",
                  lastActivityAt: "2026-01-01T00:00:00Z",
                },
              ],
            },
          };
        signedIn = true;
        return { status: 204 };
      }
    },
    async (page) => {
      const visibility = (state) =>
        page.evaluate((value) => {
          Object.defineProperty(document, "visibilityState", {
            configurable: true,
            value,
          });
          document.dispatchEvent(new Event("visibilitychange"));
        }, state);
      const switchTabs = async () => {
        await visibility("hidden");
        await visibility("visible");
      };
      const email = page.locator('input[type="email"]');
      const password = page.locator('[autocomplete="current-password"]');
      const code = page.locator('[autocomplete="one-time-code"]');
      const address = "fixture@example.invalid";
      await button(page, "Crear cuenta").click();
      await email.fill(address);
      await button(page, "Solicitar código").click();
      await code.fill("AB");
      await switchTabs();
      assert.equal(await code.inputValue(), "AB");
      await button(page, "Volver a iniciar sesión").click();
      await email.fill(address);
      await password.fill("synthetic");
      await button(page, "Mostrar contraseña").click();
      await password.and(page.locator('input[type="text"]')).waitFor();
      await switchTabs();
      await password.and(page.locator('input[type="password"]')).waitFor();
      assert.equal(await email.inputValue(), address);
      assert.equal(await password.inputValue(), "synthetic");
      assert.equal(await password.getAttribute("type"), "password");
      await password.press("Enter");
      await code.fill("ABCD");
      await switchTabs();
      assert.equal(await code.inputValue(), "ABCD");
      await code.fill("ABCDEFGH");
      await code.press("Enter");
      const devices = page.locator(".auth-panel select");
      await devices.selectOption("old");
      await switchTabs();
      assert.equal(await devices.inputValue(), "old");
      assert.equal(sessionChecks, 1);
      assert.deepEqual(
        await page.evaluate(() => [localStorage.length, sessionStorage.length]),
        [0, 0],
      );
      await page.locator(".auth-panel button.primary").click();
      await page.locator(".av-agenda").waitFor();
      assert.deepEqual(submissions, [
        { challengeId: "fixture", attemptToken: "attempt", code: "ABCDEFGH" },
        {
          challengeId: "fixture",
          attemptToken: "attempt",
          code: "ABCDEFGH",
          selectedSessionId: "old",
        },
      ]);
      await visibility("hidden");
      await page.locator(".workspace").waitFor({ state: "detached" });
      signedIn = false;
      await visibility("visible");
      await email.waitFor();
      assert.equal(await email.inputValue(), "");
      assert.equal(await password.inputValue(), "");
      assert.equal(sessionChecks, 3);
    },
  );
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
      await mountPendingTools(page);
      await showList(page);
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
      await page.locator(".editor").waitFor({ state: "detached" });
      await showList(page);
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

const fixture = {
  id: "22222222-2222-4222-8222-222222222222",
  calendarId: "11111111-1111-4111-8111-111111111111",
  title: "Consulta",
  timeZone: "UTC",
  startsAt: "2028-04-01T09:00:00.123Z",
  endsAt: "2028-04-01T10:00:00.000Z",
  reason: "Prueba",
  place: "Sala",
  modality: "VIRTUAL",
  meetingLink: "https://example.invalid/meeting",
  priority: "NORMAL",
  visibility: "PRIVATE",
  version: 7,
  cancelledAt: null,
  completedAt: null,
};
const appointments = "/api/v1/appointments/";
const detailPath = appointments + fixture.id;
const button = (container, name) =>
  container.getByRole("button", { name, exact: true });

async function scenario(serve, exercise) {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ timezoneId: "UTC" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(8000);
    await page.clock.setFixedTime(new Date("2028-04-01T08:00:00Z"));
    await page.route("**/*", (route) => {
      const request = route.request();
      const { pathname, origin } = new URL(request.url());
      if (origin !== "https://agenda-fixture.test") return route.abort();
      if (pathname === "/")
        return route.fulfill({ contentType: "text/html", body: html });
      const response = serve(pathname, request);
      if (response) return route.fulfill(response);
      if (pathname === detailPath) return route.fulfill({ json: fixture });
      if (pathname === "/api/v1/auth/sessions")
        return route.fulfill({ json: { currentSessionId: "session" } });
      return route.fulfill({
        json: {
          calendarId: fixture.calendarId,
          items: pathname === appointments + "list" ? [fixture] : [],
          nextCursor: null,
        },
      });
    });
    await page.goto("https://agenda-fixture.test");
    await page.addStyleTag({ content: css });
    await mountPendingTools(page);
    await exercise(page);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

test("localized session controls edit by keyboard and verify remote revocation", async () => {
  const here = "11111111-1111-4111-8111-111111111111";
  const away = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  const session = {
    createdAt: fixture.startsAt,
    lastActivityAt: fixture.startsAt,
  };
  let deviceLabel = "Local";
  let remoteVisible = true;
  let remoteCloses = 0;
  let revokeStatus = 204;
  let malformed = false;
  await scenario(
    (path, request) => {
      if (path === "/api/v1/auth/sessions") {
        const sessions = [
          { ...session, id: here, deviceLabel },
          ...(remoteVisible
            ? [{ ...session, id: away, deviceLabel: null }]
            : []),
        ];
        return {
          json: {
            currentSessionId: here,
            sessions: malformed ? [null] : sessions,
          },
        };
      }
      if (path === "/api/v1/auth/sessions/current/label") {
        const data = request.postDataJSON();
        calls.push([request.method(), path, data]);
        deviceLabel = data.label;
        return { status: 204 };
      }
      if (path.startsWith("/api/v1/auth/sessions/")) {
        calls.push([request.method(), path]);
        if (revokeStatus !== 204) return { status: revokeStatus };
        if (path.endsWith(`/${away}/revoke`))
          remoteVisible = ++remoteCloses === 1;
        return { status: 204 };
      }
    },
    async (page) => {
      await settings(page);
      await page
        .getByRole("button", {
          name: /^(Cuenta y seguridad|Account and security)$/,
        })
        .press("Enter");
      const panel = page.getByRole("region", { name: "Sesiones", exact: true });
      await button(panel, "Administrar sesiones").press("Enter");
      await panel.getByText("Local", { exact: true }).waitFor();
      await button(panel, "Editar nombre del dispositivo").press("Enter");
      let textbox = panel.getByRole("textbox", {
        name: "Nombre del dispositivo",
      });
      await textbox.and(page.locator(":focus")).waitFor();
      await button(panel, "Volver").press("Enter");
      await button(panel, "Editar nombre del dispositivo")
        .and(page.locator(":focus"))
        .waitFor();
      assert.deepEqual(calls, []);
      await button(panel, "Cerrar panel").press("Enter");
      await page
        .getByRole("button", { name: "General", exact: true })
        .press("Enter");
      await page.getByLabel(/^Idioma/).selectOption("en-US");
      await page
        .getByRole("button", { name: "Account and security", exact: true })
        .press("Enter");
      const english = page.getByRole("region", {
        name: "Sessions",
        exact: true,
      });
      await button(english, "Manage sessions").press("Enter");
      await button(english, "Edit device name").press("Enter");
      textbox = english.getByRole("textbox", { name: "Device name" });
      await textbox.and(page.locator(":focus")).waitFor();
      await textbox.fill(" Office ");
      await textbox.press("Enter");
      await english.getByText("Office", { exact: true }).waitFor();
      await button(english, "Edit device name")
        .and(page.locator(":focus"))
        .waitFor();

      // Cancel sends no write. An unconfirmed close requires a fresh list.
      await button(english, "Close session").press("Enter");
      await button(english, "Back").press("Enter");
      assert.equal(calls.length, 1);
      revokeStatus = 503;
      await button(english, "Close session").press("Enter");
      await button(english, "Confirm close").press("Enter");
      await english
        .getByRole("alert")
        .filter({ hasText: /Could not confirm/ })
        .waitFor();
      assert.equal(await button(english, "Close session").count(), 0);
      assert.equal(calls.length, 2);
      await button(english, "Refresh list").press("Enter");
      await button(english, "Close session").waitFor();
      assert.equal(calls.length, 2);
      revokeStatus = 204;

      // 204 alone must not report the target absent while it still appears.
      for (const expected of ["uncertain", "confirmed"]) {
        await button(english, "Close session").press("Enter");
        await button(english, "Confirm close").press("Enter");
        if (expected === "uncertain") {
          await english
            .getByRole("alert")
            .filter({ hasText: /Could not confirm/ })
            .waitFor();
          await button(english, "Close session").waitFor({ state: "visible" });
        } else {
          await english
            .getByRole("status")
            .filter({ hasText: /no longer listed/ })
            .waitFor();
          assert.equal(await button(english, "Close session").count(), 0);
        }
      }
      assert.equal(await english.getByText(/This session/).count(), 1);
      await button(english, "Close panel").press("Enter");
      malformed = true;
      await button(english, "Manage sessions").press("Enter");
      await english
        .getByRole("alert")
        .filter({ hasText: /Could not load/ })
        .waitFor();
      assert.equal(
        await english.getByText("Office", { exact: true }).count(),
        0,
      );
      malformed = false;
      await button(english, "Refresh list").press("Enter");
      await english.getByText("Office", { exact: true }).waitFor();
      assert.deepEqual(calls, [
        ["POST", "/api/v1/auth/sessions/current/label", { label: "Office" }],
        ["POST", `/api/v1/auth/sessions/${away}/revoke`],
        ["POST", `/api/v1/auth/sessions/${away}/revoke`],
        ["POST", `/api/v1/auth/sessions/${away}/revoke`],
      ]);
      assert.deepEqual(
        await page.evaluate(() => [localStorage.length, sessionStorage.length]),
        [0, 0],
      );
    },
  );
});

test("session label failures return keyboard focus to a safe refresh", async () => {
  const here = "11111111-1111-4111-8111-111111111111";
  const sessionsPath = "/api/v1/auth/sessions";
  const labelPath = sessionsPath + "/current/label";
  let deviceLabel = "Local";
  let saveStatus = 503;
  let listStatus = 200;
  let listStatusAfterSave = 503;
  let writes = 0;

  await scenario(
    (path, request) => {
      if (path === sessionsPath) {
        if (listStatus !== 200) return { status: listStatus };
        return {
          json: {
            currentSessionId: here,
            sessions: [
              {
                id: here,
                deviceLabel,
                createdAt: fixture.startsAt,
                lastActivityAt: fixture.startsAt,
              },
            ],
          },
        };
      }
      if (path === labelPath) {
        writes++;
        if (saveStatus === 204) {
          deviceLabel = request.postDataJSON().label;
          listStatus = listStatusAfterSave;
        }
        return { status: saveStatus };
      }
    },
    async (page) => {
      await settings(page);
      await page
        .getByRole("button", {
          name: /^(Cuenta y seguridad|Account and security)$/,
        })
        .press("Enter");
      const cases = [
        {
          mode: "rejected",
          locale: "es-MX",
          region: "Sesiones",
          open: "Administrar sesiones",
          edit: "Editar nombre del dispositivo",
          input: "Nombre del dispositivo",
          refresh: "Actualizar lista",
          alert: /No se pudo confirmar/,
          writes: 1,
        },
        {
          mode: "disconnected",
          locale: "en-US",
          region: "Sessions",
          open: "Manage sessions",
          edit: "Edit device name",
          input: "Device name",
          refresh: "Refresh list",
          alert: /Could not confirm/,
          writes: 2,
        },
        {
          mode: "read failed",
          locale: "en-US",
          region: "Sessions",
          open: "Manage sessions",
          edit: "Edit device name",
          input: "Device name",
          refresh: "Refresh list",
          alert: /Could not load/,
          writes: 3,
        },
      ];
      for (const entry of cases) {
        if (entry.mode === "disconnected") {
          await page.route(
            "**" + labelPath,
            (route) => {
              writes++;
              return route.abort("internetdisconnected");
            },
            { times: 1 },
          );
        }
        if (entry.mode === "read failed") saveStatus = 204;
        await page
          .getByRole("button", { name: "General", exact: true })
          .press("Enter");
        await page.getByLabel(/^(Idioma|Language)/).selectOption(entry.locale);
        await page
          .getByRole("button", {
            name: /^(Cuenta y seguridad|Account and security)$/,
          })
          .press("Enter");
        const panel = page.getByRole("region", {
          name: entry.region,
          exact: true,
        });
        if (await button(panel, entry.open).count()) {
          await button(panel, entry.open).press("Enter");
        }
        await button(panel, entry.edit).press("Enter");
        const field = panel.getByRole("textbox", { name: entry.input });
        const draft = "Cambio ficticio " + entry.mode;
        await field.fill(draft);
        await page.keyboard.press("Enter");
        await panel
          .getByRole("alert")
          .filter({ hasText: entry.alert })
          .waitFor();
        const refresh = button(panel, entry.refresh);
        await refresh.and(page.locator(":focus")).waitFor({ timeout: 4000 });
        assert.equal(await field.count(), 0);
        assert.equal(await panel.getByText(draft, { exact: true }).count(), 0);

        listStatus = 200;
        await page.keyboard.press("Enter");
        await panel.getByText(deviceLabel, { exact: true }).waitFor();
        await button(panel, entry.edit).and(page.locator(":focus")).waitFor();
        assert.equal(writes, entry.writes, "refresh must only read sessions");
      }

      // If revalidation denies access after a save, focus belongs to sign-in.
      listStatusAfterSave = 401;
      const panel = page.getByRole("region", { name: "Sessions", exact: true });
      await button(panel, "Edit device name").press("Enter");
      await panel.getByRole("textbox", { name: "Device name" }).fill("Private");
      await page.keyboard.press("Enter");
      await page.locator("#auth-title:focus").waitFor();
      assert.equal(await panel.count(), 0);
      assert.equal(await page.getByText("Private", { exact: true }).count(), 0);
      assert.equal(writes, 4);
    },
  );
});

test("bulk session close requires confirmation and drops private data on a 401", async () => {
  const here = "11111111-1111-4111-8111-111111111111";
  const away = "22222222-2222-4222-8222-222222222222";
  const session = {
    createdAt: fixture.startsAt,
    lastActivityAt: "unavailable",
  };
  let posted = 0;
  await scenario(
    (path) => {
      if (path === "/api/v1/auth/sessions")
        return {
          json: {
            currentSessionId: here,
            sessions: [
              { ...session, id: here, deviceLabel: "Local" },
              ...(posted
                ? []
                : [{ ...session, id: away, deviceLabel: "Otro equipo" }]),
            ],
          },
        };
      if (path === "/api/v1/auth/sessions/revoke-others") {
        posted++;
        return { status: 204 };
      }
      if (path === "/api/v1/auth/sessions/current/label")
        return { status: 401 };
    },
    async (page) => {
      await settings(page);
      await page
        .getByRole("button", {
          name: /^(Cuenta y seguridad|Account and security)$/,
        })
        .press("Enter");
      const panel = page.getByRole("region", { name: "Sesiones", exact: true });
      await button(panel, "Administrar sesiones").press("Enter");
      const close = button(panel, "Cerrar todas las demás sesiones");
      await close.press("Enter");
      await panel.getByText(/Esta sesión permanecerá abierta/).waitFor();
      await button(panel, "Volver").press("Enter");
      assert.equal(posted, 0);
      await close.press("Enter");
      await button(panel, "Confirmar cierre").press("Enter");
      await panel
        .getByRole("status")
        .filter({ hasText: /Se confirmó el cierre/ })
        .waitFor();
      assert.equal(posted, 1);
      assert.equal(
        await panel.getByText("Otro equipo", { exact: true }).count(),
        0,
      );
      await button(panel, "Actualizar lista").press("Enter");
      await panel.getByText("Local", { exact: true }).waitFor();
      await button(panel, "Editar nombre del dispositivo").press("Enter");
      const field = panel.getByRole("textbox", {
        name: "Nombre del dispositivo",
      });
      await field.fill("Borrador privado");
      await field.press("Enter");
      await page.locator("#auth-title:focus").waitFor();
      assert.equal(await panel.count(), 0);
      assert.equal(
        await page.getByText("Borrador privado", { exact: true }).count(),
        0,
      );
      assert.equal(
        await page.getByText(fixture.title, { exact: true }).count(),
        0,
      );
    },
  );
});

test("detail panels respect access loss during keyboard edits without any write", async () => {
  for (const status of [403, 404]) {
    const shared = status === 404;
    const writes = [];
    let revoked = false;
    await scenario(
      (path, request) => {
        if (path === detailPath + "/comments") {
          revoked = true;
          return { status };
        }
        if (path === appointments + "list" && revoked)
          return {
            json: {
              calendarId: fixture.calendarId,
              items: [],
              nextCursor: null,
            },
          };
        if (path === detailPath && shared)
          return { json: { ...fixture, visibility: "SHARED" } };
        // Range searches are read-only POSTs, including the refresh after revocation.
        if (
          request.method() !== "GET" &&
          path !== "/api/v1/appointment-search/" &&
          path !== appointments + "list"
        )
          writes.push(path);
      },
      async (page) => {
        await showList(page);
        await page.locator(".agenda-list li button").press("Enter");
        const detail = page.locator(".detail");
        const actions = detail.locator(".appointment-actions");
        const edit = button(actions, "Editar cita");
        for (const name of [
          "Recordatorios",
          "Asignar responsable",
          shared ? "Hacer privada" : "Compartir cita",
        ]) {
          if (name === "Asignar responsable") {
            const summary = actions.locator("summary");
            await summary.press("ArrowDown");
            await button(actions, name).and(page.locator(":focus")).waitFor();
            await page.keyboard.press("Escape");
            assert.ok(
              await summary.evaluate((el) => el === document.activeElement),
            );
            await moreActions(page);
          }
          await button(actions, name).press("Enter");
          assert.equal(await edit.isDisabled(), true);
          await button(detail, "Cerrar").press("Enter");
          await button(detail, "Cerrar").waitFor({ state: "detached" });
          assert.equal(await edit.isEnabled(), true);
        }
        await edit.press("Enter");
        await page.locator("#editor-title:focus").waitFor();
        await button(detail, "Consultar comentarios").press("Enter");
        await detail.locator(".notice[role=alert]").waitFor();
        assert.equal(await detail.locator(".appointment, .editor").count(), 0);
        assert.equal(await detail.locator("form input").inputValue(), "");
        await page.locator("#detail-title:focus").waitFor();
        await page
          .locator(".agenda-list li button")
          .waitFor({ state: "detached" });
        assert.equal(await detail.locator(":scope > button").isEnabled(), true);
        assert.deepEqual(writes, []);
      },
    );
  }
});

test("creation rejects invalid local times and confirms an overlap only after explicit consent", async () => {
  const writes = [];
  const replies = [
    { status: 404 },
    { status: 400 },
    {
      status: 409,
      json: {
        code: "OVERLAP_CONFIRMATION_REQUIRED",
        confirmationToken: "fixture",
      },
    },
    { status: 503 },
    { status: 201, json: { id: "malformed" } },
    { status: 201, json: { id: fixture.id } },
  ];
  await scenario(
    (path, request) => {
      if (path === appointments) {
        writes.push(request.postDataJSON());
        return replies.shift() ?? { status: 500 };
      }
    },
    async (page) => {
      const detail = page.locator(".detail");
      await showList(page);
      await page.locator(".agenda-list li").waitFor();
      await button(detail, "Crear cita").click();
      const form = detail.locator(".editor");
      const save = button(form, "Guardar");
      const alert = form.getByRole("alert");
      const field = (name) => form.getByLabel(name, { exact: true });
      await form.locator(".av-extra > summary").click();
      await form.locator(".av-exact summary").click();
      assert.equal(await field("Identificador de la agenda").count(), 0);
      assert.equal(
        await form.getByText("Cargar categorías", { exact: true }).count(),
        0,
      );
      for (const label of ["Título", "Motivo", "Lugar", "Dirección"])
        await field(label).fill("Prueba");
      await form.getByLabel(/^Prioridad/).selectOption("HIGH");
      await form.getByLabel(/^Visibilidad/).selectOption("SHARED");
      await field("Zona horaria IANA").fill("America/New_York");
      const start = field("Inicio con desplazamiento UTC");
      const end = field("Fin con desplazamiento UTC (opcional)");
      await start.fill("2028-03-12T02:30:00-05:00");
      await save.click();
      assert.match(await alert.innerText(), /zona/);
      await start.fill("2028-11-05T01:45:00-04:00");
      await end.fill("2028-11-05T01:15:00-04:00");
      await save.click();
      assert.match(await alert.innerText(), /posterior/);
      assert.equal(writes.length, 0);
      await end.fill("2028-11-05T01:15:00-05:00");
      await save.click();
      await alert.getByText(/categoría/).waitFor();
      await save.click();
      await alert.getByText(/campos/).waitFor();
      await save.click();
      await alert.getByText(/cruce/).waitFor();
      assert.equal(writes.length, 3);
      assert.equal(writes[2].calendarId, fixture.calendarId);
      assert.equal(writes[2].overlapConfirmation, undefined);
      assert.equal(writes[2].endsAt, "2028-11-05T01:15:00-05:00");
      assert.equal(await start.isDisabled(), true);
      await button(form, "Confirmar y continuar").click();
      const retry = button(form, "Reintentar la misma operación");
      await alert.getByText(/protección/).waitFor();
      await retry.click();
      await alert.getByText(/duplicados/).waitFor();
      await retry.click();
      assert.equal(await form.locator("code").innerText(), fixture.id);
      assert.equal(writes.length, 6);
      for (const payload of writes.slice(3))
        assert.deepEqual(payload, {
          ...writes[2],
          overlapConfirmation: "fixture",
        });
    },
  );
});

test("edits remove incompatible contact and end time, and conflicts never report success", async () => {
  const writes = [];
  await scenario(
    (path, request) => {
      if (path === detailPath + "/edit") {
        writes.push(request.postDataJSON());
        return writes.length === 1 ? { status: 412 } : { json: { version: 8 } };
      }
    },
    async (page) => {
      await showList(page);
      await page.locator(".agenda-list li button").click();
      await button(page.locator(".appointment"), "Editar cita").click();
      const form = page.locator(".editor");
      const save = button(form, "Guardar");
      await save.click();
      assert.match(await form.getByRole("alert").innerText(), /campos/);
      assert.equal(writes.length, 0);
      await form.getByLabel(/Acepto/).check();
      await form
        .getByLabel(/Enlace de reunión/)
        .fill("https://example.invalid/new");
      await form.getByLabel(/^Modalidad/).selectOption("PHONE");
      await form.getByLabel(/Teléfono/).fill(" 5550100 ");
      await form.getByLabel(/Quitar la hora/).check();
      await save.click();
      await form.getByText(/La cita cambió/).waitFor();
      assert.equal(await form.getByRole("status").count(), 0);
      assert.equal(writes[0].phoneNumber, "5550100");
      assert.equal(writes[0].meetingLink, null);
      assert.equal(writes[0].endsAt, undefined);
      assert.equal(
        new Date(writes[0].startsAt).toISOString(),
        fixture.startsAt,
      );
      await button(form, "Volver").click();
      await button(page.locator(".appointment"), "Editar cita").click();
      await form.getByLabel(/Acepto/).check();
      await save.click();
      await form.getByText("Cambio confirmado.").waitFor();
      assert.notEqual(writes[0].requestKey, writes[1].requestKey);
      assert.equal(new Date(writes[1].endsAt).toISOString(), fixture.endsAt);
    },
  );
});

test("deletion requires a current impact preview and restoration uses the confirmed revision", async () => {
  let previews = 0;
  const writes = [];
  const impactToken = "a".repeat(64);
  const assigneeId = "33333333-3333-4333-8333-333333333333";
  await scenario(
    (path, request) => {
      if (path === detailPath + "/deletion-preview") {
        previews++;
        return {
          json: {
            version: previews === 1 ? 6 : 7,
            impactToken,
            assignments: [{ id: fixture.id, assigneeId, completed: true }],
          },
        };
      }
      if ([detailPath + "/delete", detailPath + "/restore"].includes(path)) {
        writes.push({ path, body: request.postDataJSON() });
        return writes.length === 1
          ? { status: 503 }
          : { json: { version: writes.length === 2 ? 8 : 9 } };
      }
    },
    async (page) => {
      await showList(page);
      await page.locator(".agenda-list li button").click();
      await moreActions(page);
      await button(page.locator(".appointment"), "Eliminar cita").click();
      const form = page.locator(".editor");
      const review = button(form, "Consultar responsables afectados");
      const confirm = button(form, "Confirmar eliminación");
      assert.equal(await confirm.isDisabled(), true);
      await review.click();
      await form.getByText(/No se pudo consultar/).waitFor();
      assert.equal(await confirm.isDisabled(), true);
      await review.click();
      assert.match(
        await form.locator("li").innerText(),
        new RegExp(assigneeId),
      );
      assert.equal(writes.length, 0);
      await confirm.click();
      await button(form, "Reintentar la misma operación").click();
      await button(form, "Restaurar cita").click();
      await button(form, "Volver").click();
      assert.equal(writes.length, 2);
      assert.deepEqual(writes[0], writes[1]);
      assert.equal(writes[0].body.impactToken, impactToken);
      assert.equal(writes[0].body.baseVersion, 7);
      await button(form, "Restaurar cita").click();
      await button(form, "Confirmar restauración").click();
      await button(form, "Cerrar").click();
      assert.equal(writes.length, 3);
      assert.equal(writes[2].path, detailPath + "/restore");
      assert.equal(writes[2].body.baseVersion, 8);
      assert.notEqual(writes[2].body.requestKey, writes[0].body.requestKey);
    },
  );
});

test("cancellation and completion retry the same request until the correct receipt", async () => {
  for (const [action, label, confirm, receipt] of [
    ["cancel", "Cancelar cita", "Confirmar cancelación", { version: 8 }],
    [
      "complete",
      "Marcar realizada",
      "Confirmar realización",
      { version: 7, completionRevision: 1 },
    ],
  ]) {
    const writes = [];
    const replies = [
      { status: 503 },
      { json: { version: 7 } },
      { json: receipt },
    ];
    await scenario(
      (path, request) => {
        if (path === detailPath + "/" + action) {
          writes.push(request.postDataJSON());
          return replies.shift() ?? { status: 500 };
        }
      },
      async (page) => {
        await showList(page);
        await page.locator(".agenda-list li button").click();
        await moreActions(page);
        await button(page.locator(".appointment"), label).click();
        const form = page.locator(".editor");
        await button(form, confirm).click();
        const retry = button(form, "Reintentar la misma operación");
        await retry.click();
        await form.getByText(/duplicados/).waitFor();
        await retry.click();
        await form.getByText("Cambio confirmado.").waitFor();
        assert.equal(writes.length, 3);
        assert.deepEqual(writes[0], writes[1]);
        assert.deepEqual(writes[0], writes[2]);
        assert.equal(writes[0].baseVersion, fixture.version);
        assert.equal(writes[0].confirmed, true);
      },
    );
  }
});

test("failed sign-in attempts and a pending session selection expose no agenda", async () => {
  const sessions = [
    { status: 503 },
    { json: {} },
    { json: { currentSessionId: "second" } },
  ];
  const challenges = [
    { status: 400 },
    { status: 202, json: {} },
    { status: 202, json: { challengeId: "fixture", attemptToken: "fixture" } },
  ];
  const verification = [
    { status: 400 },
    {
      status: 409,
      json: {
        status: "selection-required",
        sessions: [{ id: "old", lastActivityAt: fixture.startsAt }],
      },
    },
    { status: 204 },
  ];
  const selections = [];
  await scenario(
    (path, request) => {
      if (path === "/api/v1/auth/sessions") return sessions.shift();
      if (path === "/api/v1/auth/login") return challenges.shift();
      if (path === "/api/v1/auth/login/resend") return { status: 202 };
      if (path === "/api/v1/auth/login/verify") {
        selections.push(request.postDataJSON().selectedSessionId);
        return verification.shift();
      }
      if (path === "/api/v1/auth/logout") return { status: 503 };
    },
    async (page) => {
      const panel = page.locator(".auth-panel");
      await panel
        .getByRole("heading", { name: "No pudimos conectar" })
        .waitFor();
      await button(panel, "Volver a intentar").click();
      await button(panel, "Ir al inicio de sesión").click();
      await button(panel, "Crear cuenta").click();
      await button(page, "Volver a iniciar sesión").click();
      await panel
        .getByLabel("Correo electrónico")
        .fill("fixture@example.invalid");
      for (const expected of [
        /Revisa tus datos/,
        /No fue posible/,
        /Verifica tu acceso/,
      ]) {
        await panel.getByLabel("Contraseña").fill("synthetic");
        await button(panel, "Iniciar sesión").click();
        await panel.getByText(expected).waitFor();
        assert.equal(await page.locator(".agenda-list").count(), 0);
      }
      await button(panel, "Reenviar código").click();
      await panel.getByText(/enviamos otro código/).waitFor();
      await panel.getByLabel("Código de acceso").fill("ABCDEFGH");
      await button(panel, "Verificar código").click();
      await panel.getByText(/Revisa tus datos/).waitFor();
      await panel.getByLabel("Código de acceso").fill("ABCDEFGJ");
      await button(panel, "Verificar código").click();
      const proceed = button(panel, "Continuar");
      assert.equal(await proceed.isDisabled(), true);
      assert.equal(await page.locator(".agenda-list").count(), 0);
      await panel.locator("select").selectOption("old");
      await proceed.click();
      await showList(page);
      await page.locator(".agenda-list li").waitFor();
      assert.deepEqual(selections, [undefined, undefined, "old"]);
      await settings(page);
      await page
        .getByRole("button", {
          name: /^(Cuenta y seguridad|Account and security)$/,
        })
        .press("Enter");
      await button(page.locator(".av-profile"), "Cerrar sesión").click();
      await panel.getByText(/No se pudo confirmar/).waitFor();
      assert.equal(await page.locator(".agenda-list").count(), 0);
      assert.equal(await panel.getByLabel("Contraseña").inputValue(), "");
    },
  );
});

test("list retries and conditional details never reuse a mismatched validator", async () => {
  const listReplies = [
    { status: 503 },
    { json: { items: null } },
    { body: "invalid JSON" },
    {
      json: {
        calendarId: fixture.calendarId,
        items: [fixture],
        nextCursor: "next",
      },
    },
    {
      json: {
        calendarId: fixture.calendarId,
        items: [
          {
            ...fixture,
            id: "33333333-3333-4333-8333-333333333333",
            title: "Otra",
            completedAt: fixture.endsAt,
          },
        ],
        nextCursor: null,
      },
    },
  ];
  const etag = '"' + "b".repeat(64) + '"';
  const detailReplies = [
    { status: 304 },
    { json: fixture, headers: { etag } },
    { status: 304, headers: { etag } },
    { status: 304, headers: { etag: '"other"' } },
    { status: 503 },
    { json: { ...fixture, id: "another" } },
  ];
  const validators = [];
  const cursors = [];
  await scenario(
    (path, request) => {
      if (path === appointments + "list") {
        cursors.push(request.postDataJSON().cursor);
        return listReplies.shift();
      }
      if (path === detailPath) {
        validators.push(request.headers()["if-none-match"]);
        return detailReplies.shift();
      }
    },
    async (page) => {
      const list = page.locator(".agenda-list");
      const detail = page.locator(".detail");
      for (let i = 0; i < 3; i++) {
        await list.getByRole("alert").waitFor();
        assert.equal(await list.locator("li").count(), 0);
        await button(list, "Continuar").click();
      }
      await button(list, "Cargar más").click();
      await list.getByText(/Otra .*Realizada/).waitFor();
      assert.equal(await list.locator("li").count(), 2);
      assert.equal(cursors.at(-1), "next");
      const field = detail.getByLabel("Identificador de la cita");
      await field.fill("invalid");
      await field.press("Enter");
      await detail.getByText(/Revisa tus datos/).waitFor();
      assert.equal(validators.length, 0);
      await field.fill(fixture.id);
      for (const expected of [
        "Consulta",
        "Consulta",
        /No se pudo conectar/,
        /No fue posible/,
        /No se pudo conectar/,
      ]) {
        const done = page.waitForResponse(
          (response) => new URL(response.url()).pathname === detailPath,
        );
        await field.press("Enter");
        await done;
        await detail.getByText(expected, { exact: true }).waitFor();
        assert.equal(
          await detail.locator(".appointment").count(),
          expected === "Consulta" ? 1 : 0,
        );
      }
      assert.deepEqual(validators, [
        undefined,
        undefined,
        etag,
        etag,
        undefined,
        undefined,
      ]);
    },
  );
});

test("civil and timed dates respect day boundaries, localized status, and the exclusive end", async () => {
  const day = {
    id: "33333333-3333-4333-8333-333333333333",
    title: "Aniversario",
    type: "DATE_ONLY",
    startDate: "2028-04-01",
    priority: "URGENT",
    cancelledAt: fixture.startsAt,
    completedAt: null,
  };
  const span = {
    ...day,
    id: "44444444-4444-4444-8444-444444444444",
    title: "Viaje",
    type: "ALL_DAY",
    endDate: "2028-04-03",
    priority: "NORMAL",
    cancelledAt: null,
    completedAt: fixture.endsAt,
  };
  await scenario(
    (path) => {
      if (path.startsWith(appointments + "civil/range/"))
        return { json: { items: [day, span], nextCursor: null } };
      if (path === "/api/v1/appointment-search/")
        return {
          json: {
            items: [
              { ...fixture, endsAt: null, completedAt: fixture.endsAt },
              {
                ...fixture,
                id: "55555555-5555-4555-8555-555555555555",
                title: "Cambio",
                cancelledAt: fixture.startsAt,
              },
            ],
            nextCursor: null,
          },
        };
    },
    async (page) => {
      const calendar = page.locator(".calendar-views");
      await button(calendar, "Mes").click();
      await button(calendar, "Aniversario").waitFor();
      await button(calendar, "Consulta").waitFor();
      assert.equal(await button(calendar, "Viaje").count(), 2);
      assert.match(await calendar.innerText(), /Solo fecha · Cancelada/);
      assert.match(await calendar.innerText(), /Todo el día · Realizada/);
      await button(calendar, "Aniversario").click();
      await button(calendar, "Cerrar").click();
      await preference(page, /^Idioma/, "en-US");
      assert.match(await calendar.innerText(), /Date only · Cancelled/);
      assert.match(await calendar.innerText(), /All day · Completed/);
      await button(calendar, "Day").click();
      await button(calendar, "Next period").click();
      await calendar.locator('time[datetime="2028-04-02"]').waitFor();
      await button(calendar, "Viaje").waitFor();
      assert.equal(await button(calendar, "Aniversario").count(), 0);
      assert.equal(await button(calendar, "Consulta").count(), 0);
      await button(calendar, "Week").click();
      await button(calendar, "Previous period").click();
      await calendar.locator('time[datetime="2028-03-20"]').waitFor();
      assert.equal(await button(calendar, "Viaje").count(), 0);
    },
  );
});
