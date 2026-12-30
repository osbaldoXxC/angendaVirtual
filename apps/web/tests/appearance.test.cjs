const { brand } = require("../../../config/design-tokens.json");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");

test("appearance updates the calendar and individual colors without modifying appointments", async () => {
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
    await page.clock.setFixedTime(new Date("2026-04-15T20:00:00Z"));
    const event = {
      id: "22222222-2222-4222-8222-222222222222",
      title: "Revisión de proyecto",
      startsAt: "2026-04-15T10:00:00Z",
      endsAt: "2026-04-15T11:00:00Z",
      timeZone: "UTC",
      reason: "Prueba",
      place: "Sala",
      modality: "VIRTUAL",
      priority: "NORMAL",
      visibility: "PRIVATE",
      version: 1,
      cancelledAt: null,
      completedAt: null,
    };
    const urgent = {
      ...event,
      id: "33333333-3333-4333-8333-333333333333",
      title: "Entrega de documentos",
      priority: "URGENT",
      startsAt: "2026-04-15T14:00:00Z",
      endsAt: null,
    };
    const civil = {
      ...event,
      id: "44444444-4444-4444-8444-444444444444",
      title: "Aniversario",
      type: "DATE_ONLY",
      startDate: "2026-04-15",
    };
    const writes = [];
    const preferences = new Map();
    let rejectSave = false;
    const sessionId = "11111111-1111-4111-8111-111111111111";
    let empty = false;
    await page.route("https://agenda-fixture.test/**", (route) => {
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
      if (path === "/api/v1/appointment-colors/") {
        assert.equal(route.request().method(), "GET");
        return route.fulfill({
          json: {
            sessionId,
            colors: Array.from(preferences, ([target, color]) =>
              target === "visual-wash"
                ? { target, wash: color }
                : { target, color },
            ),
          },
        });
      }
      if (path === "/api/v1/appointment-colors/update") {
        assert.equal(route.request().method(), "POST");
        assert.equal(route.request().headers()["x-agenda-csrf"], "1");
        const change = route.request().postDataJSON();
        assert.equal(change.sessionId, sessionId);
        if (rejectSave) return route.fulfill({ status: 503 });
        if (change.reset) preferences.clear();
        else if (change.color === null) preferences.delete(change.target);
        else
          preferences.set(
            change.target,
            change.target === "visual-wash" ? change.wash : change.color,
          );
        return route.fulfill({ status: 204 });
      }
      if (
        route.request().method() !== "GET" &&
        path !== "/api/v1/appointment-search/" &&
        path !== "/api/v1/appointments/list"
      )
        writes.push(path);
      if (path === "/api/v1/appointments/" + event.id + "/assignments")
        return route.fulfill({
          json: { items: [], revision: event.version, nextCursor: null },
        });
      if (path === "/api/v1/appointments/" + event.id)
        return route.fulfill({ json: event });
      const items = empty
        ? []
        : path.includes("civil/range")
          ? [civil]
          : path.includes("appointment")
            ? [event, urgent]
            : [];
      return route.fulfill({
        json: {
          items,
          nextCursor: null,
          calendarId: "agenda",
          currentSessionId: sessionId,
        },
      });
    });
    await page.goto("https://agenda-fixture.test/");
    const mount = async () => {
      await page.addStyleTag({
        content: outputFiles.find((f) => f.path.endsWith(".css")).text,
      });
      await page.addScriptTag({
        content: outputFiles.find((f) => f.path.endsWith(".js")).text,
      });
    };
    await mount();
    const button = (name) => page.getByRole("button", { name, exact: true });
    const nav = (name) =>
      page
        .locator(".av-rail nav")
        .getByRole("button", { name, exact: true })
        .press("Enter");
    const openSettings = async () => {
      await nav("Configuración");
      await button("Apariencia").click();
    };
    const css = (el, property) =>
      el.evaluate(
        (node, prop) => getComputedStyle(node).getPropertyValue(prop).trim(),
        property,
      );
    const app = page.locator(".agenda-app");
    const card = (title) =>
      page.locator(".av-event").filter({ hasText: title });
    await card(event.title).waitFor();
    assert.equal(await css(app, "--palette-accent"), brand.accent);
    assert.equal(await css(card(urgent.title), "--event-color"), brand.urgent);
    assert.equal(await css(card(civil.title), "--event-color"), brand.civil);
    assert.ok(parseFloat(await css(app, "font-size")) >= 18);
    assert.ok(
      parseFloat(await css(button("Nueva cita").first(), "font-size")) >= 16,
    );
    assert.ok(
      parseFloat(
        await css(page.locator(".av-rail nav button").first(), "height"),
      ) >= 48,
    );
    assert.ok(
      parseFloat(
        await css(card(event.title).getByRole("button"), "font-size"),
      ) >= 18,
    );
    const layout = () =>
      page.evaluate(() => {
        const selectors = [
          ".av-rail",
          ".av-logo",
          ".av-rail nav",
          ".av-rail button",
          ".av-rail svg",
          "main.workspace",
          ".calendar-heading h2",
          ".calendar-heading-actions > *",
          ".av-welcome",
          ".av-welcome h3",
          ".av-welcome p",
          ".av-mascot",
          ".av-calendar-layout",
          ".av-picker",
          ".av-picker-head",
          ".av-picker-grid button",
          ".calendar-surface",
          ".calendar-toolbar",
          ".calendar-period strong",
          ".calendar-controls button",
          ".calendar-range",
          ".av-event",
          ".calendar-empty-day",
          ".calendar-week-scroll",
          ".calendar-month",
        ];
        return Array.from(
          document.querySelectorAll(selectors.join(",")),
          (el) => {
            const style = getComputedStyle(el);
            const { x, y, width, height } = el.getBoundingClientRect();
            return {
              element: el.getAttribute("class") || el.tagName,
              text: el.textContent,
              box: [x + scrollX, y + scrollY, width, height],
              font: style.font,
              spacing: style.letterSpacing,
              radius: style.borderRadius,
            };
          },
        );
      });
    const toggle = page.getByRole("switch", { name: "Modo oscuro" });
    const sameLayout = async () => {
      // Compare both themes in the same saved state, after the debounced write.
      await page
        .getByText("Guardando color…")
        .first()
        .waitFor({ state: "detached" });
      const before = await layout();
      const color = await css(app, "background-color");
      await toggle.press("Enter");
      assert.notEqual(await css(app, "background-color"), color);
      assert.deepEqual(await layout(), before);
    };
    const themeCookie = async () =>
      (await page.context().cookies()).find(
        (c) => c.name === "__Host-agenda-theme",
      );
    await nav("Configuración");
    const selector = page.getByLabel(/^Tema/);
    await selector.selectOption("light");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await mount();
    await selector.waitFor({ state: "attached" });
    assert.equal(await selector.inputValue(), "light");
    assert.equal(await css(app, "color-scheme"), "light");
    const saved = await themeCookie();
    assert.ok(saved.secure && saved.sameSite === "Strict" && saved.expires > 0);
    await toggle.press("Enter");
    await page.reload();
    await mount();
    await selector.waitFor({ state: "attached" });
    assert.equal(await selector.inputValue(), "dark");
    await selector.selectOption("auto");
    assert.equal(await themeCookie(), undefined);
    await page.emulateMedia({ colorScheme: "light" });
    await nav("Agenda");
    await card(event.title).waitFor();
    const wordmark = page.locator(".av-logo > span");
    const baseLogo = await css(wordmark, "background-image");
    await openSettings();
    await button("Bosque").press("Enter");
    assert.equal(await css(app, "--palette-accent"), brand.swatches.forest);
    assert.notEqual(await css(wordmark, "background-image"), baseLogo);
    assert.equal(await css(app, "--ds-color-primary"), brand.swatches.forest);
    await page.getByLabel("Color principal personalizado").fill("#ffffee");
    assert.notEqual(await css(app, "--palette-button"), "#ffffee");
    await page.getByLabel("Con horario", { exact: true }).fill("#a35389");
    await page.getByRole("slider").press("End");
    assert.equal(await css(app, "--palette-wash"), "12%");
    await nav("Agenda");
    assert.equal(await css(card(event.title), "--event-color"), "#a35389");
    await card(event.title).getByRole("button").click();
    const picker = page.getByLabel("Color de esta cita");
    const panels = page.locator(".appointment .assignment-panel");
    const emptyAssignments = page.getByText(
      "No hay responsables visibles en esta página.",
    );
    await picker.waitFor();
    assert.equal(await panels.count(), 1);
    await panels.getByRole("button", { name: "Responsables" }).click();
    await emptyAssignments.waitFor({ timeout: 3000 });
    for (const color of ["#bb3377", "#3355aa", "#aa1122"]) {
      await picker.fill(color);
      assert.equal(await panels.count(), 1);
      assert.equal(await emptyAssignments.count(), 1);
    }
    assert.equal(await css(card(event.title), "--event-color"), "#aa1122");
    await button("Usar color del grupo").click();
    assert.equal(await panels.count(), 1);
    assert.equal(await emptyAssignments.count(), 1);
    assert.equal(await css(card(event.title), "--event-color"), "#a35389");
    await picker.fill("#aa1122");
    const reload = async (expected) => {
      await page
        .locator(".appointment-color")
        .getByText("Guardando color…")
        .waitFor({ state: "hidden" });
      await page.reload();
      await mount();
      await nav("Agenda");
      await card(event.title).waitFor();
      await page.waitForFunction(
        ({ title, expected }) =>
          Array.from(document.querySelectorAll(".av-event")).some(
            (el) =>
              el.textContent.includes(title) &&
              getComputedStyle(el).getPropertyValue("--event-color").trim() ===
                expected,
          ),
        { title: event.title, expected },
      );
      assert.equal(await css(card(event.title), "--event-color"), expected);
    };
    await reload("#aa1122");
    assert.equal(await css(app, "--palette-accent"), "#ffffee");
    assert.equal(await css(app, "--palette-wash"), "12%");
    await card(event.title).getByRole("button").click();
    await button("Usar color del grupo").click();
    assert.equal(await css(card(event.title), "--event-color"), "#a35389");
    await reload("#a35389");
    await card(event.title).getByRole("button").click();
    rejectSave = true;
    await picker.fill("#bb3344");
    await page
      .locator(".appointment-color")
      .getByText("No se guardó el color. Vuelve a intentarlo.")
      .waitFor();
    assert.equal(await css(card(event.title), "--event-color"), "#a35389");
    rejectSave = false;
    await picker.fill("#aa1122");
    await page.keyboard.press("Escape");
    await openSettings();
    await button("Restablecer colores").click();
    assert.equal(await css(app, "--palette-accent"), brand.accent);
    assert.equal(await css(wordmark, "background-image"), baseLogo);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 320, height: 720 });
    assert.equal(await css(app, "color-scheme"), "dark");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      320,
    );
    await nav("Agenda");
    assert.equal(await css(card(event.title), "--event-color"), brand.accent);
    await page.locator(".night-lake").waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      320,
    );
    assert.ok(parseFloat(await css(app, "font-size")) >= 16);
    assert.ok(
      await page
        .locator(".av-rail nav button")
        .evaluateAll((buttons) =>
          buttons.every((el) => el.scrollWidth <= el.clientWidth),
        ),
    );
    const mobile = await layout();
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForSelector(".agenda-app:not([data-night])");
    assert.deepEqual(await layout(), mobile);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForSelector(".agenda-app[data-night]");
    await page.setViewportSize({ width: 1280, height: 800 });
    await sameLayout();
    assert.equal(await css(app, "color-scheme"), "light");
    assert.equal(await page.locator(".night-lake").count(), 1);
    await sameLayout();
    assert.equal(await css(app, "color-scheme"), "dark");
    const mountain = page.locator(".night-lake > path").nth(2);
    const blue = await css(mountain, "fill");
    await openSettings();
    await button("Bosque").click();
    await nav("Agenda");
    assert.notEqual(await css(mountain, "fill"), blue);
    assert.equal(
      new URL(await page.locator(".av-mascot").getAttribute("src"), page.url())
        .pathname,
      "/ari-compact.webp",
    );
    assert.equal(await page.locator(".calendar-empty-day").count(), 0);
    for (const [view, content] of [
      ["Semana", ".calendar-week-scroll"],
      ["Mes", ".calendar-month"],
      ["Día", ".av-welcome"],
    ]) {
      await button(view).click();
      await page.locator(content).waitFor();
      await page.locator('.calendar-days[aria-busy="false"]').waitFor();
      await sameLayout();
    }
    empty = true;
    await button("Período siguiente").click();
    await button("Agendar una cita").waitFor();
    await sameLayout();
    await button("Agendar una cita").click();
    assert.equal(
      await page
        .locator(".av-clock-fields input[type=date]")
        .first()
        .inputValue(),
      "2026-04-16",
    );
    assert.deepEqual(
      [...preferences],
      [["visual-accent", brand.swatches.forest]],
    );
    assert.deepEqual(writes, []);
    await openSettings();
    await page.getByLabel("Color principal personalizado").fill("#123456");
    await page.getByRole("slider").press("End");
    // Flush pending writes before the debounce when the page hides.
    const accentSaved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/appointment-colors/update") &&
        response.request().postDataJSON().target === "visual-accent",
    );
    const washSaved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/appointment-colors/update") &&
        response.request().postDataJSON().target === "visual-wash",
    );
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await Promise.all([accentSaved, washSaved]);
    assert.equal(preferences.get("visual-accent"), "#123456");
    assert.equal(preferences.get("visual-wash"), 12);
  } finally {
    await browser.close();
  }
});
