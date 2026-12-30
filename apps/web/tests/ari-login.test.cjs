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
      hasTouch: true,
      reducedMotion: "reduce",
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
      if (
        pathname === "/agenda-virtual.webp" ||
        pathname === "/agenda-mark.webp"
      )
        return route.fulfill({ path: join(root, "public", pathname) });
      if (pathname === "/ari-compact.webp")
        return route.fulfill({ path: join(root, "public/ari-compact.webp") });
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
        "theme-tokens",
        "ui-primitives",
        "appearance",
      ]
        .map((name) => readFileSync(join(root, "src/" + name + ".css"), "utf8"))
        .join("\n"),
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const image = page.locator(".ari-portrait img");
    const scene = page.locator(".ari-scene");
    const panel = page.locator(".auth-panel");
    await scene.locator(".ari-moon").waitFor();
    assert.ok((await scene.boundingBox()).x < (await panel.boundingBox()).x);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollHeight),
      800,
    );
    const scheme = () =>
      page
        .locator(".agenda-app")
        .evaluate((el) => getComputedStyle(el).colorScheme);
    assert.equal(await scheme(), "dark");
    await page.locator(".settings select").last().selectOption("light");
    assert.equal(await scheme(), "light");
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
    const assertMoving = async () => {
      await page.locator(".ari-arm").waitFor();
      const parts = [".ari-arm", ".ari-tail"];
      const initial = await page.evaluate(
        (selectors) =>
          selectors.map(
            (selector) =>
              getComputedStyle(document.querySelector(selector)).transform,
          ),
        parts,
      );
      await page.waitForFunction(
        ({ parts, initial }) =>
          parts.every(
            (selector, i) =>
              getComputedStyle(document.querySelector(selector)).transform !==
              initial[i],
          ),
        { parts, initial },
      );
    };
    assert.equal(await page.locator(".ari-scene button").count(), 0);
    await assertMoving();
    const eyes = page.locator(".ari-open > g");
    const pupil = eyes.locator("ellipse").first();
    await page.mouse.move(20, 370);
    const settle = () =>
      eyes.evaluate((el) =>
        Promise.all(
          el
            .getAnimations()
            .filter((a) => a instanceof CSSTransition)
            .map((a) => a.finished),
        ),
      );
    await settle();
    const left = await pupil.boundingBox();
    await page.mouse.move(1000, 370);
    await settle();
    const right = await pupil.boundingBox();
    assert.ok(right.x - left.x > 15);
    assert.match(await eyes.getAttribute("transform"), /translate/);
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
    assert.equal(await scheme(), "dark");
    assert.ok((await scene.boundingBox()).y < (await panel.boundingBox()).y);
    const portrait = page.locator(".ari-portrait");
    const animations = () =>
      portrait.evaluate((el) =>
        el.getAnimations({ subtree: true }).map((a) => a.animationName),
      );
    await assertMoving();
    await page.setViewportSize({ width: 390, height: 820 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await assertMoving();
    // Idle gaze resumes when the pointer stops driving the pupils.
    await page.waitForFunction(
      () => !document.querySelector(".ari-open > g").hasAttribute("transform"),
    );
    const names = await animations();
    for (const name of [
      "ari-look",
      "ari-wave",
      "ari-wrist",
      "ari-blink",
      "ari-swish",
      "ari-bow",
      "ari-lick",
    ])
      assert.ok(names.includes(name), name);
    await page.touchscreen.tap(350, 150);
    assert.match(await eyes.getAttribute("transform"), /translate/);
    const pose = async (time) =>
      portrait.evaluate((el, time) => {
        for (const animation of el.getAnimations({ subtree: true }))
          animation.currentTime = time;
        const matrix = (part) =>
          getComputedStyle(el.querySelector(part)).transform;
        return {
          arm: matrix(".ari-arm"),
          tail: matrix(".ari-tail"),
          head: matrix(".ari-head"),
          tongue: el.querySelector(".ari-tongue").getBoundingClientRect()
            .height,
        };
      }, time);
    const wave = await pose(900);
    const swing = await pose(1900);
    assert.notEqual(wave.arm, swing.arm);
    assert.notEqual(wave.tail, swing.tail);
    const lick = await pose(6000);
    assert.notEqual(wave.head, lick.head);
    assert.ok(lick.tongue > 15 && wave.tongue < 1);
    await password.focus();
    await closed.waitFor();
    assert.deepEqual(await animations(), []);
    assert.ok(await page.locator(".ari-tongue").isHidden());
    await page.locator("input[type=email]").focus();
    await assertMoving();
    await page.getByRole("button", { name: "Create account" }).click();
    await image.waitFor({ state: "detached" });
  } finally {
    await browser.close();
  }
});
