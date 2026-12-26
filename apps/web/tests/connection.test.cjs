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
    const theme = page.getByRole("combobox", { name: "Tema" });
    const list = page.getByRole("listbox");
    await theme.click();
    await list.waitFor();
    assert.equal(await list.getByRole("option").count(), 3);
    await page.keyboard.press("End");
    await page.keyboard.press("Escape");
    assert.equal(await theme.inputValue(), "auto");
    assert.equal(
      await theme.evaluate((el) => el === document.activeElement),
      true,
    );
    await theme.press("ArrowDown");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    assert.equal(await theme.inputValue(), "dark");
    const language = page.getByRole("combobox", { name: "Idioma" });
    await language.click();
    await list.waitFor();
    const bounds = await list.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320);
    await page.keyboard.press("e");
    await page.keyboard.press("n");
    assert.equal(
      await list.evaluate(
        (el) =>
          document.getElementById(el.getAttribute("aria-activedescendant"))
            ?.textContent,
      ),
      "English",
    );
    await list.getByRole("option", { name: "English" }).click();
    await page.getByRole("heading", { name: "We couldn’t connect" }).waitFor();
    assert.equal(
      await page
        .locator(".agenda-app")
        .evaluate((el) => getComputedStyle(el).colorScheme),
      "dark",
    );
    // A late-mounted field must remain inside the modal focus boundary and submit normally.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => {
      const dialog = document.createElement("dialog");
      dialog.innerHTML =
        '<form><label>Format<select required name="format"><option value="">Choose</option><option disabled>Archived</option><option value="video">Video</option></select></label><button type="button">Next</button></form>';
      document.querySelector(".agenda-app").append(dialog);
      dialog.showModal();
    });
    const format = page.getByRole("combobox", { name: "Format" });
    await format.press("Enter");
    await list.waitFor();
    await page.keyboard.press("Escape");
    assert.ok(await page.getByRole("dialog").isVisible());
    await format.click();
    await list.waitFor();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(
      await format.evaluate((el) => new FormData(el.form).get("format")),
      "video",
    );
    await format.click();
    await list.waitFor();
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement.textContent),
      "Next",
    );
    await page.locator("dialog").evaluate((el) => el.remove());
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
