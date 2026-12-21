const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

test("chat sends text, edits and only applies the reviewed proposal after explicit confirmation", async () => {
  const root = path.resolve(__dirname, "..");
  const { outputFiles } = await esbuild.build({
    entryPoints: [path.join(root, "src/main.tsx")],
    outdir: path.join(root, "dist"),
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    define: {
      "import.meta.env": JSON.stringify({ VITE_AGENDA_NLU_TEXT: "1" }),
    },
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      locale: "es-MX",
      timezoneId: "America/Mexico_City",
      viewport: { width: 1220, height: 820 },
    });
    page.setDefaultTimeout(8000);
    const requests = [],
      actions = [];
    const id = "11111111-1111-4111-8111-111111111111";
    let loads = 0;
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      const endpoint = url.pathname;
      if (endpoint === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="es"><body><div id="root"></div></body></html>',
        });
      if (endpoint === "/api/v1/appointments/list") loads++;
      if (endpoint === "/api/v1/ml/") {
        requests.push(request.postDataJSON().text);
        return route.fulfill({ status: 201, json: { id } });
      }
      if (endpoint === "/api/v1/ml/" + id) {
        if (requests.at(-1) === "hola")
          return route.fulfill({
            json: {
              status: "SUCCEEDED",
              result: {
                status: "clarification_required",
                questions: ["¿Qué deseas hacer con tu agenda?"],
              },
            },
          });
        return route.fulfill({
          json: {
            status: "SUCCEEDED",
            result: {
              status: "review",
              views: [
                {
                  proposalId: id,
                  action: "CREATE_EVENT",
                  scope: "OWN",
                  expiresAt: Date.now() + 60000,
                  fields: {
                    title: "Taller",
                    place: "Oficina",
                    reason: "Planificación",
                    modality: "VIRTUAL",
                    startsAt: "2028-05-20T10:00:00-06:00",
                    timeZone: "America/Mexico_City",
                    visibility: "PRIVATE",
                    priority: "NORMAL",
                  },
                },
              ],
            },
          },
        });
      }
      if (endpoint.endsWith("/click")) {
        actions.push(request.postDataJSON());
        return route.fulfill({ json: { status: "created" } });
      }
      return route.fulfill({
        json: {
          currentSessionId: id,
          ownerId: id,
          calendarId: id,
          items: [],
          nextCursor: null,
        },
      });
    });
    await page.goto("https://agenda.invalid/");
    const mount = async () => {
      await page.addStyleTag({
        content: outputFiles.find((f) => f.path.endsWith(".css")).text,
      });
      await page.addScriptTag({
        content: outputFiles.find((f) => f.path.endsWith(".js")).text,
      });
    };
    await mount();
    const button = (name) => page.getByRole("button", { name });
    await page
      .locator(".av-rail nav")
      .getByRole("button", { name: "Asistente" })
      .click();
    await button("Opciones del mensaje").click();
    assert.equal(
      await page.getByLabel("Zona horaria IANA").inputValue(),
      "America/Mexico_City",
    );
    await button("Opciones del mensaje").click();
    const field = page.getByLabel("Instrucción en español");
    await field.fill("Agenda un taller");
    await field.press("Shift+Enter");
    assert.equal(requests.length, 0);
    await field.press("End");
    await field.press("Enter");
    const confirm = button("Confirmar cita");
    await confirm.waitFor();
    assert.equal(await field.inputValue(), "");
    assert.equal(
      await page.locator(".assistant-user-message").innerText(),
      "Agenda un taller",
    );
    assert.deepEqual(actions, []);
    await button("Editar").click();
    assert.equal(await field.inputValue(), "Agenda un taller");
    assert.equal(
      await field.evaluate((e) => e === document.activeElement),
      true,
    );
    assert.equal(await confirm.count(), 0);
    await field.fill("Agenda un taller a las diez");
    await button("Enviar mensaje").click();
    await confirm.waitFor();
    assert.equal(requests.length, 2);
    assert.deepEqual(actions, []);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 760 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
    const before = loads;
    await Promise.all([
      page.waitForResponse(
        (r) => new URL(r.url()).pathname === "/api/v1/appointments/list",
      ),
      page.waitForResponse((r) =>
        new URL(r.url()).pathname.startsWith(
          "/api/v1/appointments/civil/range/",
        ),
      ),
      confirm.click(),
    ]);
    await page.getByText("Operación aplicada.", { exact: true }).waitFor();
    assert.deepEqual(actions, [{ action: "confirm", proposalId: id }]);
    assert.equal(await confirm.count(), 0);
    assert.ok(loads > before);
    await page.getByRole("button", { name: "Cerrar", exact: true }).click();
    assert.equal(await page.locator(".assistant-user-message").count(), 0);
    const navigate = async (name) =>
      page
        .locator(".av-rail nav")
        .getByRole("button", { name, exact: true })
        .click();
    await navigate("Asistente");
    const question = page.getByText("¿Qué deseas hacer con tu agenda?", {
      exact: true,
    });
    await field.fill("hola");
    await field.press("Enter");
    assert.equal(await field.inputValue(), "");
    await field.fill("sig");
    await question.waitFor();
    assert.equal(await field.inputValue(), "sig");
    await field.fill("");
    assert.equal(await question.isVisible(), true);
    assert.equal(
      await page.locator(".assistant-user-message").innerText(),
      "hola",
    );
    await field.fill("hola");
    await button("Enviar mensaje").click();
    await question.nth(1).waitFor();
    assert.equal(await field.inputValue(), "");
    assert.deepEqual(
      await page.locator(".assistant-user-message").allTextContents(),
      ["hola", "hola"],
    );
    assert.equal(
      await page
        .getByText("Pedí más información para entender el mensaje.")
        .count(),
      0,
    );
    assert.equal(new URL(page.url()).search, "?seccion=asistente");
    await navigate("Avisos");
    assert.equal(new URL(page.url()).search, "?seccion=avisos");
    await page.goBack();
    await field.waitFor();
    assert.equal(await question.count(), 2);
    await page.goForward();
    await page.locator('[data-page="alerts"]').waitFor();
    await page.reload();
    await mount();
    await page.locator('[data-ready="true"][data-page="alerts"]').waitFor();
    await navigate("Asistente");
    await page.reload();
    await mount();
    await field.waitFor();
    assert.equal(await page.locator(".assistant-user-message").count(), 0);
    assert.deepEqual(actions, [{ action: "confirm", proposalId: id }]);
  } finally {
    await browser.close();
  }
});
