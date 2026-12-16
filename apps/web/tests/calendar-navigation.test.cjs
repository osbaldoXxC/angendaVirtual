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
const html =
  '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>';

test("monthly navigation localizes weekdays, uses memory-only theme and adapts without dropping dates", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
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
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
