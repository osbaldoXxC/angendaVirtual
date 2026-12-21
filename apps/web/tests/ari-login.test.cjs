const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { readFileSync } = require("node:fs");
const { chromium } = require("playwright-core");
const esbuild = require("esbuild");

test("Ari reacts to the pointer and password without changing sign-in", async () => {
  const root = join(__dirname, "..");
  const bundle = esbuild.buildSync({
    entryPoints: [join(root, "src/main.tsx")],
    bundle: true,
    define: { "import.meta.env": "{}" },
    write: false,
    jsx: "automatic",
    loader: { ".css": "empty" },
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    page.setDefaultTimeout(6000);
    const origin = "https://agenda-fixture.test";
    await page.route("**/*", (route) => {
      const { pathname, origin: host } = new URL(route.request().url());
      if (host !== origin) return route.abort();
      if (pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: readFileSync(join(root, "index.html"), "utf8").replace(
            /<script[^>]*><\/script>/,
            "",
          ),
        });
      if (pathname === "/agenda-virtual.webp")
        return route.fulfill({
          path: join(root, "public/agenda-virtual.webp"),
        });
      if (pathname === "/ari.png")
        return route.fulfill({ path: join(root, "public/ari.png") });
      return route.fulfill({ status: 401 });
    });
    await page.goto(origin);
    await page.addStyleTag({
      content: [
        "agenda",
        "calendar-design",
        "appointment-form",
        "assistant-design",
        "workspace-design",
      ]
        .map((name) => readFileSync(join(root, "src/" + name + ".css"), "utf8"))
        .join("\n"),
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const image = page.locator(".ari-portrait img");
    await image.waitFor();
    await page
      .getByRole("img", { name: "Agenda Virtual" })
      .evaluate((img) => img.decode());
    await image.evaluate((img) => img.decode());
    const alpha = await page.locator(".brand img").evaluate((img) => {
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(img, 0, 0, 300, 100);
      return [
        ctx.getImageData(1, 1, 1, 1).data[3],
        ctx.getImageData(46, 69, 1, 1).data[3],
      ];
    });
    assert.equal(alpha[0], 0);
    assert.ok(alpha[1] > 240);
    const eyes = page.locator(".ari-open > g");
    await page.mouse.move(1000, 370);
    assert.match(await eyes.getAttribute("transform"), /translate/);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(
      () => !document.querySelector(".ari-open > g").hasAttribute("transform"),
    );
    await page.mouse.move(100, 350);
    assert.equal(await eyes.getAttribute("transform"), null);
    const password = page.locator('input[autocomplete="current-password"]');
    await password.focus();
    const closed = page.locator(".ari-closed");
    await closed.waitFor();
    await page.getByRole("button", { name: "Mostrar contraseña" }).click();
    assert.equal(await password.getAttribute("type"), "text");
    await page.locator("input[type=email]").focus();
    assert.ok(await closed.isVisible());
    await page.getByRole("button", { name: "Ocultar contraseña" }).click();
    await page.locator("input[type=email]").focus();
    assert.equal(await password.getAttribute("type"), "password");
    assert.ok(await closed.isHidden());
    await page.locator(".settings select").first().selectOption("en-US");
    await page.locator(".settings select").last().selectOption("dark");
    await page.getByRole("button", { name: "Show password" }).waitFor();
    for (const width of [851, 390, 320]) {
      await page.setViewportSize({ width, height: 760 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await page.getByRole("button", { name: "Create account" }).click();
    await image.waitFor({ state: "detached" });
  } finally {
    await browser.close();
  }
});
