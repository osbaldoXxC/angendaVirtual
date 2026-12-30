const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright-core");
const { randomUUID } = require("node:crypto");

test("profile keeps unique handles, previews a cropped WebP and shows accepted collaborators", async () => {
  const root = join(__dirname, "..");
  const { outputFiles } = await build({
    entryPoints: [join(root, "src/main.tsx")],
    outdir: join(root, "dist"),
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
      viewport: { width: 1280, height: 890 },
      colorScheme: "light",
    });
    page.setDefaultTimeout(10000);
    const origin = "https://profile.test",
      sessionId = randomUUID();
    let profile = { sessionId, version: 0, username: null, photo: null },
      upload;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let revoked = false,
      directoryReads = 0,
      writes = 0;
    const save = Promise.withResolvers();
    const directory = Promise.withResolvers();
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const path = url.pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>',
        });
      if (path === "/api/v1/profile/") return route.fulfill({ json: profile });
      if (path === "/api/v1/profile/update") {
        const data = route.request().postDataJSON();
        writes++;
        if (data.username === "ana_lopez") await save.promise;
        if (data.username === "ocupado") return route.fulfill({ status: 409 });
        upload = data;
        profile = { ...profile, ...data, version: data.version + 1 };
        return route.fulfill({ status: 204 });
      }
      if (path === "/api/v1/assistant-links/") {
        directoryReads++;
        if (revoked) {
          await directory.promise;
          return route.fulfill({ json: { items: [], nextCursor: null } });
        }
        return route.fulfill({
          json: {
            items: [
              {
                id: randomUUID(),
                ownerId: randomUUID(),
                assistantId: randomUUID(),
                role: "OWNER",
                alias: "@ana_lopez",
                thumbnail: profile.photo,
              },
            ],
            nextCursor: null,
          },
        });
      }
      if (path.endsWith(".webp"))
        return route.fulfill({ path: join(root, "public", path) });
      return route.fulfill({
        json: {
          currentSessionId: sessionId,
          sessionId,
          colors: [],
          items: [],
          nextCursor: null,
        },
      });
    });
    const mount = async () => {
      await page.goto(origin + "/?seccion=configuracion");
      await page.addStyleTag({
        content: outputFiles.find((f) => f.path.endsWith(".css")).text,
      });
      await page.addScriptTag({
        content: outputFiles.find((f) => f.path.endsWith(".js")).text,
      });
      await btn("Mi perfil").click();
    };
    const btn = (name) => page.getByRole("button", { name, exact: true });
    await mount();
    const input = page.getByLabel("Nombre de usuario", { exact: true });
    await input.focus();
    await page.keyboard.insertText("@abcdefghijklmnopqrstuvwx");
    assert.equal(await input.inputValue(), "abcdefghijklmnopqrstuvwx");
    assert.ok(await btn("Guardar cambios").isEnabled());
    await page.keyboard.insertText("y");
    await page.getByText(/supera los 24/).waitFor();
    assert.ok(await btn("Guardar cambios").isDisabled());
    await input.fill("ocupado");
    await btn("Guardar cambios").click();
    await page.getByText(/ya está ocupado/).waitFor();
    assert.ok(await btn("Guardar cambios").isDisabled());
    await input.press("Enter");
    assert.equal(writes, 1);
    await input.fill("Ana_Lopez");
    assert.ok(await btn("Guardar cambios").isEnabled());
    const file = page.locator(".personal-profile input[type=file]");
    await file.setInputFiles({
      name: "falso.png",
      mimeType: "image/png",
      buffer: Buffer.from("invalid"),
    });
    await page.getByText(/No se pudo leer la foto/).waitFor();
    const png = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 820;
      c.height = 540;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ff0000";
      ctx.fillRect(0, 0, 820, 540);
      ctx.fillStyle = "#317575";
      ctx.fillRect(140, 0, 540, 540);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 180px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("AL", 410, 329);
      return c.toDataURL().split(",")[1];
    });
    await file.setInputFiles({
      name: "ana.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });
    const photo = page.locator(".profile-portrait img");
    await photo.waitFor();
    await photo.evaluate((img) => img.decode());
    assert.deepEqual(
      await photo.evaluate((img) => [
        img.naturalWidth,
        img.naturalHeight,
        img.src.startsWith("data:image/webp;base64,"),
      ]),
      [512, 512, true],
    );
    await btn("General").click();
    await btn("Mi perfil").click();
    assert.equal(await input.inputValue(), "ana_lopez");
    assert.ok(await photo.isVisible());
    await btn("Guardar cambios").click();
    await btn("General").click();
    await btn("Mi perfil").click();
    assert.ok(await input.isDisabled());
    save.resolve();
    await page.getByText("Perfil guardado.").waitFor();
    assert.equal(await input.inputValue(), "ana_lopez");
    assert.equal(upload.username, "ana_lopez");
    assert.equal(upload.sessionId, sessionId);
    assert.ok(Buffer.from(upload.photo, "base64").length <= 131072);
    await mount();
    await photo.waitFor();
    assert.equal(await input.inputValue(), "ana_lopez");
    await page.setViewportSize({ width: 320, height: 760 });
    await page.emulateMedia({ colorScheme: "dark" });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      320,
    );
    await btn("Equipo").click();
    await btn("Colaboradores").click();
    await page.getByText("@ana_lopez", { exact: true }).first().waitFor();
    await page
      .locator(".team-photo")
      .first()
      .evaluate((img) => img.decode());
    revoked = true;
    await btn("Avisos").click();
    const reread = page.waitForRequest((r) =>
      r.url().endsWith("/assistant-links/"),
    );
    await btn("Equipo").click();
    await reread;
    assert.equal(await page.locator(".team-photo").count(), 0);
    assert.equal(
      await page.getByText("@ana_lopez", { exact: true }).count(),
      0,
    );
    directory.resolve();
    await page.getByText("Aún no tienes colaboradores").waitFor();
    assert.equal(directoryReads, 2);
    assert.equal(await btn("Revocar acceso").count(), 0);
    await btn("Configuración").click();
    await btn("Quitar foto").click();
    await btn("Guardar cambios").click();
    await page.getByText("Perfil guardado.").waitFor();
    assert.equal(upload.photo, null);
    assert.equal(upload.version, 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
