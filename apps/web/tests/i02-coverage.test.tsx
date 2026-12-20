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
