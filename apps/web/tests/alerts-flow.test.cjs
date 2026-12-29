const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const { join } = require("node:path");
const { chromium } = require("playwright-core");
test("Avisos groups authorized reminders and opens the selected notification without exposing identifiers", async () => {
  const bundle = buildSync({
    stdin: {
      resolveDir: join(__dirname, "../src"),
      loader: "tsx",
      contents: `
import {createRoot} from "react-dom/client";
import {NotificationInbox} from "./NotificationInbox";
import "./agenda.css";import "./calendar-design.css";import "./workspace-design.css";import "./theme-tokens.css";import "./ui-primitives.css";
const root=createRoot(document.querySelector("main"));
window.actions=[];
root.render(<div className="av-tools av-alerts"><NotificationInbox active locale="es-MX" onUnauthorized={()=>{throw Error("unauthorized")}} onCount={n=>window.count=n} onOpen={(...args)=>window.actions.push(args)} onSettings={()=>window.actions.push("settings")} onRequest={id=>window.actions.push(id)}/></div>);`,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    outdir: "out",
    logLevel: "silent",
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      timezoneId: "America/Mexico_City",
      viewport: { width: 320, height: 740 },
    });
    page.setDefaultTimeout(4500);
    const [ownerId, id, assignmentId, target, received, sent, link] = [
      1, 2, 3, 4, 5, 6, 7,
    ].map((n) => String(n).repeat(8) + "-1111-4111-8111-111111111111");
    const writes = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(new Date("2026-12-27T12:00:00Z"));
    const reminder = {
      id,
      appointmentId: target,
      title: "Revisión de planos",
      dueAt: "2026-12-27T16:00:00Z",
      startsAt: "2026-12-27T16:30:00Z",
      revision: 1,
    };
    await page.route("https://agenda.test/**", (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<html lang="es"><body><div class="agenda-app" data-ready="true"><main class="workspace" id="av-main"></main></div></body></html>',
        });
      const list = (items) =>
        route.fulfill({ json: { items, nextCursor: null } });
      if (req.method() === "POST") {
        writes.push([path, req.postDataJSON()]);
        return route.fulfill({ status: 204 });
      }
      if (path === "/api/v1/notifications/")
        return list([
          {
            id: sent,
            kind: "CHANGE_REQUEST_REJECTED",
            createdAt: "2026-12-25T15:00:00Z",
          },
          {
            id: received,
            kind: "CHANGE_REQUEST_CREATED",
            createdAt: "2026-12-27T10:00:00Z",
          },
        ]);
      if (path === "/api/v1/notifications/" + received + "/change-request")
        return route.fulfill({
          json: {
            id: link,
            appointmentId: target,
            current: {
              title: reminder.title,
              version: 1,
              reason: "Planos",
              place: "Oficina",
            },
            patch: { place: "Sala A" },
            status: "PENDING",
            reason: null,
            versionMatches: true,
          },
        });
      if (path === "/api/v1/reminders/mine") return list([reminder]);
      if (path === "/api/v1/assistant-links/")
        return list([{ role: "ASSISTANT", alias: "Luna 425172", ownerId }]);
      if (path === "/api/v1/reminders/received/owner/" + ownerId)
        return list([
          {
            ...reminder,
            id: assignmentId,
            appointmentId: sent,
            title: "Visita de obra",
            dueAt: "2026-12-28T17:00:00Z",
            startsAt: "2026-12-28T18:00:00Z",
          },
        ]);
      return route.fulfill({ status: 404 });
    });
    await page.goto("https://agenda.test/");
    for (const file of bundle.outputFiles)
      if (file.path.endsWith(".css"))
        await page.addStyleTag({ content: file.text });
      else await page.addScriptTag({ content: file.text });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const check = async () => {
      assert.doesNotMatch(
        await page.locator("body").innerText(),
        /[0-9a-f]{8}-[0-9a-f]{4}/i,
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    };
    const rows = page.locator(".av-feed-row");
    await page.getByText("Solicitud nueva").waitFor();
    assert.match(await rows.first().innerText(), /Solicitud nueva/);
    assert.equal(await page.evaluate(() => window.count), 2);
    await check();
    await rows.first().click();
    await button("Ver solicitud").click();
    assert.equal(await page.evaluate(() => window.count), 1);
    await button("Sin leer").click();
    assert.equal(await rows.count(), 1);
    await button("Recordatorios").click();
    await page.getByText("Mañana").waitFor();
    await check();
    assert.match(await rows.first().innerText(), /30 min antes/);
    await page.locator("select").selectOption(ownerId);
    assert.equal(await rows.count(), 1);
    assert.equal(await page.locator("[aria-expanded]").count(), 0);
    await rows.first().click();
    await page.locator("select").selectOption("all");
    await page.setViewportSize({ width: 1100, height: 740 });
    await page
      .locator(".agenda-app")
      .evaluate((el) => (el.dataset.theme = "dark"));
    await check();
    await button("Acciones de Revisión de planos").click();
    await button("Cancelar recordatorio").click();
    assert.equal(writes.length, 0);
    await button("Confirmar cancelación").click();
    await page.getByText("Recordatorio cancelado.").waitFor();
    assert.deepEqual(writes, [
      ["/api/v1/reminders/cancel", { reminderId: id }],
    ]);
    await button("Configurar recordatorios").click();
    assert.deepEqual(await page.evaluate(() => window.actions), [
      link,
      [sent, ownerId, false],
      "settings",
    ]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
