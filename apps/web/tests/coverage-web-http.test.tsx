import { test, vi, expect, afterEach } from "vitest";
import {
  post,
  getWithSession,
  getConditionalAppointment,
  postReadWithSession,
  listAppointments,
} from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/http.json";
afterEach(() => vi.unstubAllGlobals());
const path = "/api/v1/appointments/",
  search = "/api/v1/appointment-search/",
  refresh = "/api/v1/auth/refresh";
for (const [scenario, steps] of Object.entries(traces)) {
  const variants: Record<string, string[]> = {
    Rejected: [
      "bad",
      "//example.invalid",
      "/api/v1/list?query",
      "/api/v1/list#hash",
    ],
    ConditionalResult: ["tag", "plain"],
    Listed: ["next", "first"],
    Retrieved: [
      search,
      search + "tolerant/",
      "/api/v1/appointments/civil/recurrence-preview",
      "/api/v1/civil-series-drafts/00000000-0000-4000-8000-000000000001/window",
    ],
  };
  for (const variant of variants[scenario] ?? ["normal"])
    test(scenario + " " + variant, async () => {
      const fetcher = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetcher);
      const deferred = Promise.withResolvers<Response>();
      let result: Promise<Response[]> | undefined;
      const response = (status: number) => new Response(null, { status });
      for (const [action] of steps) {
        switch (action) {
          case "invalidPath":
            expect(() => post(variant, {})).toThrow("Invalid API path");
            expect(fetcher).not.toHaveBeenCalled();
            break;
          case "invalidRead":
            expect(() => postReadWithSession(path, {})).toThrow("Invalid read");
            expect(fetcher).not.toHaveBeenCalled();
            break;
          case "conditional": {
            const etag = variant === "tag" ? '"sample"' : undefined;
            fetcher.mockResolvedValueOnce(response(401));
            expect((await getConditionalAppointment(path, etag)).status).toBe(
              401,
            );
            expect(fetcher).toHaveBeenCalledTimes(1);
            expect(fetcher.mock.calls[0][1]?.headers).toEqual({
              Accept: "application/json",
              ...(etag ? { "If-None-Match": etag } : {}),
            });
            break;
          }
          case "write":
            fetcher.mockResolvedValueOnce(response(401));
            expect((await post(path, { title: "Example" })).status).toBe(401);
            expect(fetcher).toHaveBeenCalledTimes(1);
            expect(fetcher).toHaveBeenCalledWith(path, {
              method: "POST",
              credentials: "same-origin",
              cache: "no-store",
              redirect: "error",
              body: JSON.stringify({ title: "Example" }),
              headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                "X-Agenda-CSRF": "1",
              },
            });
            break;
          case "list":
            fetcher.mockResolvedValueOnce(response(200));
            await listAppointments(variant === "next" ? "cursor" : undefined);
            expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual(
              variant === "next"
                ? { limit: 25, cursor: "cursor" }
                : { limit: 25 },
            );
            break;
          case "read":
            fetcher.mockResolvedValueOnce(response(200));
            await postReadWithSession(variant, { limit: 1 });
            expect(fetcher).toHaveBeenCalledWith(
              variant,
              expect.objectContaining({ method: "POST", body: '{"limit":1}' }),
            );
            break;
          case "parallel":
            fetcher
              .mockResolvedValueOnce(response(401))
              .mockResolvedValueOnce(response(401))
              .mockReturnValueOnce(deferred.promise);
            result = Promise.all([
              getWithSession(path),
              postReadWithSession(search, { limit: 1 }),
            ]);
            await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
            expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
              path,
              search,
              refresh,
            ]);
            break;
          case "deny":
            deferred.resolve(response(401));
            expect((await result!).map((r) => r.status)).toEqual([401, 401]);
            expect(fetcher).toHaveBeenCalledTimes(3);
            break;
          case "renew":
            fetcher
              .mockResolvedValueOnce(response(200))
              .mockResolvedValueOnce(response(401));
            deferred.resolve(response(204));
            await result;
            expect(fetcher).toHaveBeenCalledTimes(5);
            break;
          case "retryReads":
            expect((await result!).map((r) => r.status)).toEqual([200, 401]);
            expect(fetcher.mock.calls.slice(3)).toEqual(
              fetcher.mock.calls.slice(0, 2),
            );
            break;
          default:
            throw Error(action);
        }
      }
    });
}
