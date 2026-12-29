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

test("password recovery in a narrow viewport requires matching passwords and a valid code", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 375, height: 720 },
      locale: "es-MX",
    });
    page.setDefaultTimeout(8000);
    const origin = "https://agenda-fixture.test";
    let attempts = 0;
    await page.route(origin + "/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({ contentType: "text/html", body: html });
      if (path.endsWith("/reset/start")) return route.fulfill({ status: 202 });
      if (path.endsWith("/reset/confirm"))
        return route.fulfill({ status: ++attempts === 1 ? 403 : 204 });
      return route.fulfill({ status: 401 });
    });
    await page.goto(origin + "/");
    await mount(page);
    const click = (name) => page.getByRole("button", { name }).click();
    await click(/Olvidaste/);
    await page.getByLabel("Correo electrónico").fill("qa.baldo@example.test");
    await click("Enviar código");
    await page.getByLabel("Código de recuperación").fill("ABCDEFGH");
    assert.ok(
      await page.getByRole("button", { name: /Solicitar otro/ }).isDisabled(),
    );
    await page.getByLabel(/Nueva contraseña/).fill("Password-example-01");
    await page.getByLabel("Confirmar contraseña").fill("Password-example-02");
    await click("Guardar contraseña");
    await page.getByText(/no coinciden/).waitFor();
    assert.equal(attempts, 0);
    await page.getByLabel("Confirmar contraseña").fill("Password-example-01");
    await click("Guardar contraseña");
    await page.getByText(/Revisa el código/).waitFor();
    await page.getByLabel("Código de recuperación").fill("ABCD2345");
    await click("Guardar contraseña");
    await page.getByText(/Cerramos las sesiones/).waitFor();
    await click(/Volver al inicio/);
    await page.getByRole("button", { name: /Olvidaste/ }).waitFor();
    assert.equal(await page.locator("input[type=password]").inputValue(), "");
  } finally {
    await browser.close();
  }
});
