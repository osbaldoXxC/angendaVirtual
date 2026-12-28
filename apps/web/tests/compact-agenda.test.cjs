const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { buildSync } = require("esbuild");
const { chromium } = require("playwright-core");

const root = join(__dirname, "..");
const bundleOptions = {
  outdir: join(root, "dist"),
  write: false,
  bundle: true,
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
};
const files = buildSync({
  ...bundleOptions,
  entryPoints: [join(root, "src/main.tsx")],
}).outputFiles;
const pending = buildSync({
  ...bundleOptions,
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client";
      import { AgendaApp } from "./AgendaApp";
      createRoot(document.getElementById("root")).render(<AgendaApp showPendingAgendaTools />);
    `,
    resolveDir: join(root, "src"),
    loader: "tsx",
  },
}).outputFiles;
const calendarId = "11111111-1111-4111-8111-111111111111",
  id = "22222222-2222-4222-8222-222222222222";
const fixture = {
  id,
  calendarId,
  title: "Consulta",
  reason: "Seguimiento",
  place: "Sala",
  visibility: "PRIVATE",
  priority: "NORMAL",
  modality: "VIRTUAL",
  timeZone: "America/Mexico_City",
  startsAt: "2026-12-21T16:00:00Z",
  endsAt: null,
  version: 1,
  cancelledAt: null,
  completedAt: null,
};

test("compact agenda preserves draft values between types and saves each via its existing route", async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await browser.newPage({
      locale: "es-MX",
      timezoneId: "America/Mexico_City",
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    page.setDefaultTimeout(5500);
    const writes = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-12-21T15:00:00Z"));
    let categoryReads = 0;
    let eventReads = 0;
    let detailVersion = fixture.version;
    let visibility = fixture.visibility;
    const visibilityWrites = [];
    const savedReminders = [];
    const preferenceWrites = [];
    let settings = { revision: 1, defaultsMs: [], offsetsMs: null };
    const detailPath = "/api/v1/appointments/" + id;
    const impactToken = "1".repeat(64);
    const firstAssistant = "44444444-4444-4444-8444-444444444444";
    const secondAssistant = "55555555-5555-4555-8555-555555555555";
    let simulateListFailure = false;
    const categoryId = "33333333-3333-4333-8333-333333333333";
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        path = url.pathname;
      if (url.origin !== "https://agenda.invalid") return route.abort();
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: readFileSync(join(root, "index.html"), "utf8").replace(
            /<script[^>]*><\/script>/,
            "",
          ),
        });
      if (!path.startsWith("/api/")) return route.abort();
      if (path === "/api/v1/reminder-preferences/")
        return route.fulfill({ json: { offsetsMs: settings.defaultsMs } });
      if (path === "/api/v1/reminder-preferences/update") {
        const body = request.postDataJSON();
        preferenceWrites.push(body);
        settings.defaultsMs = body.offsetsMs;
        return route.fulfill({ json: { offsetsMs: body.offsetsMs } });
      }
      if (path === "/api/v1/reminders/appointment/" + id + "/settings")
        return route.fulfill({ json: settings });
      if (path === "/api/v1/reminders/settings") {
        const body = request.postDataJSON();
        savedReminders.push(body);
        settings = {
          revision: body.revision,
          offsetsMs: body.offsetsMs,
          defaultsMs: body.saveAsDefault ? body.offsetsMs : settings.defaultsMs,
        };
        return route.fulfill({ json: settings });
      }
      if (path === "/api/v1/assistant-links/") {
        if (simulateListFailure) return route.fulfill({ status: 503 });
        return route.fulfill({
          json: {
            items: [
              {
                role: "ASSISTANT",
                assistantId: calendarId,
                ownerId: id,
                id: secondAssistant,
              },
              {
                role: "OWNER",
                revision: 1,
                assistantId: firstAssistant,
                alias: "Sol",
                ownerId: calendarId,
                id,
              },
            ],
            nextCursor: id,
          },
        });
      }
      if (path === "/api/v1/assistant-links/page/" + id)
        return route.fulfill({
          json: {
            items: [
              {
                role: "OWNER",
                revision: 2,
                assistantId: secondAssistant,
                alias: "Luna",
                ownerId: calendarId,
                id: firstAssistant,
              },
            ],
            nextCursor: null,
          },
        });
      if (path === detailPath)
        return route.fulfill({
          json: { ...fixture, version: detailVersion, visibility },
        });
      if (path === detailPath + "/privatization-preview")
        return route.fulfill({
          json: {
            version: detailVersion,
            impactToken,
            viewerLinks: { [firstAssistant]: 2 },
            removedAssignments: [
              { id, alias: "Luna", assigneeId: secondAssistant },
            ],
          },
        });
      if (
        path === detailPath + "/share" ||
        path === detailPath + "/privatize"
      ) {
        const body = request.postDataJSON();
        visibilityWrites.push(body);
        visibility = path.endsWith("/share") ? "SHARED" : "PRIVATE";
        detailVersion++;
        return route.fulfill({ json: { version: detailVersion } });
      }
      if (path === "/api/v1/appointments/" + id + "/events") {
        eventReads++;
        return route.fulfill({ status: 503 });
      }
      if (path === "/api/v1/appointments/" + id + "/revisions") {
        const snapshot = {
          title: fixture.title,
          owner_id: id,
          time_zone: fixture.timeZone,
        };
        return route.fulfill({
          json: {
            items: [
              {
                operation: "EDIT",
                version: 2,
                actorId: id,
                occurredAt: "2026-12-20T16:00:00Z",
                snapshot: { ...snapshot, starts_at: fixture.startsAt },
                categoryNames: [],
              },
              {
                operation: "CREATE",
                version: 1,
                actorId: id,
                occurredAt: "2026-12-19T16:00:00Z",
                snapshot: { ...snapshot, starts_at: "2026-12-21T17:00:00Z" },
                categoryNames: [],
              },
            ],
            nextCursor: null,
          },
        });
      }
      if (
        path ===
        "/api/v1/appointments/" + id + "/historical-corrections/history"
      ) {
        const content = {
          title: fixture.title,
          reason: fixture.reason,
          place: fixture.place,
        };
        return route.fulfill({
          json: {
            items: [
              {
                revision: 1,
                actorId: id,
                occurredAt: "2026-12-21T14:00:00Z",
                previousContent: { ...content, place: "Sala 1" },
                correctedContent: { ...content, place: "Sala 2" },
                justification: "Sala actualizada",
              },
            ],
            nextCursor: null,
          },
        });
      }
      if (
        path === "/api/v1/appointments/" ||
        path === "/api/v1/appointments/civil"
      ) {
        writes.push({ path, body: request.postDataJSON() });
        return route.fulfill({ status: 201, json: { id } });
      }
      if (path === "/api/v1/categories/") {
        categoryReads++;
        return route.fulfill({
          json: {
            items: [{ id: categoryId, name: "Trabajo", color: "BLUE" }],
            nextCursor: null,
          },
        });
      }
      const items =
        path.endsWith("/appointments/list") ||
        path.endsWith("/appointment-search/")
          ? [fixture]
          : [];
      return route.fulfill({
        json: { calendarId, items, nextCursor: null, currentSessionId: id },
      });
    });
    const button = (scope, name) =>
      scope.getByRole("button", { name, exact: true });
    const editor = page.locator(".appointment-form");
    const field = (name) =>
      editor.getByLabel(name, { exact: true }).filter({ visible: true });
    const width = async () =>
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    async function mount(showPending = false) {
      const bundle = showPending ? pending : files;
      await page.goto("https://agenda.invalid/");
      await page.addStyleTag({
        content: bundle.find((f) => f.path.endsWith(".css")).text,
      });
      await page.addScriptTag({
        content: bundle.find((f) => f.path.endsWith(".js")).text,
      });
      await button(page, "Consulta").waitFor();
      await width();
    }
    await mount();
    const schedule = page.getByRole("region", {
      name: "Horarios de la semana",
    });
    await button(page, "Semana").click();
    await schedule.waitFor();
    const backdrop = page.locator(".av-calendar-atmosphere");
    assert.match(await backdrop.getAttribute("src"), /^\/ari-landscapes\//);
    assert.equal(await backdrop.getAttribute("aria-hidden"), "true");
    assert.notEqual(
      await page
        .locator(".calendar-surface")
        .evaluate((node) => getComputedStyle(node).backdropFilter),
      "none",
    );
    assert.equal(await schedule.locator(".calendar-days > li").count(), 7);
    const appointment = button(schedule, "Consulta");
    await appointment.waitFor();
    const slot = appointment.locator("..").locator("..");
    const firstHour = schedule.locator(".calendar-week-hour").first();
    const appointmentHour = schedule.locator(".calendar-week-hour").nth(2);
    assert.ok((await slot.boundingBox()).y > (await firstHour.boundingBox()).y);
    assert.equal(
      (await slot.boundingBox()).y,
      (await appointmentHour.boundingBox()).y,
    );
    assert.ok(
      (await button(page, "Nueva cita").boundingBox()).y <
        (await schedule.boundingBox()).y,
    );
    await width();
    await page.setViewportSize({ width: 1366, height: 844 });
    const picker = page.getByRole("complementary", { name: "Elegir fecha" });
    const grid = page.locator(".calendar-surface");
    assert.ok((await picker.boundingBox()).x < (await grid.boundingBox()).x);
    await page.setViewportSize({ width: 390, height: 844 });
    const loaded = page.locator(".av-agenda > details.av-loaded");
    const previewPanels = page.locator(".av-agenda > details:not(.av-loaded)");
    assert.equal(await previewPanels.count(), 0);
    assert.equal(await loaded.count(), 1);
    assert.equal(await loaded.isHidden(), true);
    assert.equal(await button(page, "Buscar").count(), 0);
    await appointment.click();
    const detail = page.getByRole("dialog", { name: "Detalle de la cita" });
    await detail
      .locator(".appointment h3")
      .filter({ hasText: "Consulta" })
      .waitFor();
    assert.equal(
      await page
        .getByRole("textbox", { name: "Identificador de la cita" })
        .count(),
      0,
    );
    assert.equal(await previewPanels.count(), 0);
    assert.equal(await loaded.isVisible(), true);
    assert.equal(await detail.locator(".av-appointment-history li").count(), 0);
    await button(detail, "Historial").click();
    const change = detail.locator(".av-appointment-history li").filter({
      hasText: "Cita editada",
    });
    await change.waitFor();
    assert.match(await change.innerText(), /Horario.*11:00.*10:00/s);
    assert.match(await change.innerText(), /Titular de la agenda/);
    const correction = detail.locator(".av-appointment-history li").filter({
      hasText: "Datos corregidos",
    });
    assert.match(await correction.innerText(), /Lugar.*Sala 1.*Sala 2/s);
    assert.equal(await detail.getByText("Eventos registrados").count(), 0);
    assert.equal(eventReads, 0);
    await button(detail, "Recordatorios").click();
    const notices = page.getByRole("dialog", {
      name: "Recordatorios",
      exact: true,
    });
    const first = notices.getByLabel("Primer recordatorio", { exact: true });
    await first.selectOption("minutes");
    await notices.getByLabel("Primer recordatorio, minutos").fill("5");
    await notices
      .getByLabel("Segundo recordatorio", { exact: true })
      .selectOption("minutes");
    await notices.getByLabel("Segundo recordatorio, minutos").fill("10");
    const third = notices.getByLabel("Tercer recordatorio", { exact: true });
    await third.selectOption("minutes");
    const thirdMinutes = notices.getByLabel("Tercer recordatorio, minutos");
    await thirdMinutes.fill("10");
    assert.equal(await notices.getByRole("combobox").count(), 3);
    assert.ok(await notices.getByRole("checkbox").isChecked());
    await button(notices, "Guardar recordatorios").click();
    await notices.getByRole("alert").waitFor();
    assert.equal(savedReminders.length, 0);
    await thirdMinutes.fill("15");
    await button(notices, "Destinatarios y más opciones").click();
    await button(notices, "Volver a mis avisos").click();
    await third.waitFor();
    assert.equal(await thirdMinutes.inputValue(), "15");
    await button(notices, "Guardar recordatorios").click();
    await notices.getByText("Recordatorios guardados.").waitFor();
    assert.deepEqual(savedReminders, [
      {
        appointmentId: id,
        revision: 1,
        confirmed: true,
        offsetsMs: [300000, 600000, 900000],
        saveAsDefault: true,
        observedDefaultsMs: [],
        observedOffsetsMs: null,
      },
    ]);
    await button(notices, "Cerrar").click();
    await button(detail, "Recordatorios").click();
    await third.waitFor();
    assert.equal(await thirdMinutes.inputValue(), "15");
    assert.ok(!(await notices.getByRole("checkbox").isChecked()));
    await page.keyboard.press("Escape");
    await notices.waitFor({ state: "hidden" });
    const share = button(detail, "Compartir cita");
    assert.equal(await share.getAttribute("data-visibility"), "private");
    assert.ok((await share.boundingBox()).height >= 64);
    const lockPath = await share
      .locator(".av-visibility-icon path")
      .first()
      .getAttribute("d");
    assert.equal(await button(detail, "Historial").locator("svg").count(), 1);
    await share.click();
    const sharing = page.getByRole("dialog", {
      name: "Compartir cita",
      exact: true,
    });
    assert.ok(await button(sharing, "Confirmar y compartir").isDisabled());
    await sharing.getByRole("checkbox", { name: "Sol" }).waitFor();
    await sharing.getByRole("checkbox", { name: "Luna" }).check();
    assert.equal(visibilityWrites.length, 0);
    await button(sharing, "Confirmar y compartir").click();
    simulateListFailure = true;
    const privatize = button(detail, "Hacer privada");
    await privatize.waitFor();
    assert.equal(await privatize.getAttribute("data-visibility"), "shared");
    assert.notEqual(
      await privatize
        .locator(".av-visibility-icon path")
        .first()
        .getAttribute("d"),
      lockPath,
    );
    await privatize.click();
    const privacy = page.getByRole("dialog", {
      name: "¿Hacer privada esta cita?",
    });
    await privacy.getByText("Solo tú, titular de la agenda").waitFor();
    await privacy.getByRole("alert").waitFor();
    assert.equal(
      await privacy.getByText("No hay asistentes vinculados.").count(),
      0,
    );
    simulateListFailure = false;
    await button(privacy, "Reintentar lista").click();
    const losingAccess = privacy.getByRole("list", {
      name: "Perderán acceso a los detalles",
    });
    await losingAccess.waitFor();
    await losingAccess.getByText("Luna", { exact: true }).waitFor();
    await privacy
      .locator(".av-privacy-impact")
      .getByText("Luna", { exact: true })
      .waitFor();
    assert.ok(!(await privacy.innerText()).includes(secondAssistant));
    for (const width of [320, 1366, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(
        await privacy.evaluate(
          (el) => el.matches(":modal") && el.scrollWidth <= el.clientWidth,
        ),
      );
    }
    await page.keyboard.press("Escape");
    await privacy.waitFor({ state: "detached" });
    assert.ok(await detail.isVisible());
    assert.ok(await privatize.evaluate((el) => el === document.activeElement));
    await privatize.press("Enter");
    await losingAccess.waitFor();
    assert.equal(visibilityWrites.length, 1);
    await button(privacy, "Confirmar y hacer privada").click();
    await privacy.waitFor({ state: "detached" });
    await share.waitFor();
    assert.equal(await share.getAttribute("data-visibility"), "private");
    assert.equal(
      await share.locator(".av-visibility-icon path").first().getAttribute("d"),
      lockPath,
    );
    assert.deepEqual(
      visibilityWrites.map(({ requestKey, ...body }) => {
        assert.ok(requestKey);
        return body;
      }),
      [
        {
          baseVersion: 1,
          confirmed: true,
          viewers: [{ linkId: firstAssistant, revision: 2 }],
        },
        { baseVersion: 2, confirmed: true, impactToken },
      ],
    );
    await page.keyboard.press("Escape");
    await detail.waitFor({ state: "hidden" });
    assert.equal(await loaded.isHidden(), true);
    await schedule.locator("button:focus", { hasText: "Consulta" }).waitFor();
    await button(page, "Día").click();
    const nav = page.getByRole("navigation", { name: "Navegación principal" });
    assert.deepEqual(await nav.getByRole("button").allTextContents(), [
      "Agenda",
      "Equipo",
      "Avisos",
      "Ari",
      "Configuración",
    ]);
    for (const viewport of [320, 768, 1366, 390]) {
      await page.setViewportSize({ width: viewport, height: 844 });
      await width();
      const config = button(nav, "Configuración");
      const rect = await config.boundingBox();
      assert.ok(rect.height >= 44 && rect.width >= 44, viewport + " px");
    }
    await button(nav, "Configuración").press("Enter");
    await page.waitForURL("**/?seccion=configuracion");
    const sections = page.getByRole("navigation", {
      name: "Apartados de configuración",
    });
    assert.equal(await button(sections, "Organización").count(), 0);
    await button(sections, "Recordatorios").click();
    const prefs = page.locator(".av-reminders:visible");
    const duration = (name) => prefs.getByLabel(name, { exact: true });
    assert.equal(
      await duration("Primer recordatorio, minutos").inputValue(),
      "5",
    );
    assert.equal(await prefs.getByText("Intervalos personalizados").count(), 0);
    await duration("Primer recordatorio, minutos").fill("17");
    await duration("Segundo recordatorio").selectOption("mixed");
    await duration("Segundo recordatorio, horas").fill("1");
    await duration("Segundo recordatorio, minutos").fill("60");
    await button(prefs, "Guardar preferencias").click();
    assert.equal(preferenceWrites.length, 0);
    await duration("Segundo recordatorio, minutos").fill("25");
    await duration("Tercer recordatorio").selectOption("hours");
    await duration("Tercer recordatorio, horas").fill("3");
    await page.setViewportSize({ width: 320, height: 740 });
    await width();
    await button(prefs, "Guardar preferencias").click();
    await prefs.getByText("Preferencias guardadas.").waitFor();
    assert.deepEqual(preferenceWrites, [
      { futureOnly: true, offsetsMs: [1020000, 5100000, 10800000] },
    ]);
    assert.equal(await duration("Segundo recordatorio").inputValue(), "mixed");
    assert.equal(
      await duration("Segundo recordatorio, horas").inputValue(),
      "1",
    );
    assert.equal(
      await duration("Segundo recordatorio, minutos").inputValue(),
      "25",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await button(nav, "Configuración").getAttribute("aria-current"),
      "page",
    );
    await page.goBack();
    await button(nav, "Agenda")
      .and(nav.locator('[aria-current="page"]'))
      .waitFor();
    for (const kind of ["Con hora", "Solo fecha", "Todo el día"]) {
      await mount();
      const before = writes.length;
      await button(page, "Nueva cita").click();
      const readsBefore = categoryReads;
      await editor.locator(".av-extra > summary").click();
      const categories = editor.locator(
        ".appointment-categories:visible > summary",
      );
      assert.equal(
        await editor
          .getByText(
            /Identificador de la agenda|Categorías propias opcionales|Cargar categorías/,
          )
          .count(),
        0,
      );
      assert.equal(await categories.innerText(), "Categorías");
      if (kind === "Con hora") {
        await categories.click();
        await field("Trabajo").check();
        await categories.click();
        assert.equal(categoryReads, readsBefore + 1);
      }
      await editor.locator(".av-extra > summary").click();
      assert.equal(await field("Fecha").inputValue(), "2026-12-21");
      await field("Título").fill("Visita");
      await field("Motivo").fill("Revisión");
      await field("Lugar").fill("Sala");
      await field("Dirección").fill("Calle de prueba");
      await field("Hora de inicio").fill("11:30");
      await field("Hora de fin (opcional)").fill("12:45");
      await button(editor, "Solo fecha").click();
      assert.equal(
        await editor
          .getByText(
            /Identificador de la agenda|Agenda de destino|Categorías propias opcionales|Cargar categorías/,
          )
          .count(),
        0,
      );
      if (kind !== "Todo el día") {
        await categories.click();
        if (kind === "Solo fecha") await field("Trabajo").check();
        else assert.equal(await field("Trabajo").isChecked(), true);
        await categories.click();
      } else assert.equal(categoryReads, readsBefore);
      assert.equal(await field("Título").inputValue(), "Visita");
      await field("Lugar").fill("Sala 2");
      await button(editor, "Todo el día").click();
      await editor.getByLabel(/^Fecha final exclusiva/).fill("2026-12-24");
      await button(editor, "Con hora").click();
      assert.equal(await field("Lugar").inputValue(), "Sala 2");
      assert.equal(await field("Hora de inicio").inputValue(), "11:30");
      if (kind !== "Con hora") await button(editor, kind).click();
      if (kind === "Todo el día")
        assert.equal(
          await editor.getByLabel(/^Fecha final exclusiva/).inputValue(),
          "2026-12-24",
        );
      await page.setViewportSize({ width: 320, height: 560 });
      await width();
      const save = button(
        editor,
        kind === "Con hora" ? "Guardar" : "Crear cita",
      );
      await save.focus();
      await save.scrollIntoViewIfNeeded();
      assert.ok(
        await save.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            ),
          );
        }),
      );
      await save.click();
      await editor
        .getByRole("status")
        .filter({ hasText: /creada|confirmado/i })
        .waitFor();
      assert.equal(writes.length, before + 1);
      const { path, body } = writes[before];
      assert.equal(body.calendarId, calendarId);
      assert.deepEqual(
        body.categoryIds,
        kind === "Todo el día" ? undefined : [categoryId],
      );
      assert.equal(body.place, "Sala 2");
      assert.equal(body.reason, "Revisión");
      assert.equal(body.address, "Calle de prueba");
      assert.equal(body.visibility, "PRIVATE");
      if (kind === "Con hora") {
        assert.equal(path, "/api/v1/appointments/");
        assert.equal(body.startsAt, "2026-12-21T11:30:00-06:00");
        assert.equal(body.endsAt, "2026-12-21T12:45:00-06:00");
      } else {
        assert.equal(path, "/api/v1/appointments/civil");
        assert.equal(body.startDate, "2026-12-21");
        assert.equal(
          body.type,
          kind === "Solo fecha" ? "DATE_ONLY" : "ALL_DAY",
        );
        assert.equal(
          body.endDate,
          kind === "Solo fecha" ? undefined : "2026-12-24",
        );
      }
    }
    await mount();
    await button(page, "Mes").click();
    await width();
    await page
      .locator('.calendar-month button:has(time[datetime="2026-12-21"])')
      .click();
    await button(page, "Consulta").waitFor();
    await mount(true);
    await button(nav, "Configuración").click();
    await button(sections, "Organización").click();
    await page
      .getByText("Modalidades", { exact: true })
      .filter({ visible: true })
      .first()
      .waitFor();
    await button(nav, "Agenda").click();
    await button(page, "Buscar").click();
    await page.locator(".av-search-more:visible summary").click();
    await width();
    await button(page, "Fechas").click();
    await width();
    await mount();
    await button(page, "Agenda compartida").click();
    assert.equal(await button(page, "Nueva cita").count(), 0);
    await button(page, "Volver a mi agenda").click();
    await button(page, "Nueva cita").waitFor();
    assert.equal(writes.length, 3);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("Escape dismisses just the private confirmation for civil appointments", async () => {
  const bundle = buildSync({
    ...bundleOptions,
    stdin: {
      resolveDir: join(root, "src"),
      loader: "tsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { CivilCalendarDetail } from "./CivilCalendarDetail";
        const root = createRoot(document.getElementById("root"));
        root.render(<CivilCalendarDetail locale="en-US" appointmentId="${id}"
          onClose={() => root.unmount()} onUnauthorized={() => root.unmount()}
          onPendingChange={() => {}} onChanged={() => {}} />);
      `,
    },
  }).outputFiles[0].text;
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    for (const type of ["DATE_ONLY", "ALL_DAY"]) {
      const page = await browser.newPage({
        viewport: { width: 320, height: 600 },
      });
      page.setDefaultTimeout(5500);
      let version = 1;
      const path = "/api/v1/appointments/civil/" + id;
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== "https://agenda.invalid") return route.abort();
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: '<div id="root"></div>',
          });
        if (url.pathname === "/api/v1/assistant-links/")
          return route.fulfill({ json: { items: [], nextCursor: null } });
        if (url.pathname === path + "/privatize")
          return route.fulfill({ json: { version: ++version } });
        if (url.pathname !== path) return route.abort();
        return route.fulfill({
          json: {
            ...fixture,
            version,
            type,
            startDate: "2026-12-26",
            endDate: "2026-12-27",
            address: null,
            customModalityName: null,
            phoneNumber: null,
            meetingLink: null,
            busy: true,
            recurrence: null,
            visibility: version === 1 ? "SHARED" : "PRIVATE",
          },
        });
      });
      await page.goto("https://agenda.invalid/");
      await page.addScriptTag({ content: bundle });
      const button = (name) => page.getByRole("button", { name, exact: true });
      await button("Make private").click();
      await page.getByText("No linked assistants.").waitFor();
      await page.keyboard.press("Escape");
      await page
        .getByRole("dialog", { name: "Make this appointment private?" })
        .waitFor({ state: "detached" });
      assert.equal(version, 1);
      await button("Make private").click();
      await page.getByText("No linked assistants.").waitFor();
      await button("Confirm").click();
      await button("Share appointment").waitFor();
      assert.equal(version, 2);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
