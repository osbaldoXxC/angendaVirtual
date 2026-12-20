import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
});
