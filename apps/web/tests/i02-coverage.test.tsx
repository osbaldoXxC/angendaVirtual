import { createHttpNluTransport } from "../src/NluConversation";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build, type BuildOptions } from "esbuild";
import { chromium } from "playwright-core";
import {
  AppointmentEditor,
  type EditableAppointment,
} from "../src/AppointmentEditor";
import { ReminderPanel } from "../src/ReminderPanel";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { createEdgeCoverageCapture } from "../../../experiments/coverage-edge-capture.mjs";
import {
  getConditionalAppointment,
  getWithSession,
  listAppointments,
  post,
  postReadWithSession,
} from "../src/http";

afterEach(() => vi.unstubAllGlobals());

const capture =
  process.env.AGENDA_I02_EDGE === "1" && process.env.AGENDA_EDGE_COVERAGE_RAW
    ? createEdgeCoverageCapture(process.env.AGENDA_EDGE_COVERAGE_RAW)
    : undefined;
afterAll(() => capture?.write());

async function buildBrowserBundle(options: BuildOptions & { write: false }) {
  const result = await build(capture?.instrument(options) ?? options);
  return capture?.register(result, options) ?? result;
}

async function launchEdge() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  return capture?.wrapBrowser(browser) ?? browser;
}

describe("I02 web appointment reminders", () => {
  const appointmentId = "00000000-0000-4000-8000-000000000020";
  const recipientId = "00000000-0000-4000-8000-000000000021";

  it("renders the initial states and explicit recipient controls in both locales", () => {
    for (const [locale, title, recipient] of [
      ["es-MX", "Recordatorios", "Destinatario (identificador)"],
      ["en-US", "Reminders", "Recipient identifier"],
    ] as const) {
      const markup = renderToStaticMarkup(
        createElement(ReminderPanel, {
          locale,
          appointmentId,
          revision: 3,
          onUnauthorized: vi.fn(),
          onClose: vi.fn(),
        }),
      );
      expect(markup).toContain(`<h3>${title}</h3>`);
      expect(markup).toContain(recipient);
      expect(markup).not.toContain(recipientId);
    }
  });

  it.runIf(process.env.AGENDA_I02_EDGE === "1")(
    "reviews and retries creation and cancellation of a reminder in Edge",
    async () => {
      const bundle = await buildBrowserBundle({
        stdin: {
          contents: `
            import { createElement } from "react";
            import { createRoot } from "react-dom/client";
            import { ReminderPanel } from "./ReminderPanel";
            createRoot(document.getElementById("root")).render(
              createElement(ReminderPanel, {
                locale: "en-US", appointmentId: "${appointmentId}", revision: 3,
                onUnauthorized: () => { throw new Error("Unexpected sign-out"); },
                onClose: () => {},
              }),
            );
          `,
          resolveDir: fileURLToPath(new URL("../src", import.meta.url)),
        },
        bundle: true,
        write: false,
        jsx: "automatic",
        platform: "browser",
        format: "iife",
      });
      const browser = await launchEdge();
      try {
        const page = await browser.newPage();
        page.setDefaultTimeout(5000);
        const origin = "https://reminders-fixture.test";
        const detail = `/api/v1/reminders/appointment/${appointmentId}`;
        const writes: unknown[] = [];
        const cancellations: unknown[] = [];
        const pending = {
          id: "00000000-0000-4000-8000-000000000022",
          recipientId,
          dueAt: "2027-01-11T08:00:00Z",
          revision: 3,
          processedAt: null,
        };
        const processed = {
          ...pending,
          id: "00000000-0000-4000-8000-000000000023",
          dueAt: "2027-01-10T08:00:00Z",
          processedAt: "2027-01-10T08:01:00Z",
        };
        const resultCursor = "00000000-0000-4000-8000-000000000024";
        let scheduled = false;
        let cancelled = false;
        await page.route("**/*", (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== origin) return route.abort();
          if (url.pathname === "/")
            return route.fulfill({
              contentType: "text/html",
              body: '<html lang="en"><div id="root"></div></html>',
            });
          if (url.pathname === detail)
            return route.fulfill({
              json: {
                items: !scheduled ? [] : cancelled ? [processed] : [pending],
                nextCursor: scheduled && !cancelled ? resultCursor : null,
              },
            });
          if (url.pathname === detail + "/page/" + resultCursor)
            return route.fulfill({
              json: { items: [processed], nextCursor: null },
            });
          if (url.pathname === detail + "/recipients")
            return route.fulfill({
              json: {
                items: [],
                nextCursor: null,
                ownerId: recipientId,
                revision: 3,
              },
            });
          if (url.pathname === "/api/v1/reminders/create") {
            expect(route.request().method()).toBe("POST");
            writes.push(route.request().postDataJSON());
            if (writes.length === 1)
              return route.fulfill({ json: { status: "unknown" } });
            scheduled = true;
            return route.fulfill({ json: { status: "scheduled" } });
          }
          if (url.pathname === "/api/v1/reminders/cancel") {
            expect(route.request().method()).toBe("POST");
            cancellations.push(route.request().postDataJSON());
            if (cancellations.length === 1)
              return route.fulfill({ status: 503 });
            cancelled = true;
            return route.fulfill({ status: 204 });
          }
          return route.fulfill({ status: 404 });
        });
        await page.goto(origin);
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        const button = (name: string) =>
          page.getByRole("button", { name, exact: true });
        await button("Load reminders and recipients").click();
        await vi.waitFor(async () =>
          expect(
            await page.getByLabel("Recipient identifier").inputValue(),
          ).toBe(recipientId),
        );
        await button("Add interval").click();
        await page.getByLabel("Amount 1").fill("60");
        await button("Add interval").click();
        await page.getByLabel("Amount 2").fill("1");
        await page.getByLabel("Unit 2").selectOption("hours");
        await button("Review creation").click();
        await page
          .getByRole("alert")
          .getByText(/distinct whole numbers/)
          .waitFor();
        expect(await button("Confirm creation").count()).toBe(0);
        expect(writes).toEqual([]);

        await button("Remove interval 2").click();
        await button("Review creation").click();
        const confirmation = button("Confirm creation");
        await confirmation.waitFor();
        expect(writes).toEqual([]);
        await confirmation.click();
        await page
          .getByRole("alert")
          .getByText(/could not be confirmed/)
          .waitFor();
        await button("Retry the same request").click();
        await page
          .getByRole("status")
          .getByText("Operation confirmed.")
          .waitFor();
        const expected = {
          appointmentId,
          recipientId,
          revision: 3,
          customOffsetMs: [3_600_000],
          confirmed: true,
        };
        expect(writes).toEqual([expected, expected]);

        const loadReminders = button("Load reminders and recipients");
        await loadReminders.click();
        const more = button("More reminders");
        await more.click();
        const pendingRow = page
          .getByRole("listitem")
          .filter({ hasText: pending.dueAt });
        const processedRow = page
          .getByRole("listitem")
          .filter({ hasText: processed.dueAt });
        await processedRow.getByText(/Processed/).waitFor();
        expect(await processedRow.getByRole("button").count()).toBe(0);
        const cancel = pendingRow.getByRole("button", {
          name: "Cancel reminder",
        });
        const confirmCancel = button("Confirm cancellation");
        await cancel.press("Enter");
        await confirmCancel.waitFor();
        expect(cancellations).toEqual([]);
        await button("Back").press("Enter");
        expect(await confirmCancel.count()).toBe(0);
        expect(cancellations).toEqual([]);
        await cancel.press("Enter");
        await confirmCancel.press("Enter");
        await page
          .getByRole("alert")
          .getByText(/Could not complete/)
          .waitFor();
        await button("Retry the same request").press("Enter");
        await page
          .getByRole("status")
          .getByText("Operation confirmed.")
          .waitFor();
        expect(cancellations).toEqual([
          { reminderId: pending.id },
          { reminderId: pending.id },
        ]);
        await loadReminders.click();
        await processedRow.waitFor();
        expect(await pendingRow.count()).toBe(0);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );
});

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

  it.runIf(process.env.AGENDA_I02_EDGE === "1").each([
    {
      locale: "es-MX",
      deletion: "Eliminar cita",
      reviewLabel: "Consultar responsables afectados",
      confirmation: "Confirmar eliminación",
      backLabel: "Volver",
    },
    {
      locale: "en-US",
      deletion: "Delete appointment",
      reviewLabel: "Review affected assignees",
      confirmation: "Confirm deletion",
      backLabel: "Back",
    },
  ])(
    "exposes deletion readiness and recovery in Edge ($locale)",
    async ({ locale, deletion, reviewLabel, confirmation, backLabel }) => {
      const [bundle, css, html] = await Promise.all([
        buildBrowserBundle({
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
      const browser = await launchEdge();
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
        if (locale === "en-US") {
          await page.locator(".av-rail-foot button").first().press("Enter");
          await page.getByLabel(/^Idioma/).selectOption(locale);
          await page.locator(".av-rail nav button").first().press("Enter");
        }
        const axePath = process.env.AGENDA_W02_AXE_SCRIPT;
        if (axePath) {
          const script = await readFile(axePath);
          expect(createHash("sha256").update(script).digest("hex")).toBe(
            "29348999450cdf2849a8e70b7912fc2da85a849da39c0d0d5394f51d4a9ed95c",
          );
          await page.addScriptTag({ content: script.toString("utf8") });
        }
        const auditEditor = async (stage: string) => {
          if (!axePath) return;
          for (const colorScheme of ["light", "dark"] as const) {
            await page.emulateMedia({ colorScheme });
            expect(
              await page
                .locator(".agenda-app")
                .evaluate((app) => getComputedStyle(app).colorScheme),
            ).toBe(colorScheme);
            for (const width of [320, 1600]) {
              await page.setViewportSize({ width, height: 680 });
              const result = await page.evaluate(async () => {
                const { axe } = window as unknown as {
                  axe: {
                    run(
                      selector: string,
                      options: object,
                    ): Promise<{
                      violations: {
                        id: string;
                        nodes: { target: string[] }[];
                      }[];
                      incomplete: {
                        id: string;
                        nodes: { target: string[] }[];
                      }[];
                    }>;
                  };
                };
                const { violations, incomplete } = await axe.run(".editor", {
                  runOnly: {
                    type: "tag",
                    values: [
                      "wcag2a",
                      "wcag2aa",
                      "wcag21a",
                      "wcag21aa",
                      "wcag22aa",
                    ],
                  },
                });
                return {
                  violations: violations.map(({ id, nodes }) => ({
                    id,
                    targets: nodes.map(({ target }) => target),
                  })),
                  incomplete: incomplete.map(({ id, nodes }) => ({
                    id,
                    targets: nodes.map(({ target }) => target),
                  })),
                };
              });
              expect(
                result,
                `${locale} ${stage} ${colorScheme} ${width}px`,
              ).toEqual({ violations: [], incomplete: [] });
            }
          }
          await page.emulateMedia({ colorScheme: "light" });
          await page.setViewportSize({ width: 320, height: 680 });
        };
        await page.locator(".av-loaded > summary").press("Enter");
        await page
          .locator(".agenda-list")
          .getByRole("button", { name: fixture.title })
          .press("Enter");
        await page.locator(".appointment-actions summary").press("Enter");
        const trigger = page
          .locator(".appointment")
          .getByRole("button", { name: deletion, exact: true });
        await trigger.press("Enter");
        const editor = page.getByRole("region", {
          name: deletion,
          exact: true,
        });
        await editor.locator("h2:focus").waitFor();
        const review = editor.getByRole("button", {
          name: reviewLabel,
        });
        const confirm = editor.getByRole("button", {
          name: confirmation,
        });
        const back = editor.getByRole("button", {
          name: backLabel,
          exact: true,
        });
        const tree = await page.context().newCDPSession(page);
        const confirmationState = async () => {
          const { nodes } = await tree.send("Accessibility.getFullAXTree");
          const target = nodes.find(
            (node) =>
              !node.ignored &&
              node.role?.value === "button" &&
              node.name?.value === confirmation,
          );
          expect(target).toBeDefined();
          return (
            target?.properties?.find((property) => property.name === "disabled")
              ?.value.value === true
          );
        };
        expect(await confirmationState()).toBe(true);
        await auditEditor("before-preview");
        await page.keyboard.press("Tab");
        await review.and(page.locator(":focus")).waitFor();
        await page.keyboard.press("Enter");
        await editor
          .getByRole("alert")
          .getByText(
            locale === "es-MX" ? /No se pudo consultar/ : /Could not review/,
          )
          .waitFor();
        expect(await confirmationState()).toBe(true);
        await auditEditor("preview-error");
        await review.press("Enter");
        await vi.waitFor(
          async () => expect(await confirm.isEnabled()).toBe(true),
          { timeout: 5000 },
        );
        expect(await confirmationState()).toBe(false);
        await auditEditor("preview-ready");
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
    45_000,
  );
});

describe("I02 protected conversation transport", () => {
  const root = "/api/v1/ml/";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const id = "00000000-0000-4000-8000-000000000002";
  const settings = {
    microphone: true,
    notices: false,
    name: false,
    case: false,
    address: false,
    time: false,
    reason: false,
    rate: 1,
  } as const;
  const configured = { status: "configured", id, revision: 3 };
  const signal = new AbortController().signal;
  const unavailable = { status: "unavailable" };
  const audio = new Blob([new Uint8Array(48)], { type: "audio/wav" });

  it.each(["revoked", "changed", "offline", "closed", "denied"])(
    "guards hands-free startup when the session is %s",
    async (mode) => {
      const send = vi.fn<typeof fetch>();
      const transport = createHttpNluTransport({ voiceEnabled: true });
      const voice = transport.voice!;
      vi.stubGlobal("fetch", send);
      if (mode === "revoked") {
        send.mockResolvedValue(new Response(null, { status: 401 }));
      } else if (mode === "offline") {
        send.mockResolvedValueOnce(new Response(null, { status: 503 }));
      } else {
        send
          .mockResolvedValueOnce(
            Response.json({
              currentSessionId: mode === "changed" ? ownerId : id,
            }),
          )
          .mockResolvedValueOnce(new Response(null, { status: 401 }));
      }
      const opening = voice.configure(
        { ...settings, handsFree: true },
        signal,
        id,
      );
      if (mode === "closed") transport.close();
      await expect(opening).resolves.toEqual({
        status:
          mode === "offline" || mode === "closed"
            ? "unavailable"
            : "unauthorized",
      });
      expect(send.mock.calls.map(([url]) => url)).toEqual([
        "/api/v1/auth/sessions",
        ...(mode === "revoked" ? ["/api/v1/auth/refresh"] : []),
        ...(mode === "denied" ? [root + "voice/configure"] : []),
      ]);
      await expect(voice.transcribe(audio, signal, 3)).resolves.toEqual(
        unavailable,
      );
    },
  );

  it("revokes a late configuration and never uploads audio after close", async () => {
    const pending = Promise.withResolvers<Response>();
    const send = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", send);
    const transport = createHttpNluTransport({ voiceEnabled: true });
    const voice = transport.voice!;
    const configuring = voice.configure(settings, signal);
    transport.close();
    pending.resolve(Response.json(configured));
    await expect(configuring).resolves.toEqual(unavailable);
    await expect(voice.transcribe(audio, signal, 3)).resolves.toEqual(
      unavailable,
    );
    expect(send.mock.calls.map(([url]) => url)).toEqual([
      root + "voice/configure",
      root + "voice/" + id + "/revoke",
    ]);
  });

  it("drops an old transcript after replacing consent and keeps the new review scoped", async () => {
    const next = "00000000-0000-4000-8000-000000000003";
    const pending = Promise.withResolvers<Response>();
    const answer = {
      status: "clarification_required",
      questions: ["�Qu� fecha?"],
      transcriptRevision: 8,
    };
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(configured))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(
        Response.json({ ...configured, id: next, revision: 4 }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({
          status: "review_required",
          text: "Consulta ficticia",
          revision: 7,
        }),
      )
      .mockResolvedValueOnce(Response.json(answer))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", send);
    const transport = createHttpNluTransport({ voiceEnabled: true });
    const voice = transport.voice!;
    await expect(voice.configure(settings, signal)).resolves.toEqual({
      status: "configured",
      revision: 3,
    });
    const prior = voice.transcribe(audio, signal, 3);
    await expect(
      voice.configure({ ...settings, notices: true }, signal),
    ).resolves.toEqual({ status: "configured", revision: 4 });
    pending.resolve(
      Response.json({
        status: "review_required",
        text: "Texto revocado",
        revision: 6,
      }),
    );
    await expect(prior).resolves.toEqual(unavailable);
    await expect(voice.transcribe(audio, signal, 4)).resolves.toEqual({
      status: "review_required",
      text: "Consulta ficticia",
      revision: 7,
    });
    const edited = { revision: 7, text: "Consulta corregida", controls: [] };
    await expect(voice.prepare(edited, signal)).resolves.toEqual(answer);
    await expect(
      voice.prepare({ ...edited, revision: 8 }, signal),
    ).resolves.toEqual({ status: "unauthorized" });
    transport.close();
    const path = root + "voice/" + next + "/";
    expect(send.mock.calls.map(([url]) => url)).toEqual([
      root + "voice/configure",
      root + "voice/" + id + "/transcribe/3",
      root + "voice/configure",
      root + "voice/" + id + "/revoke",
      path + "transcribe/4",
      path + "prepare",
      path + "prepare",
      path + "revoke",
    ]);
    expect(send.mock.calls[4][1]).toMatchObject({
      method: "POST",
      body: audio,
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      headers: { "Content-Type": "audio/wav", "X-Agenda-CSRF": "1" },
    });
    expect(send.mock.calls[5][1]?.body).toBe(JSON.stringify(edited));
  });

  it("rejects invalid media before upload and discards malformed or failed speech", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(configured))
      .mockResolvedValueOnce(new Response(null, { status: 413 }))
      .mockResolvedValueOnce(
        Response.json({
          status: "review_required",
          revision: 1,
          text: "a".repeat(1025),
        }),
      )
      .mockRejectedValueOnce(new Error("synthetic disconnect"))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", send);
    const transport = createHttpNluTransport({ voiceEnabled: true });
    const voice = transport.voice!;
    await voice.configure(settings, signal);
    for (const body of [
      new Blob(["invalid"]),
      new Blob(["short"], { type: "audio/wav" }),
      new Blob([new Uint8Array(1920045)], { type: "audio/wav" }),
    ]) {
      await expect(voice.transcribe(body, signal, 3)).resolves.toEqual({
        status: "invalid",
      });
    }
    await expect(voice.transcribe(audio, signal, 0)).resolves.toEqual({
      status: "invalid",
    });
    expect(send).toHaveBeenCalledTimes(1);
    await expect(voice.transcribe(audio, signal, 3)).resolves.toEqual({
      status: "invalid",
    });
    await expect(voice.transcribe(audio, signal, 3)).resolves.toEqual(
      unavailable,
    );
    await expect(voice.transcribe(audio, signal, 3)).resolves.toEqual(
      unavailable,
    );
    transport.close();
    expect(send).toHaveBeenCalledTimes(5);
  });

  it("polls the same job after a transient failure and retires feedback on close", async () => {
    vi.useFakeTimers();
    const answer = { status: "review", views: [] };
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ownerId }))
      .mockResolvedValueOnce(Response.json({ id }, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ status: "WAITING" }))
      .mockResolvedValueOnce(Response.json({ status: "RUNNING" }))
      .mockResolvedValueOnce(
        Response.json({ status: "SUCCEEDED", result: answer }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", send);
    const transport = createHttpNluTransport({ feedbackEnabled: true });
    try {
      const pending = transport.prepare(
        { text: "Consulta sint�tica", controls: [] },
        signal,
      );
      await vi.advanceTimersByTimeAsync(0);
      for (const delay of [1000, 2000, 2000, 1000]) {
        const before = send.mock.calls.length;
        await vi.advanceTimersByTimeAsync(delay - 1);
        expect(send).toHaveBeenCalledTimes(before);
        await vi.advanceTimersByTimeAsync(1);
        expect(send).toHaveBeenCalledTimes(before + 1);
      }
      await expect(pending).resolves.toEqual(answer);
      await expect(transport.feedback!({ rating: "positive" })).resolves.toBe(
        "recorded",
      );
      transport.close();
      await expect(transport.feedback!({ rating: "negative" })).resolves.toBe(
        "unavailable",
      );
      expect(send.mock.calls.map(([url]) => url)).toEqual([
        "/api/v1/appointments/mine",
        root,
        ...Array(4).fill(root + id),
        root + id + "/feedback",
        root + id + "/cancel",
      ]);
    } finally {
      transport.close();
      vi.useRealTimers();
    }
  });
});
