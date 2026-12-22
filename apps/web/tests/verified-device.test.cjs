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
const bundle = esbuild.buildSync({
  entryPoints: [join(web, "src/main.tsx")],
  jsx: "automatic",
  loader: { ".css": "empty" },
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
  outfile: join(web, "w01.js"),
  sourcemap: measuring ? "external" : false,
});
const mount = measuring
  ? require("./w01-coverage.cjs")(bundle)
  : async (page) => {
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
    };
const html = readFileSync(join(web, "index.html"), "utf8").replace(
  /<script[^>]*><\/script>/,
  "",
);

test("a remembered installation without a session keeps every private section locked", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    const origin = "https://agenda-fixture.test";
    await page
      .context()
      .addCookies([
        {
          name: "__Host-agenda_verified",
          value: "A".repeat(43),
          url: origin + "/",
          httpOnly: true,
          secure: true,
          sameSite: "Strict",
        },
      ]);
    const calls = [];
    await page.route(origin + "/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({ contentType: "text/html", body: html });
      if (path.startsWith("/api/")) calls.push(path);
      return route.fulfill({ status: 401 });
    });
    for (const section of [
      "agenda",
      "solicitudes",
      "avisos",
      "asistente",
      "configuracion",
    ]) {
      calls.length = 0;
      await page.goto(origin + "/?seccion=" + section);
      await mount(page);
      await page.locator("input[type=password]").waitFor({ timeout: 10000 });
      assert.equal(
        await page.locator(".workspace,.av-rail,.chat-history").count(),
        0,
        section,
      );
      assert.deepEqual(
        calls,
        ["/api/v1/auth/sessions", "/api/v1/auth/refresh"],
        section,
      );
    }
  } finally {
    await browser.close();
  }
});
