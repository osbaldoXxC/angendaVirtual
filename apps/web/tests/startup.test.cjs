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
    const main = built.output.find((file) => file.name === "main");
    assert.ok(Buffer.byteLength(main.code) < 500_000);
    assert.ok(main.imports.some((path) => path.includes("react-runtime-")));
    const mainGate = Promise.withResolvers();
    let gate = Promise.withResolvers();
    const origin = "https://startup.test";
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const path = url.pathname;
      requests.push(path);
      if (path === "/" + main.fileName) await mainGate.promise;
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
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const visible = !!document.querySelector("#app-startup:not([hidden])");
        if (visible) window.shownAt ??= performance.now();
        else if (window.shownAt !== undefined)
          window.dismissedAt ??= performance.now();
      }).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["hidden"],
      });
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(origin + "/?seccion=avisos", {
      waitUntil: "domcontentloaded",
    });
    const splash = page.locator("#app-startup");
    await splash.waitFor();
    assert.equal(await page.locator("#root").evaluate((el) => el.inert), true);
    const mascot = splash.locator("img");
    await mascot.evaluate((img) => img.decode());
    const beforeMain = await mascot.boundingBox();
    mainGate.resolve();
    await page.locator(".agenda-app").waitFor({ state: "attached" });
    assert.deepEqual(await mascot.boundingBox(), beforeMain);
    await page.waitForFunction(
      () => document.querySelector("#app-startup progress")?.value > 0,
    );
    const ari = splash.locator("img");
    await ari.evaluate((img) => img.decode());
    assert.equal(await ari.evaluate((img) => img.naturalWidth), 512);
    assert.equal(
      await page.locator(".topbar, .av-skeleton[data-shape=session]").count(),
      0,
    );
    assert.ok((await ari.getAttribute("src")).startsWith("/ari-compact.webp"));
    assert.equal(
      await splash.getByRole("status").textContent(),
      "Preparando tu agenda…",
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 568 });
    assert.equal(
      await splash.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.scrollHeight <= el.clientHeight,
      ),
      true,
    );
    assert.equal(
      await splash
        .locator("i")
        .first()
        .evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    await page.setViewportSize({ width: 1100, height: 740 });
    gate.resolve();
    await splash.waitFor({ state: "detached" });
    assert.ok(
      await page.evaluate(() => window.dismissedAt - window.shownAt >= 2000),
    );
    await page.getByText("Estás al día").waitFor();
    assert.ok(requests.some((p) => p.includes("preload.worker")));
    assert.ok(requests.includes("/ari-offline.webp"));
    assert.ok(requests.some((p) => p.includes("/Collaboration-")));
    assert.ok(requests.includes("/api/v1/appointments/list"));
    const preparedTeam = page.locator(".av-requests nav.team-tabs");
    await preparedTeam.waitFor({ state: "attached" });
    await page
      .locator(".av-agenda .calendar-days")
      .waitFor({ state: "attached" });
    assert.equal(await preparedTeam.isVisible(), false);
    for (const path of [
      "appointment-search/",
      "appointments/civil/range/",
      "change-requests/",
      "profile/",
      "reminder-preferences/",
    ]) {
      assert.ok(
        requests.some((p) => p.startsWith("/api/v1/" + path)),
        path,
      );
    }
    const scripts = () => requests.filter((url) => url.endsWith(".js"));
    const warmedScripts = scripts();
    const teamNode = await preparedTeam.elementHandle();
    const rail = await page.locator(".av-rail").elementHandle();
    await nav("Agenda");
    await page.locator(".calendar-empty-day").waitFor();
    await nav("Equipo");
    await page.locator(".av-requests .team-empty").first().waitFor();
    assert.ok(
      await teamNode.evaluate(
        (el) => el === document.querySelector(".av-requests nav.team-tabs"),
      ),
    );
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
    const reads = () =>
      requests.filter((p) => p === "/api/v1/change-requests/").length;
    const before = reads();
    await nav("Equipo");
    await page.locator(".av-requests .team-empty").first().waitFor();
    assert.equal(reads(), before);
    assert.deepEqual(scripts(), warmedScripts);
    assert.ok(
      await teamNode.evaluate(
        (el) => el === document.querySelector(".av-requests nav.team-tabs"),
      ),
    );
    await nav("Agenda");
    await page.getByRole("button", { name: "Mes", exact: true }).click();
    await page.locator('.calendar-month[aria-busy="false"]').waitFor();
    const visibility = (state) =>
      page.evaluate((value) => {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, state);
    await visibility("hidden");
    await page.locator(".workspace").waitFor({ state: "detached" });
    await visibility("visible");
    await page.locator('.calendar-month[aria-busy="false"]').waitFor();
    assert.equal(await splash.count(), 0);
    await nav("Avisos");
    await page.getByText("Estás al día").waitFor();
    requests.length = 0;
    await page.addInitScript(() => {
      const idle = new Map();
      let id = 0;
      window.requestIdleCallback = (callback) => {
        idle.set(++id, callback);
        return id;
      };
      window.cancelIdleCallback = (key) => idle.delete(key);
      window.resumeIdle = () => {
        for (const callback of idle.values()) callback();
        idle.clear();
      };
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
    await page.evaluate(() => window.resumeIdle());
    await preparedTeam.waitFor({ state: "attached" });
    assert.equal(await preparedTeam.isVisible(), false);
    assert.equal(requests.filter((path) => path.startsWith("/api/")).length, 2);
    gate = Promise.withResolvers();
    requests.length = 0;
    await page.reload({ waitUntil: "domcontentloaded" });
    await splash.waitFor();
    assert.equal(
      await page.locator(".topbar, .av-skeleton[data-shape=session]").count(),
      0,
    );
    assert.ok(!requests.some((p) => p.includes("preload.worker")));
    await page.waitForFunction(() => performance.now() - window.shownAt > 2100);
    assert.ok(await splash.isVisible());
    assert.equal(await page.locator("#root").evaluate((el) => el.inert), true);
    gate.resolve();
    await page.getByText("Estás al día").waitFor();
    await splash.waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
