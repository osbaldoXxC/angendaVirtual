import { test, expect, vi, afterEach } from "vitest";
import { createPrivateWebTransport } from "../src/private-web-transport.mjs";
import { createPrivateWebCache } from "../src/private-web-cache.mjs";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/private.json";
afterEach(() => vi.unstubAllGlobals());
const baseUrl = "https://example.invalid",
  scope = {
    sessionId: "s",
    actorId: "a",
    ownerId: "o",
    representation: "/api/v1/list",
    parameters: "page=1",
  };
const etag = '"sample"';
for (const [scenario, steps] of Object.entries(traces)) {
  const variants: Record<string, string[]> = {
    Invalid: ["origin", "fetch"],
    Rejected: [
      "https://other.invalid/",
      "https://user@example.invalid/",
      "/list#tag",
      "/list?query",
      "parameters",
    ],
    Malformed: ["missing", "mime", "empty"],
    Fresh: ["etag", "fallback"],
  };
  for (const variant of variants[scenario] ?? ["normal"])
    test(scenario + " " + variant, async () => {
      const fetcher = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetcher);
      const transport = createPrivateWebTransport({ baseUrl });
      const cache = createPrivateWebCache({
        baseUrl,
        fetchImpl: fetcher,
        maxEntries: 1,
      });
      for (const [action] of steps) {
        switch (action) {
          case "rejectConfig":
            expect(() =>
              createPrivateWebTransport(
                variant === "origin"
                  ? { baseUrl: "http://example.invalid" }
                  : { baseUrl, fetchImpl: null },
              ),
            ).toThrow(TypeError);
            expect(fetcher).not.toHaveBeenCalled();
            break;
          case "rejectScope":
            await expect(
              transport({
                scope: {
                  ...scope,
                  ...(variant === "parameters"
                    ? { parameters: null }
                    : { representation: variant }),
                },
              }),
            ).rejects.toThrow(TypeError);
            expect(fetcher).not.toHaveBeenCalled();
            break;
          case "invalidResponse":
            fetcher.mockResolvedValueOnce(
              variant === "missing"
                ? Response.json({})
                : new Response(variant === "empty" ? null : "text", {
                    headers: { etag },
                  }),
            );
            await expect(transport({ scope })).rejects.toThrow(
              "validator or JSON",
            );
            break;
          case "deny":
            fetcher.mockResolvedValueOnce(new Response(null, { status: 403 }));
            await expect(transport({ scope })).resolves.toEqual({
              status: 403,
            });
            break;
          case "retrieve": {
            fetcher.mockResolvedValueOnce(
              Response.json({ name: "Sample" }, { headers: { etag } }),
            );
            const value = await cache.read(scope);
            expect(value).toEqual({ name: "Sample" });
            value.name = "changed";
            const [url, init] = fetcher.mock.calls[0];
            expect(String(url)).toBe(baseUrl + "/api/v1/list?page=1");
            expect(init).toMatchObject({
              cache: "no-store",
              redirect: "error",
              credentials: "include",
              method: "GET",
            });
            expect(new Headers(init?.headers).has("If-None-Match")).toBe(false);
            break;
          }
          case "revalidate":
            fetcher.mockResolvedValueOnce(
              new Response(null, {
                status: 304,
                headers: variant === "etag" ? { etag } : {},
              }),
            );
            await expect(cache.read(scope)).resolves.toEqual({
              name: "Sample",
            });
            expect(
              new Headers(fetcher.mock.calls[1][1]?.headers).get(
                "If-None-Match",
              ),
            ).toBe(etag);
            break;
          case "clear":
            cache.clear();
            expect(fetcher).toHaveBeenCalledTimes(2);
            break;
          case "reload":
            fetcher.mockResolvedValueOnce(
              Response.json({ name: "New" }, { headers: { etag: '"next"' } }),
            );
            await expect(cache.read(scope)).resolves.toEqual({ name: "New" });
            expect(
              new Headers(fetcher.mock.calls[2][1]?.headers).has(
                "If-None-Match",
              ),
            ).toBe(false);
            break;
          default:
            throw Error(action);
        }
      }
    });
}
