import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { chromium } from "playwright-core";
import { test } from "vitest";
import {
  instantMatchesZone,
  timedAppointmentInputSchema,
} from "../../backend/src/timed-appointment-service";

const origin = "https://agenda.test";
const calendarId = "11111111-1111-4111-8111-111111111111";
const appointment = {
  id: "22222222-2222-4222-8222-222222222222",
  calendarId,
  version: 7,
  title: "Consulta",
  reason: "Prueba",
  place: "Sala",
  modality: "VIRTUAL",
  priority: "NORMAL",
  visibility: "PRIVATE",
  timeZone: "America/New_York",
  startsAt: "2027-11-07T05:45:00.123Z",
  endsAt: "2027-11-07T06:15:00.000Z",
};

const script = buildSync({
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client";
      import { AppointmentEditor } from "./src/AppointmentEditor";
      const ignore = () => {};
      createRoot(document.querySelector("#app")).render(
        <AppointmentEditor {...window.props} onClose={ignore}
          onUnauthorized={ignore} onChanged={()=>{window.changes=(window.changes??0)+1;}} />
      );
    `,
    resolveDir: join(import.meta.dirname, ".."),
    loader: "tsx",
  },
  jsx: "automatic",
  bundle: true,
  write: false,
}).outputFiles[0].text;

test(
  "editor validates local times against the A05 contract and preserves both offsets across a clock change",
  { timeout: 60000 },
  async () => {
    const browser = await chromium.launch({
      channel: "msedge",
      headless: true,
    });
    try {
      const page = await browser.newPage({ timezoneId: "Asia/Tokyo" });
      const sent = [];
      let receipt;
      await page.route(origin + "/**", async (route) => {
        const request = route.request();
        if (request.url() === origin + "/") {
          return route.fulfill({
            contentType: "text/html",
            body: '<div id="app"></div>',
          });
        }
        sent.push({
          path: new URL(request.url()).pathname,
          body: request.postDataJSON(),
        });
        await route.fulfill(
          receipt ? { status: 200, json: receipt } : { status: 503 },
        );
      });
      async function open(props) {
        await page.goto(origin);
        await page.evaluate((value) => {
          window.props = value;
        }, props);
        await page.addScriptTag({ content: script });
      }
      await open({
        mode: "create",
        calendarId,
        locale: "es-MX",
        appointment: null,
      });
      for (const label of ["Título", "Motivo", "Lugar", "Dirección"]) {
        await page.getByLabel(label, { exact: true }).fill("Prueba");
      }
      const zone = page.getByLabel("Zona horaria IANA");
      const start = page.getByLabel("Inicio con desplazamiento");
      const end = page.getByLabel("Fin con desplazamiento");
      const save = page.getByRole("button", { name: "Guardar" });
      assert.equal(await zone.isVisible(), false);
      await page.locator(".av-exact summary").click();
      await zone.fill(appointment.timeZone);
      for (const invalid of [
        "2027-03-14T02:30:00-05:00",
        "2027-02-30T09:30:00-05:00",
        "2027-11-07T01:30:00",
        "2027-11-07T01:30:00-06:00",
      ]) {
        await start.fill(invalid);
        await save.click();
        assert.match(await page.getByRole("alert").innerText(), /zona/);
      }
      await start.fill("2027-11-07T01:30:00-05:00");
      await end.fill("2027-11-07T01:45:00-04:00");
      await save.click();
      assert.match(await page.getByRole("alert").innerText(), /posterior/);
      assert.equal(sent.length, 0);
      await end.fill("");
      await save.click();
      const retry = page.getByRole("button", {
        name: "Reintentar la misma operación",
      });
      await retry.waitFor();
      assert.equal(sent[0].path, "/api/v1/appointments/");
      const parsed = timedAppointmentInputSchema.parse(sent[0].body);
      assert.equal(parsed.startsAt, "2027-11-07T01:30:00-05:00");
      assert.equal(parsed.endsAt, undefined);
      assert(instantMatchesZone(parsed.startsAt, parsed.timeZone));
      const repeated = page.waitForResponse(origin + "/api/v1/appointments/");
      await retry.click();
      await repeated;
      assert.deepEqual(sent[1], sent[0]);

      await open({ mode: "edit", calendarId, locale: "en-US", appointment });
      await page.locator(".av-exact summary").click();
      const first = page.getByLabel("Start with UTC offset");
      const last = page.getByLabel("End with UTC offset");
      assert.equal(await first.inputValue(), "2027-11-07T01:45:00.123-04:00");
      assert.equal(await last.inputValue(), "2027-11-07T01:15:00-05:00");
      await page.getByRole("checkbox", { name: /pending reminders/ }).check();
      await page.getByLabel("Title", { exact: true }).fill("Updated");
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByRole("alert").waitFor();
      assert.equal(sent.length, 3);
      assert.equal(
        sent[2].path,
        "/api/v1/appointments/" + appointment.id + "/edit",
      );
      const edit = sent[2].body;
      assert.equal(edit.baseVersion, appointment.version);
      for (const name of ["startsAt", "endsAt"]) {
        assert.equal(new Date(edit[name]).toISOString(), appointment[name]);
        assert(instantMatchesZone(edit[name], edit.timeZone));
      }
      const retryEnglish = page.getByRole("button", {
        name: "Retry the same operation",
      });
      for (const mode of ["edit", "cancel", "complete"]) {
        const complete = mode === "complete";
        const before = mode === "edit" ? 2 : sent.length;
        receipt = {
          version: appointment.version + (complete ? 1 : 0),
          completionRevision: 1,
        };
        if (mode === "edit") {
          await retryEnglish.click();
        } else {
          await open({ mode, calendarId, locale: "en-US", appointment });
          await page
            .getByRole("button", {
              name: complete ? "Confirm completion" : "Confirm cancellation",
            })
            .click();
        }
        await page.getByText(/result could not be confirmed/).waitFor();
        assert.equal(await page.evaluate(() => window.changes ?? 0), 0);
        assert.equal(
          sent[before].path,
          "/api/v1/appointments/" + appointment.id + "/" + mode,
        );
        receipt = complete
          ? { version: appointment.version, completionRevision: 1 }
          : { version: appointment.version + 1 };
        await retryEnglish.click();
        await page.getByText("Change confirmed.", { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.changes), 1);
        for (const attempt of sent.slice(before + 1))
          assert.deepEqual(attempt, sent[before]);
      }
    } finally {
      await browser.close();
    }
  },
);

// Run explicitly with a migrated synthetic database. Keep browser credentials
// inside the test context and forward only the same-origin API to loopback.
async function exerciseEditor(guarded) {
  const endpoint = new URL(process.env.DATABASE_URL);
  assert.equal(endpoint.hostname, "127.0.0.1");
  assert.equal(endpoint.pathname, "/agenda_test");
  const requireBackend = createRequire(
    join(import.meta.dirname, "../../backend/package.json"),
  );
  const { PrismaClient } = requireBackend("@prisma/client");
  const { PrismaPg } = requireBackend("@prisma/adapter-pg");
  const { createApplicationHttpApp } =
    await import("../../backend/src/application-http");
  const { issueAuthenticatedSession, revokeOwnedSession } =
    await import("../../backend/src/session-tokens");
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: endpoint.href }),
  });
  const clock = () => new Date();
  const ownerId = randomUUID();
  const id = randomUUID();
  const calendar = randomUUID();
  const app = createApplicationHttpApp({
    identity: {
      channel: { kind: "web", origin },
      sessions: { prisma, clock },
      login: {},
      recovery: { prisma, clock },
      registration: {},
    },
    appointments: { prisma: guarded ?? prisma, clock },
  });
  const server = app.listen(0, "127.0.0.1");
  let browser;
  let page;
  try {
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    await prisma.user.create({
      data: { id: ownerId, calendar: { create: { id: calendar } } },
    });
    const session = await prisma.$transaction((tx) =>
      issueAuthenticatedSession(tx, ownerId, null, clock()),
    );
    assert.equal(session.status, "issued");
    await prisma.timedAppointment.create({
      data: {
        ...appointment,
        id,
        calendarId: calendar,
        ownerId,
        createdAt: clock(),
        startsAt: new Date(appointment.startsAt),
        endsAt: new Date(appointment.endsAt),
      },
    });
    const appScript = buildSync({
      stdin: {
        contents:
          'import {createRoot} from "react-dom/client"; import {AgendaApp} from "./src/AgendaApp"; createRoot(document.getElementById("app")).render(<AgendaApp showPendingAgendaTools />);',
        loader: "tsx",
        resolveDir: join(import.meta.dirname, ".."),
      },
      loader: { ".css": "empty" },
      bundle: true,
      write: false,
      jsx: "automatic",
    }).outputFiles[0].text;
    browser = await chromium.launch({ channel: "msedge", headless: true });
    page = await browser.newPage({ timezoneId: "Asia/Tokyo" });
    await page.context().addCookies([
      {
        name: "__Host-agenda_access",
        value: session.accessToken,
        url: origin + "/",
        secure: true,
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="app"></div>',
        });
      if (!url.pathname.startsWith("/api/v1/")) return route.abort();
      const headers = await request.allHeaders();
      const allowed = [
        "cookie",
        "origin",
        "content-type",
        "x-agenda-csrf",
        "accept",
        "if-none-match",
        "sec-fetch-site",
      ];
      const response = await fetch(base + url.pathname + url.search, {
        method: request.method(),
        redirect: "error",
        headers: Object.fromEntries(
          Object.entries(headers).filter(([key]) => allowed.includes(key)),
        ),
        body: request.postData() ?? undefined,
      });
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
    await page.goto(origin);
    await page.addScriptTag({ content: appScript });
    await page.locator(".av-loaded > summary").press("Enter");
    await page
      .locator(".agenda-list")
      .getByRole("button", { name: /^Consulta ·/ })
      .click();
    await page
      .getByRole("button", { name: "Editar cita", exact: true })
      .click();
    const editor = page.locator(".editor");
    assert.equal(
      await editor.getByLabel("Inicio con desplazamiento").inputValue(),
      "2027-11-07T01:45:00.123-04:00",
    );
    await editor.getByRole("checkbox", { name: /Acepto/ }).check();
    await editor.getByLabel("Título", { exact: true }).fill("Cambio ficticio");
    const editUrl = origin + "/api/v1/appointments/" + id + "/edit";
    async function submit(label, status) {
      const response = page.waitForResponse(editUrl);
      await editor.getByRole("button", { name: label }).click();
      const result = await response;
      assert.equal(result.status(), status);
      return result.request().postData();
    }
    if (guarded) {
      const body = JSON.parse(await submit("Guardar", 200));
      await page.getByText("Cambio confirmado.", { exact: true }).waitFor();
      await page
        .locator(".agenda-list")
        .getByRole("button", { name: /^Cambio ficticio ·/ })
        .waitFor();
      const changed = await prisma.timedAppointment.findUniqueOrThrow({
        where: { id },
      });
      assert.equal(changed.version, appointment.version + 1);
      assert.equal(changed.title, "Cambio ficticio");
      assert.equal(changed.startsAt.toISOString(), appointment.startsAt);
      assert.equal(changed.endsAt.toISOString(), appointment.endsAt);
      assert.equal(
        await prisma.timedAppointmentMutationReceipt.count({
          where: {
            ownerId,
            appointmentId: id,
            requestKey: body.requestKey,
            resultVersion: changed.version,
          },
        }),
        1,
      );
      assert.equal(
        await prisma.timedAppointmentAudit.count({
          where: { appointmentId: id, operation: "EDIT" },
        }),
        1,
      );
      return;
    }
    const body = await submit("Guardar", 503);
    assert.equal(await submit(/Reintentar/, 503), body);
    const row = await prisma.timedAppointment.findUniqueOrThrow({
      where: { id },
    });
    assert.equal(row.version, appointment.version);
    assert.equal(row.title, appointment.title);
    await prisma.$transaction((tx) =>
      revokeOwnedSession(tx, ownerId, session.sessionId, clock()),
    );
    await submit(/Reintentar/, 401);
    await page.locator('input[type="password"]').first().waitFor();
    assert.equal(await editor.count(), 0);
    assert.equal(
      await page.getByText(appointment.title, { exact: true }).count(),
      0,
    );
  } finally {
    // Reloads started by the editor may still be using the local API.
    try {
      await page?.unrouteAll({ behavior: "wait" });
    } finally {
      server.close();
      server.closeAllConnections();
      await browser?.close();
    }
    try {
      await prisma.$transaction([
        prisma.timedAppointmentMutationReceipt.deleteMany({
          where: { ownerId, appointmentId: id },
        }),
        prisma.timedAppointmentRevision.deleteMany({
          where: { ownerId, appointmentId: id },
        }),
        prisma.timedAppointmentAudit.deleteMany({
          where: { ownerId, appointmentId: id },
        }),
        prisma.timedAppointment.deleteMany({ where: { id, ownerId } }),
        prisma.refreshToken.deleteMany({
          where: { session: { userId: ownerId } },
        }),
        prisma.authSession.deleteMany({ where: { userId: ownerId } }),
        prisma.calendar.deleteMany({ where: { id: calendar, ownerId } }),
        prisma.user.deleteMany({ where: { id: ownerId } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  }
}

test.skipIf(process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")(
  "AgendaApp reads A05 data, retries a denied write and clears the editor after A04 revocation",
  { timeout: 60000 },
  () => exerciseEditor(),
);

// Combined A06/W01 exercise only. The isolated web branch can still run the
// denial and revocation path without loading the optional custody fixture.
test.runIf(
  process.env.AGENDA_TEST_PREPARED === "1" &&
    process.env.AGENDA_ALLOW_SYNTHETIC_DB === "1",
)(
  "AgendaApp confirms a prepared edit and reloads the committed revision with synthetic custody",
  { timeout: 60000 },
  async () => {
    const fixture = "../../backend/tests/collaboration-custody-fixture.ts";
    const { withSyntheticCustody } = await import(fixture);
    await withSyntheticCustody(exerciseEditor);
  },
);
