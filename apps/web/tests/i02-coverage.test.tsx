import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import {
  AppointmentEditor,
  type EditableAppointment,
} from "../src/AppointmentEditor";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getConditionalAppointment,
  getWithSession,
  listAppointments,
  post,
  postReadWithSession,
} from "../src/http";

afterEach(() => vi.unstubAllGlobals());

describe("I02 private web transport", () => {
  it("coalesces unauthorized safe reads into one refresh and retries the same requests", async () => {
    let finishRefresh!: (response: Response) => void;
    let signalRefresh!: () => void;
    const refreshStarted = new Promise<void>((resolve) => {
      signalRefresh = resolve;
    });
    const refresh = new Promise<Response>((resolve) => {
      finishRefresh = resolve;
    });
    const seen = new Map<string, number>();
    const fetch = vi.fn((path: string, _options: RequestInit) => {
      if (path.endsWith("/auth/refresh")) {
        signalRefresh();
        return refresh;
      }
      const count = (seen.get(path) ?? 0) + 1;
      seen.set(path, count);
      return Promise.resolve(
        new Response(null, { status: count === 1 ? 401 : 200 }),
      );
    });
    vi.stubGlobal("fetch", fetch);
    const calendar = getWithSession("/api/v1/appointments/mine");
    const list = listAppointments("synthetic-cursor");
    await refreshStarted;
    finishRefresh(new Response(null, { status: 204 }));
    const responses = await Promise.all([calendar, list]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(
      fetch.mock.calls.filter(([path]) => path.endsWith("/auth/refresh")),
    ).toHaveLength(1);
    const listCalls = fetch.mock.calls.filter(
      ([path]) => path === "/api/v1/appointments/list",
    );
    expect(listCalls).toHaveLength(2);
    for (const [, options] of listCalls) {
      expect(options).toMatchObject({
        method: "POST",
        body: JSON.stringify({ limit: 25, cursor: "synthetic-cursor" }),
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        headers: { "X-Agenda-CSRF": "1" },
      });
    }
  });

  it("preserves a 401 when refresh fails and sends conditional reads and writes only once", async () => {
    const fetch = vi.fn((_path: string, _options: RequestInit) =>
      Promise.resolve(new Response(null, { status: 401 })),
    );
    vi.stubGlobal("fetch", fetch);
    await expect(
      getWithSession("/api/v1/appointments/mine"),
    ).resolves.toMatchObject({ status: 401 });
    await expect(
      getConditionalAppointment(
        "/api/v1/appointments/synthetic",
        '"revision-1"',
      ),
    ).resolves.toMatchObject({ status: 401 });
    await expect(
      post("/api/v1/appointments/cancel", { version: 1 }),
    ).resolves.toMatchObject({ status: 401 });
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      "/api/v1/appointments/mine",
      "/api/v1/auth/refresh",
      "/api/v1/appointments/synthetic",
      "/api/v1/appointments/cancel",
    ]);
    expect(fetch.mock.calls[2][1].headers).toMatchObject({
      "If-None-Match": '"revision-1"',
    });
  });

  it("allows only same-origin safe reads in the POST replay path", async () => {
    const fetch = vi.fn((_path: string, _options: RequestInit) =>
      Promise.resolve(new Response(null, { status: 200 })),
    );
    vi.stubGlobal("fetch", fetch);
    for (const invalid of [
      "https://example.invalid/api/v1/appointments",
      "/api/v1/appointments?scope=other",
      "/api/v1/appointments#private",
    ]) {
      expect(() => post(invalid, {})).toThrow("Invalid API path");
    }
    expect(() =>
      postReadWithSession("/api/v1/appointments/cancel", {}),
    ).toThrow("Invalid read");
    const allowed = [
      "/api/v1/appointment-search/",
      "/api/v1/appointment-search/tolerant/",
      "/api/v1/appointments/civil/recurrence-preview",
      "/api/v1/civil-series-drafts/00000000-0000-4000-8000-000000000001/window",
    ];
    for (const path of allowed)
      await expect(postReadWithSession(path, {})).resolves.toMatchObject({
        status: 200,
      });
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(allowed);
  });
});

