const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { chromium } = require("playwright-core");

test("first entry warms public assets, navigation preserves the layout and reload only reads the active section", async () => {
  const { build } = await import("vite");
  const root = join(__dirname, "..");
  const built = await build({
    root,
    logLevel: "silent",
    build: { write: false },
  });
  const files = new Map(
    built.output.map((f) => [
      "/" + f.fileName,
      f.type === "chunk" ? f.code : f.source,
    ]),
  );
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 740 },
    });
    page.setDefaultTimeout(10000);
    const requests = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const gate = Promise.withResolvers();
    const origin = "https://startup.test";
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const path = url.pathname;
      requests.push(path);
      if (path.startsWith("/api/")) {
        if (path === "/api/v1/auth/sessions") await gate.promise;
        return route.fulfill({
          json: {
            currentSessionId: "test",
            calendarId: "demo",
            sessionId: "test",
            colors: [],
            items: [],
            nextCursor: null,
          },
        });
      }
      const file = path === "/" ? "/index.html" : path;
      if (files.has(file))
        return route.fulfill({
          contentType: file.endsWith(".js")
            ? "text/javascript"
            : file.endsWith(".css")
              ? "text/css"
              : "text/html",
          body: files.get(file),
        });
      if (/^\/(ari-landscapes\/)?[a-z-]+\.webp$/.test(path))
        return route.fulfill({ path: join(root, "public", path) });
      return route.fulfill({ status: 404 });
    });
    const nav = (name) =>
      page
        .locator(".av-rail nav")
        .getByRole("button", { name, exact: true })
        .click();
    await page.goto(origin + "/?seccion=avisos", {
      waitUntil: "domcontentloaded",
    });
    const splash = page.locator("#app-startup");
    await splash.waitFor();
    assert.equal(await page.locator("#root").evaluate((el) => el.inert), true);
    await page.waitForFunction(
      () => document.querySelector("#app-startup progress")?.value > 0,
    );
    gate.resolve();
    await splash.waitFor({ state: "detached" });
    await page.getByText("Estás al día").waitFor();
    assert.ok(requests.some((p) => p.includes("preload.worker")));
    assert.ok(requests.includes("/ari-offline.webp"));
    assert.ok(requests.some((p) => p.includes("/Collaboration-")));
    assert.ok(!requests.includes("/api/v1/appointments/list"));
    const rail = await page.locator(".av-rail").elementHandle();
    await nav("Agenda");
    await page.locator(".calendar-empty-day").waitFor();
    await nav("Equipo");
    await page.locator(".av-requests .team-empty").first().waitFor();
    await page.goBack();
    await page.locator(".calendar-empty-day").waitFor();
    assert.ok(
      await rail.evaluate((el) => el === document.querySelector(".av-rail")),
    );
    assert.equal(
      requests.filter((p) => p === "/api/v1/appointment-search/").length,
      1,
    );
    assert.equal(
      requests.filter((p) => p === "/api/v1/auth/sessions").length,
      1,
    );
    await nav("Avisos");
    await page.getByText("Estás al día").waitFor();
    requests.length = 0;
    await page.addInitScript(() => {
      window.shown = false;
      new MutationObserver(() => {
        if (document.querySelector("#app-startup:not([hidden])"))
          window.shown = true;
      }).observe(document, {
        attributes: true,
        subtree: true,
        childList: true,
      });
    });
    await page.reload();
    await page.getByText("Estás al día").waitFor();
    assert.equal(await page.evaluate(() => window.shown), false);
    assert.ok(
      !requests.some((p) =>
        /preload\.worker|\/Collaboration-|\/SharedAgenda-|ari-offline/.test(p),
      ),
    );
    assert.deepEqual(
      requests.filter((p) => p.startsWith("/api/")),
      ["/api/v1/auth/sessions", "/api/v1/notifications/"],
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
