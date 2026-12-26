const assert = require("node:assert/strict");
const { test } = require("node:test");
const { join } = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");

test("connection screen supports both themes, language, retry and manual sign-in", async () => {
  const root = join(__dirname, "..");
  const { outputFiles } = await build({
    entryPoints: [join(root, "src/main.tsx")],
    outdir: join(root, "dist"),
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "import.meta.env": "{}" },
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1723, height: 913 },
      colorScheme: "light",
    });
    page.setDefaultTimeout(8000);
    let checks = 0;
    const origin = "https://agenda-fixture.test";
    await page.route("**/*", (route) => {
      const { origin: host, pathname } = new URL(route.request().url());
      if (host !== origin) return route.abort();
      if (pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>',
        });
      if (
        /^\/(?:ari-offline|ari|agenda-virtual|agenda-mark)\.webp$/.test(
          pathname,
        )
      )
        return route.fulfill({ path: join(root, "public", pathname) });
      if (pathname === "/api/v1/auth/sessions") {
        checks++;
        return checks === 1 ? route.abort() : route.fulfill({ status: 503 });
      }
      return route.abort();
    });
    await page.goto(origin);
    await page.addStyleTag({
      content: outputFiles.find((f) => f.path.endsWith(".css")).text,
    });
    await page.addScriptTag({
      content: outputFiles.find((f) => f.path.endsWith(".js")).text,
    });
    await page.getByRole("heading", { name: "No pudimos conectar" }).waitFor();
    const picture = page.locator(".connection-panel img");
    await picture.evaluate((img) => img.decode());
    assert.match(await picture.getAttribute("src"), /^\/ari-offline\.webp\?v=/);
    assert.equal(await page.locator(".workspace").count(), 0);
    for (const [width, height] of [
      [1723, 913],
      [1280, 720],
      [390, 844],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollHeight <= innerHeight,
        ),
      );
    }
    await page.getByLabel("Tema").selectOption("dark");
    await page.getByLabel("Idioma").selectOption("en-US");
    await page.getByRole("heading", { name: "We couldn’t connect" }).waitFor();
    assert.equal(
      await page
        .locator(".agenda-app")
        .evaluate((el) => getComputedStyle(el).colorScheme),
      "dark",
    );
    await page.getByRole("button", { name: "Try again" }).press("Enter");
    await page.getByRole("heading", { name: "We couldn’t connect" }).waitFor();
    assert.equal(checks, 2);
    await page.getByRole("button", { name: "Go to sign-in" }).click();
    await page.getByLabel("Email address").waitFor();
    assert.equal(checks, 2);
  } finally {
    await browser.close();
  }
});