describe("I02 web appointment editor", () => {
  const appointment = {
    id: "00000000-0000-4000-8000-000000000008",
    calendarId: "00000000-0000-4000-8000-000000000009",
    title: "Cita <b>ficticia</b>",
    reason: "Ensayo",
    place: "Local",
    address: null,
    modality: "VIRTUAL",
    meetingLink: "https://agenda.example.invalid/fixture",
    priority: "NORMAL",
    visibility: "PRIVATE",
    timeZone: "America/New_York",
    startsAt: "2026-11-01T05:30:00Z",
    endsAt: "2026-11-01T06:30:00Z",
    version: 3,
  } satisfies EditableAppointment;
  const render = (mode: "edit" | "delete", temporal = appointment) =>
    renderToStaticMarkup(
      createElement(AppointmentEditor, {
        locale: "es-MX",
        appointment: temporal,
        calendarId: appointment.calendarId,
        mode,
        onClose: vi.fn(),
        onUnauthorized: vi.fn(),
        onChanged: vi.fn(),
      }),
    );

  it("represents each instant with its own offset during the duplicated DST hour", () => {
    const page = render("edit");
    expect(page).toContain('value="2026-11-01T01:30:00-04:00"');
    expect(page).toContain('value="2026-11-01T01:30:00-05:00"');
    expect(page).toContain("Cita &lt;b&gt;ficticia&lt;/b&gt;");
    const invalid = render("edit", {
      ...appointment,
      timeZone: "Invalid/Synthetic",
    });
    expect(invalid).not.toContain('value="2026-11-01T01:30:00-04:00"');
    expect(invalid).not.toContain('value="2026-11-01T01:30:00-05:00"');
  });

  it("keeps deletion disabled before obtaining the server impact preview", () => {
    const page = render("delete");
    expect(page).toMatch(
      /<button[^>]*disabled=""[^>]*>Confirmar eliminación<\/button>/,
    );
  });

  it.runIf(process.env.AGENDA_I02_EDGE === "1")(
    "exposes deletion readiness and recovery in the Edge accessibility tree",
    async () => {
      const [bundle, css, html] = await Promise.all([
        build({
          entryPoints: [
            fileURLToPath(new URL("../src/main.tsx", import.meta.url)),
          ],
          bundle: true,
          write: false,
          jsx: "automatic",
          platform: "browser",
          format: "iife",
          loader: { ".css": "empty" },
        }),
        readFile(new URL("../src/agenda.css", import.meta.url), "utf8"),
        readFile(new URL("../index.html", import.meta.url), "utf8"),
      ]);
      const browser = await chromium.launch({
        channel: "msedge",
        headless: true,
      });
      try {
        const page = await browser.newPage({
          viewport: { width: 320, height: 680 },
          timezoneId: "UTC",
        });
        page.setDefaultTimeout(5000);
        const fixture = {
          ...appointment,
          title: "Cita para ensayo de accesibilidad",
          cancelledAt: null,
          completedAt: null,
        };
        const origin = "https://agenda-fixture.test";
        const detail = "/api/v1/appointments/" + fixture.id;
        const mutations: string[] = [];
        let previews = 0;
        await page.route("**/*", (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== origin) return route.abort();
          const path = url.pathname;
          if (path === "/")
            return route.fulfill({
              contentType: "text/html",
              body: html.replace(/<script[^>]*><\/script>/, ""),
            });
          if (path === detail) return route.fulfill({ json: fixture });
          if (path === detail + "/deletion-preview") {
            previews++;
            return previews === 1
              ? route.fulfill({ status: 503 })
              : route.fulfill({
                  json: {
                    version: fixture.version,
                    impactToken: "a".repeat(64),
                    assignments: [],
                  },
                });
          }
          if (path === detail + "/delete") mutations.push(path);
          return route.fulfill({
            json: {
              calendarId: fixture.calendarId,
              currentSessionId: "sesion-ficticia",
              items: path === "/api/v1/appointments/list" ? [fixture] : [],
              nextCursor: null,
            },
          });
        });
        await page.clock.setFixedTime(new Date("2026-10-31T12:00:00Z"));
        await page.goto(origin);
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        await page
          .locator(".agenda-list")
          .getByRole("button", { name: fixture.title })
          .press("Enter");
        const trigger = page
          .locator(".appointment")
          .getByRole("button", { name: "Eliminar cita", exact: true });
        await trigger.press("Enter");
        const editor = page.getByRole("region", {
          name: "Eliminar cita",
          exact: true,
        });
        await editor.locator("h2:focus").waitFor();
        const review = editor.getByRole("button", {
          name: "Consultar responsables afectados",
        });
        const confirm = editor.getByRole("button", {
          name: "Confirmar eliminación",
        });
        const back = editor.getByRole("button", {
          name: "Volver",
          exact: true,
        });
        const tree = await page.context().newCDPSession(page);
        const confirmationState = async () => {
          const { nodes } = await tree.send("Accessibility.getFullAXTree");
          const target = nodes.find(
            (node) =>
              !node.ignored &&
              node.role?.value === "button" &&
              node.name?.value === "Confirmar eliminación",
          );
          expect(target).toBeDefined();
          return (
            target?.properties?.find((property) => property.name === "disabled")
              ?.value.value === true
          );
        };
        expect(await confirmationState()).toBe(true);
        await page.keyboard.press("Tab");
        await review.and(page.locator(":focus")).waitFor();
        await page.keyboard.press("Enter");
        await editor
          .getByRole("alert")
          .getByText(/No se pudo consultar/)
          .waitFor();
        expect(await confirmationState()).toBe(true);
        await review.press("Enter");
        await vi.waitFor(
          async () => expect(await confirm.isEnabled()).toBe(true),
          { timeout: 5000 },
        );
        expect(await confirmationState()).toBe(false);
        await page.keyboard.press("Tab");
        await confirm.and(page.locator(":focus")).waitFor();
        await page.keyboard.press("Tab");
        await back.and(page.locator(":focus")).waitFor();
        await page.keyboard.press("Enter");
        await trigger.and(page.locator(":focus")).waitFor();
        expect(await editor.count()).toBe(0);
        expect(previews).toBe(2);
        expect(mutations).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    20_000,
  );
});
