const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");
const { build } = require("esbuild");
test("a selected private conversation survives reload and a fresh chat starts without previous messages", async () => {
  const { outputFiles } = await build({
    entryPoints: [path.resolve(__dirname, "../src/main.tsx")],
    outdir: "dist",
    write: false,
    bundle: true,
    jsx: "automatic",
    define: {
      "import.meta.env": JSON.stringify({ VITE_AGENDA_NLU_TEXT: "1" }),
    },
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 360, height: 760 },
      locale: "es-MX",
    });
    page.setDefaultTimeout(12000);
    const id = (n) => "00000000-1111-4111-8111-" + String(n).padStart(12, "0");
    const ownerId = id(100);
    const chats = Array.from({ length: 10 }, (_, index) => ({
      id: id(index),
      title: "Chat " + index,
      revision: 1,
      lastUsed: new Date(2026, 11, 21, 12, index).toISOString(),
    }));
    const submitted = [];
    const changes = [];
    await page.route("**/*", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="es"><div id="root"></div><link rel="stylesheet" href="/style.css"><script src="/main.js"></script></html>',
        });
      if (path === "/main.js" || path === "/style.css")
        return route.fulfill({
          contentType: path.endsWith(".js") ? "text/javascript" : "text/css",
          body: outputFiles.find((f) =>
            f.path.endsWith(path.endsWith(".js") ? ".js" : ".css"),
          ).text,
        });
      if (
        path === "/api/v1/ml/history/rename" ||
        path === "/api/v1/ml/history/delete"
      ) {
        const body = route.request().postDataJSON();
        changes.push(body);
        const index = chats.findIndex((c) => c.id === body.conversationId);
        if (index < 0) return route.fulfill({ status: 404 });
        if (path.endsWith("/delete")) {
          chats.splice(index, 1);
          return route.fulfill({ status: 204 });
        }
        const item = chats[index];
        if (item.revision !== body.revision)
          return route.fulfill({ status: 409 });
        item.title = body.title;
        item.revision++;
        return route.fulfill({ json: { revision: item.revision } });
      }
      if (path === "/api/v1/ml/history/recent/" + ownerId)
        return route.fulfill({ json: { conversations: chats } });
      if (path.startsWith("/api/v1/ml/history/" + ownerId + "/")) {
        const item = chats.find((c) => path.endsWith(c.id));
        return route.fulfill({
          json: {
            messages: [
              { id: id(17), role: "user", content: "hola " + item.title },
              {
                id: id(18),
                role: "assistant",
                content: "¿Qué deseas hacer con tu agenda?",
              },
            ],
          },
        });
      }
      if (path === "/api/v1/ml/") {
        submitted.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: { id: id(99) } });
      }
      if (path === "/api/v1/ml/" + id(99))
        return route.fulfill({
          json: {
            status: "SUCCEEDED",
            result: {
              status: "clarification_required",
              questions: ["¿Cuándo?"],
              conversationId: submitted.at(-1).conversationId ?? id(11),
            },
          },
        });
      return route.fulfill({
        json: {
          currentSessionId: id(42),
          ownerId,
          items: [],
          nextCursor: null,
        },
      });
    });
    await page.goto("https://agenda.invalid/?seccion=asistente");
    const select = page.locator(".chat-history select");
    await page.getByText("hola Chat 0", { exact: true }).waitFor();
    assert.equal(await select.locator("option:not([value=''])").count(), 10);
    await select.selectOption(id(7));
    await page.getByText("hola Chat 7", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("hola Chat 7", { exact: true }).waitFor();
    const input = page.locator(".assistant-entry textarea");
    await input.fill("Consulta mis citas");
    await input.press("Enter");
    await page.getByText("¿Cuándo?", { exact: true }).waitFor();
    assert.equal(submitted[0].conversationId, id(7));
    assert.equal(await page.locator(".assistant-confirm").count(), 0);
    await page
      .getByRole("button", { name: "+ Nuevo chat", exact: true })
      .click();
    await page.locator(".chat-archive").waitFor({ state: "detached" });
    await page.reload();
    await input.waitFor();
    await input.fill("Mensaje independiente");
    await input.press("Enter");
    await page.getByText("¿Cuándo?", { exact: true }).waitFor();
    assert.equal(submitted[1].conversationId, null);
    assert.equal(await page.locator(".chat-archive").count(), 0);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );
    const click = async (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Historial de chats");
    await click("Opciones de Chat 1");
    await click("Renombrar");
    const name = page.getByLabel("Nombre del chat");
    await name.fill("  ");
    assert.equal(
      await page
        .getByRole("button", { name: "Guardar", exact: true })
        .isDisabled(),
      true,
    );
    await name.fill("Plan de la semana");
    await name.press("Enter");
    await page
      .getByRole("button", { name: "Opciones de Plan de la semana" })
      .waitFor();
    assert.deepEqual(changes, [
      {
        ownerId,
        conversationId: id(1),
        revision: 1,
        title: "Plan de la semana",
      },
    ]);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    const row = page
      .locator(".chat-item")
      .filter({ hasText: "Plan de la semana" });
    await row.click();
    await page.getByText("hola Plan de la semana", { exact: true }).waitFor();
    const side = await page.locator(".chat-history").boundingBox();
    const chat = await page.locator(".assistant-conversation").boundingBox();
    assert.ok(side.x + side.width <= chat.x);
    await input.fill("Borrador");
    await click("Opciones de Chat 2");
    await click("Eliminar");
    await page.keyboard.press("Escape");
    assert.equal(changes.length, 1);
    await click("Opciones de Chat 2");
    await click("Eliminar");
    await click("Eliminar chat");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await input.inputValue(), "Borrador");
    assert.deepEqual(changes[1], {
      scope: "conversation",
      conversationId: id(2),
    });
    await click("Opciones de Plan de la semana");
    await click("Eliminar");
    await click("Eliminar chat");
    await page.locator(".chat-archive").waitFor({ state: "detached" });
    assert.deepEqual(changes[2], {
      scope: "conversation",
      conversationId: id(1),
    });
    assert.equal(await input.inputValue(), "");
    assert.equal(await row.count(), 0);
    await page.reload();
    await page.locator(".chat-item").first().waitFor();
    assert.equal(await page.locator(".chat-item").count(), 8);
    assert.equal(await page.locator(".chat-archive").count(), 0);
  } finally {
    await browser.close();
  }
});
