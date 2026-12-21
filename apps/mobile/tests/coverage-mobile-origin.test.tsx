import { expect, it, vi } from "vitest";
import { createOwnAgendaScopeRevalidator } from "../src/offline/android-persistent-clock-candidate";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/origin.json";
vi.mock("expo", () => ({ requireOptionalNativeModule: vi.fn() }));
vi.mock("expo-secure-store", () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 3 }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  sessionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  origin = "https://example.test",
  calendarId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const scope = { origin, actorId, ownerId: actorId, sessionId },
  active = { status: "active", id: sessionId.toUpperCase() },
  mine = { calendarId, ownerId: actorId };
const variants: Record<string, unknown[]> = {
  Invalid: [
    "not-url",
    "http://example.test",
    "https://example.test/",
    "https://other.test",
    "delegate",
    "malformed",
  ],
  Mismatch: [
    { status: "login" },
    { ...active, id: actorId },
    { ...active, id: null },
    { ...active, id: "bad" },
  ],
  Denied: [
    null,
    [],
    { ...mine, extra: 1 },
    { ...mine, ownerId: sessionId },
    { ...mine, calendarId: "bad" },
    { ...mine, ownerId: "bad" },
    { ...mine, calendarId: null },
    { ...mine, ownerId: null },
    "offline",
    "error",
    "403",
  ],
};
for (const [key, steps] of Object.entries(traces))
  for (const [index, v] of (variants[key] ?? ["normal"]).entries())
    it(key + " " + index, async () => {
      const loadCurrentSession = vi.fn(),
        read = vi.fn(),
        first = Promise.withResolvers<unknown>(),
        response = Promise.withResolvers<Response | null>(),
        last = Promise.withResolvers<unknown>();
      const opened = Promise.withResolvers<void>(),
        checked = Promise.withResolvers<void>();
      loadCurrentSession
        .mockReturnValueOnce(first.promise)
        .mockImplementationOnce(() => {
          checked.resolve();
          return last.promise;
        });
      read.mockImplementation(() => {
        opened.resolve();
        return response.promise;
      });
      let validate!: ReturnType<typeof createOwnAgendaScopeRevalidator>,
        result!: ReturnType<typeof validate>;
      for (const [action] of steps) {
        switch (action) {
          case "bind":
            validate = createOwnAgendaScopeRevalidator(
              v === "delegate"
                ? { ...scope, ownerId: calendarId }
                : v === "malformed"
                  ? { ...scope, actorId: "bad" }
                  : scope,
              key === "Invalid" && index < 4 ? String(v) : origin,
              { loadCurrentSession, read },
            );
            expect(loadCurrentSession).not.toHaveBeenCalled();
            break;
          case "badOrigin":
            expect(await validate()).toBeNull();
            expect(loadCurrentSession).not.toHaveBeenCalled();
            break;
          case "inspect":
            result = validate();
            expect(loadCurrentSession).toHaveBeenCalledOnce();
            expect(read).not.toHaveBeenCalled();
            break;
          case "mismatch":
            first.resolve(v);
            expect(await result).toBeNull();
            expect(read).not.toHaveBeenCalled();
            break;
          case "read":
            first.resolve(active);
            await Promise.race([opened.promise, result]);
            expect(read).toHaveBeenCalledExactlyOnceWith(
              "/api/v1/appointments/mine",
            );
            break;
          case "bad":
            if (v === "error") response.reject(Error("offline"));
            else
              response.resolve(
                v === "offline"
                  ? null
                  : v === "403"
                    ? new Response(null, { status: 403 })
                    : Response.json(v),
              );
            expect(await result).toBeNull();
            expect(loadCurrentSession).toHaveBeenCalledOnce();
            break;
          case "recheck":
            response.resolve(Response.json(mine));
            await Promise.race([checked.promise, result]);
            expect(loadCurrentSession).toHaveBeenCalledTimes(2);
            break;
          case "replace":
            last.resolve({ ...active, id: actorId });
            expect(await result).toBeNull();
            break;
          case "same":
            last.resolve(active);
            expect(await result).toEqual(scope);
            break;
          default:
            throw Error(action);
        }
      }
    });
