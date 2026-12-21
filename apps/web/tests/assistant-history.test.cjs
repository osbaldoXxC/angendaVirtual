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
      lastUsed: new Date(2026, 11, 21, 12, index).toISOString(),
    }));
    const submitted = [];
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
  } finally {
    await browser.close();
  }
});
