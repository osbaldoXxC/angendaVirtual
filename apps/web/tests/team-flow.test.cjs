const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const { join } = require("node:path");
const { chromium } = require("playwright-core");
test("Equipo filters by role and requests a change from the selected appointment without exposing keys", async () => {
  const bundle = buildSync({
    stdin: {
      resolveDir: join(__dirname, "../src"),
      loader: "tsx",
      contents: `
import {createRoot} from "react-dom/client";
import {Collaboration} from "./Collaboration";
import {SharedAgenda} from "./SharedAgenda";
import "./agenda.css";import "./calendar-design.css";import "./workspace-design.css";import "./theme-tokens.css";import "./ui-primitives.css";
const root=createRoot(document.querySelector("main"));
window.show=(team)=>{const Page=team?Collaboration:SharedAgenda;root.render(<div className={team?"av-tools av-requests":"av-tools av-shared"}><Page locale="es-MX" onUnauthorized={()=>{throw Error("unauthorized")}}/></div>)};
window.show(true);`,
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
      viewport: { width: 320, height: 740 },
    });
    page.setDefaultTimeout(4500);
    const [ownerId, id, assignmentId, target, received, sent, link] = [
      1, 2, 3, 4, 5, 6, 7,
    ].map((n) => String(n).repeat(8) + "-1111-4111-8111-111111111111");
    const writes = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const item = {
      id,
      ownerId,
      title: "Visita de obra",
      startsAt: "2099-03-05T15:00:00Z",
      endsAt: null,
      cancelledAt: null,
      completedAt: null,
      version: 4,
      reason: "Planos",
      place: "Sala A",
      address: null,
      meetingLink: null,
      phoneNumber: null,
      assignment: {
        id: assignmentId,
        acknowledgment: "pending",
        completedAt: null,
      },
      reassignmentTargets: [{ id: target, alias: "Sol 284317" }],
    };
    const requests = [
      { id: received, role: "OWNER", appointmentTitle: "Revisión de planos" },
      { id: sent, role: "REQUESTER", appointmentTitle: "Visita de obra" },
    ].map((r) => ({
      ...r,
      appointmentId: id,
      status: "PENDING",
      alias: "Luna 425172",
      expiresAt: "2099-01-01T12:00:00Z",
    }));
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
        return path === "/api/v1/change-requests/"
          ? route.fulfill({
              status: 201,
              json: { id: sent, expiresAt: requests[0].expiresAt },
            })
          : route.fulfill({ status: 204 });
      }
      if (path === "/api/v1/change-requests/") return list(requests);
      const match = requests.find(
        (r) => path === "/api/v1/change-requests/" + r.id,
      );
      if (match)
        return route.fulfill({
          json: {
            ...match,
            current: { ...item, title: match.appointmentTitle },
            patch: { place: "Sala B" },
            versionMatches: true,
          },
        });
      if (path === "/api/v1/assistant-links/")
        return list([
          {
            id: link,
            ownerId,
            assistantId: target,
            alias: "Luna 425172",
            role: "ASSISTANT",
          },
        ]);
      if (path.endsWith("/appointments")) return list([item]);
      if (path.endsWith("/appointments/" + id))
        return route.fulfill({ json: item });
      return list([]);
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
        /[a-f0-9]{8}-[a-f0-9]{4}-/i,
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    };
    await page.getByText("Revisión de planos", { exact: true }).waitFor();
    assert.equal(await page.getByText("Visita de obra").count(), 0);
    await check();
    await button("Ver detalle").click();
    await button("Aprobar solicitud").waitFor();
    assert.equal(await button("Retirar solicitud").count(), 0);
    await page.getByText("Actual: Sala A").waitFor();
    await page.getByText("Propuesto: Sala B").waitFor();
    await check();
    await page.setViewportSize({ width: 1040, height: 690 });
    await check();
    assert.ok((await page.locator(".team-detail").boundingBox()).width > 500);
    await button("Aprobar solicitud").press("Enter");
    await button("Confirmar solicitud de código").waitFor();
    assert.equal(writes.length, 0);
    await button("Volver").click();
    await page.setViewportSize({ width: 320, height: 740 });
    await button("Rechazar solicitud").click();
    await page.getByLabel("Motivo (opcional)").fill("No disponible");
    await button("Revisar acción").click();
    assert.equal(writes.length, 0);
    await button("Confirmar").click();
    await button("Cerrar").click();
    assert.deepEqual(writes.shift(), [
      "/api/v1/change-requests/" + received + "/reject",
      { reason: "No disponible" },
    ]);
    await button("Enviadas").click();
    await page.getByText("Visita de obra", { exact: true }).waitFor();
    await button("Ver detalle").click();
    await button("Retirar solicitud").waitFor();
    assert.equal(await button("Aprobar solicitud").count(), 0);
    assert.equal(await button("Rechazar solicitud").count(), 0);
    await button("Retirar solicitud").click();
    await button("Revisar acción").click();
    await button("Confirmar").click();
    await button("Cerrar").click();
    assert.deepEqual(writes.shift(), [
      "/api/v1/change-requests/" + sent + "/withdraw",
      {},
    ]);
    assert.equal(await button("Enviadas").getAttribute("aria-pressed"), "true");
    await button("Historial").click();
    await page.getByText("El historial está vacío").waitFor();
    await page.evaluate(() => window.show(false));
    await page.getByLabel("Agenda de").selectOption({ label: "Luna 425172" });
    const disclosure = page.getByText("Crear una cita o consultar fechas", {
      exact: true,
    });
    await disclosure.click();
    const create = button("Crear cita para este propietario");
    await create.click();
    const editor = page.locator("section").filter({ has: create }).last();
    await editor.getByLabel("Título", { exact: true }).fill("Prueba");
    await editor.getByLabel("Motivo", { exact: true }).fill("Revisión");
    await editor.getByLabel("Lugar", { exact: true }).fill("Oficina");
    await editor.getByLabel("Dirección", { exact: true }).fill("Calle 1");
    await editor.getByLabel("Fecha", { exact: true }).fill("2030-03-01");
    await editor.getByLabel("Hora de inicio").fill("10:00");
    await editor.getByLabel("Hora de fin").fill("09:00");
    await editor
      .getByRole("button", { name: "Crear cita", exact: true })
      .click();
    await editor.getByText("El fin debe ser posterior al inicio.").waitFor();
    await check();
    assert.equal(writes.length, 0);
    await disclosure.click();
    await page.getByRole("button", { name: /Visita de obra/ }).click();
    await button("Confirmar recibido").waitFor();
    await button("Solicitar cambio").click();
    await page.getByLabel("Nuevo lugar").fill("Sala B");
    await page.getByLabel("Zona horaria IANA").fill("UTC");
    await page.getByLabel("Nuevo inicio").fill("2032-05-25T13:15");
    await page.getByLabel("Nuevo fin").fill("2032-05-25T14:15");
    await page
      .getByLabel("Proponer otro responsable")
      .selectOption({ label: "Sol 284317" });
    await check();
    await button("Revisar acción").click();
    await page.getByText("Sol 284317", { exact: true }).waitFor();
    await check();
    await button("Confirmar").click();
    await page.getByText(/Solicitud registrada/).waitFor();
    assert.equal(writes.length, 1);
    const [path, body] = writes[0];
    assert.equal(path, "/api/v1/change-requests/");
    assert.equal(body.baseVersion, 4);
    assert.equal(body.appointmentId, id);
    assert.deepEqual(body.patch, {
      place: "Sala B",
      schedule: {
        startsAt: "2032-05-25T13:15:00+00:00",
        endsAt: "2032-05-25T14:15:00+00:00",
        timeZone: "UTC",
      },
      reassignment: { assignmentId, targetAssigneeId: target },
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
