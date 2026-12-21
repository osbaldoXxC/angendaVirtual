import { expect, it, vi } from "vitest";
import traces from "../docs/operacion/evidencias/I02/T-030e/cache.json" with { type: "json" };
const source = "../packages/shared/src/revalidated-cache.mjs";
const scope = {
  sessionId: "s",
  actorId: "a",
  ownerId: "o",
  representation: "agenda",
  parameters: "week",
};
type Scope = typeof scope;
type Call = { scope: Scope; etag?: string; signal: AbortSignal };
type Body = { events: string[] };
type Reply = { status: number; etag?: string; body?: Body };
const {
  createRevalidatedCache,
}: {
  createRevalidatedCache(input: {
    request: (call: Call) => Promise<Reply>;
    maxEntries: number;
  }): {
    read(context: Scope): Promise<Body>;
    invalidate(context: Scope): void;
    clear(): void;
  };
} = await import(source);
const snapshot = (version: string): Reply => ({
  status: 200,
  etag: version,
  body: { events: [version] },
});
for (const [name, trace] of Object.entries(traces)) {
  const fields =
    name === "Isolated" || name === "InvalidScope"
      ? Object.keys(scope)
      : ["ownerId"];
  for (const field of fields)
    it(name + " " + field, async () => {
      const request = vi.fn<(call: Call) => Promise<Reply>>();
      const cache = createRevalidatedCache({ request, maxEntries: 1 });
      let finish!: (value: Reply) => void,
        late!: Promise<Body>,
        signal!: AbortSignal;
      for (const [, state] of trace) {
        switch (state) {
          case "invalidLimit":
            for (const maxEntries of [0, -1, 1.5])
              expect(() =>
                createRevalidatedCache({ request, maxEntries }),
              ).toThrow(TypeError);
            expect(request).not.toHaveBeenCalled();
            break;
          case "invalidScope":
            await expect(cache.read({ ...scope, [field]: "" })).rejects.toThrow(
              "Incomplete cache scope",
            );
            expect(request).not.toHaveBeenCalled();
            break;
          case "coldRetry":
          case "repeated304":
            request
              .mockResolvedValueOnce({ status: 304 })
              .mockResolvedValueOnce(
                state === "coldRetry" ? snapshot("v1") : { status: 304 },
              );
            if (state === "coldRetry")
              expect(await cache.read(scope)).toEqual({ events: ["v1"] });
            else
              await expect(cache.read(scope)).rejects.toThrow(
                "cannot be safely revalidated",
              );
            expect(request.mock.calls.map(([call]) => call.etag)).toEqual([
              undefined,
              undefined,
            ]);
            break;
          case "cached": {
            const first = snapshot("v1");
            request.mockResolvedValueOnce(first);
            const result = await cache.read(scope);
            expect(result).toEqual({ events: ["v1"] });
            expect(Object.isFrozen(request.mock.calls[0][0].scope)).toBe(true);
            result.events.push("edited");
            first.body!.events.length = 0;
            break;
          }
          case "matching":
          case "changed":
          case "preserved": {
            const version = state === "matching" ? "v1" : "v2";
            request.mockResolvedValueOnce(
              state === "changed"
                ? snapshot(version)
                : { status: 304, etag: version },
            );
            expect(await cache.read(scope)).toEqual({ events: [version] });
            expect(request.mock.lastCall![0].etag).toBe(
              state === "preserved" ? "v2" : "v1",
            );
            break;
          }
          case "isolated":
          case "evicted":
            request.mockResolvedValueOnce(snapshot("other"));
            expect(await cache.read({ ...scope, [field]: "other" })).toEqual({
              events: ["other"],
            });
            expect(request.mock.lastCall![0].etag).toBeUndefined();
            if (state === "evicted") {
              request.mockResolvedValueOnce(snapshot("v2"));
              expect(await cache.read(scope)).toEqual({ events: ["v2"] });
              expect(request.mock.lastCall![0].etag).toBeUndefined();
            }
            break;
          case "reading":
            request.mockImplementationOnce(
              (call) =>
                new Promise((resolve) => {
                  signal = call.signal;
                  finish = resolve;
                }),
            );
            late = cache.read(scope);
            expect(signal.aborted).toBe(false);
            expect(request.mock.lastCall![0].etag).toBe("v1");
            break;
          case "invalidated":
          case "cleared":
          case "replaced":
            if (state === "invalidated") cache.invalidate(scope);
            else if (state === "cleared") cache.clear();
            else {
              request.mockResolvedValueOnce(snapshot("v2"));
              expect(await cache.read(scope)).toEqual({ events: ["v2"] });
            }
            expect(signal.aborted).toBe(true);
            finish(snapshot("obsolete"));
            await expect(late).rejects.toThrow("Cache context changed");
            break;
          case "refetched":
            request.mockResolvedValueOnce(snapshot("v3"));
            expect(await cache.read(scope)).toEqual({ events: ["v3"] });
            expect(request.mock.lastCall![0].etag).toBeUndefined();
            break;
          case "revoked":
          case "missingTag":
          case "noBody":
          case "wrongTag":
          case "dirty304": {
            const replies: Reply[] =
              state === "revoked"
                ? [401, 403, 404].map((status) => ({ status }))
                : state === "missingTag"
                  ? [{ status: 200, etag: "", body: { events: [] } }]
                  : state === "noBody"
                    ? [{ status: 200, etag: "v2" }]
                    : state === "wrongTag"
                      ? [{ status: 304, etag: "v0" }]
                      : [{ status: 304, etag: "v1", body: { events: [] } }];
            for (const reply of replies) {
              request.mockResolvedValueOnce(reply);
              await expect(cache.read(scope)).rejects.toThrow(
                "cannot be safely revalidated",
              );
              expect(request.mock.lastCall![0].etag).toBe("v1");
              request.mockResolvedValueOnce(snapshot("v1"));
              expect(await cache.read(scope)).toEqual({ events: ["v1"] });
              expect(request.mock.lastCall![0].etag).toBeUndefined();
            }
            break;
          }
          default:
            throw Error("Unmapped state " + state);
        }
      }
    });
}
