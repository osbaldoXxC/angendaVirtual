import { expect, it, vi, afterAll, beforeAll } from "vitest";
import { once } from "node:events";
import express from "express";
const id = "00000000-0000-4000-8000-000000000001",
  origin = "https://agenda.example.invalid",
  token = "A".repeat(43);
const headers = {
  Origin: origin,
  Cookie: "__Host-agenda_access=" + token,
  "X-Agenda-CSRF": "1",
  "Content-Type": "application/json",
};
const channel = { kind: "web" as const, origin },
  clock = () => new Date("2026-06-01T12:00:00Z");
const app = express();
let server: ReturnType<typeof app.listen>, base: string;
beforeAll(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("listener");
  base = "http://127.0.0.1:" + addr.port;
});
afterAll(async () => {
  server.close();
  await once(server, "close");
});
const post = (path: string, body: unknown = {}) =>
  fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
import traces from "../../../docs/operacion/evidencias/I02/T-030d/dispatch.json";
import { createMlCoordinatorRouter } from "../src/ml-coordinator-http.js";
const voice = {
  configure: vi.fn(),
  transcribe: vi.fn(),
  prepare: vi.fn(),
  click: vi.fn(),
  revoke: vi.fn(),
};
const runtime = {
  voice,
  submit: vi.fn(),
  poll: vi.fn(),
  cancel: vi.fn(),
  click: vi.fn(),
  feedback: vi.fn(),
};
app.use(
  createMlCoordinatorRouter({
    prisma: {} as never,
    channel,
    clock,
    textRuntime: runtime as never,
  }),
);
for (const [name, trace] of Object.entries(traces))
  it(name, async () => {
    vi.resetAllMocks();
    for (const [, state] of trace) {
      let res: Response,
        expected = 200,
        value: unknown = null;
      const audio = "/voice/" + id;
      switch (state) {
        case "configured":
          value = { status: "configured", id, revision: 1 };
          voice.configure.mockResolvedValue(value);
          res = await post("/voice/configure", { enabled: true });
          expect(voice.configure).toHaveBeenCalledWith(
            token,
            { enabled: true },
            expect.any(AbortSignal),
          );
          break;
        case "wrongType":
        case "tooShort":
        case "badRevision":
        case "audio":
        case "badAudio": {
          const length = state === "tooShort" ? 43 : 70000;
          const sizes: number[] = [];
          voice.transcribe.mockImplementation(
            async (_token, _id, _revision, open) => {
              for await (const block of open()) sizes.push(block.length);
              return state === "badAudio"
                ? { status: "invalid" }
                : { status: "review_required", text: "Prueba", revision: 2 };
            },
          );
          res = await fetch(
            base + audio + "/transcribe/" + (state === "badRevision" ? 0 : 1),
            {
              method: "POST",
              headers: {
                ...headers,
                "Content-Type":
                  state === "wrongType" ? "audio/mpeg" : "audio/wav",
              },
              body: new Uint8Array(length),
            },
          );
          expected =
            state === "wrongType"
              ? 415
              : state === "tooShort"
                ? 413
                : state === "audio"
                  ? 200
                  : 400;
          value =
            expected === 200
              ? { status: "review_required", text: "Prueba", revision: 2 }
              : expected === 400
                ? { status: "invalid" }
                : null;
          if (["audio", "badAudio"].includes(state)) {
            expect(sizes.reduce((a, b) => a + b, 0)).toBe(length);
            expect(Math.max(...sizes)).toBeLessThanOrEqual(65536);
          } else expect(voice.transcribe).not.toHaveBeenCalled();
          break;
        }
        case "prepare":
        case "click":
        case "offline":
          value = { status: "unavailable" };
          voice.click.mockResolvedValue(value);
          voice.prepare.mockRejectedValue(Error("offline"));
          if (state === "prepare") {
            value = { status: "unsupported" };
            voice.prepare.mockResolvedValue(value);
          } else {
            value = null;
            expected = 503;
          }
          res = await post(
            audio + (state === "click" ? "/click" : "/prepare"),
            { revision: 1 },
          );
          break;
        case "revoke":
        case "invalidRevoke":
          res = await post(
            audio + "/revoke",
            state === "revoke" ? {} : { unexpected: true },
          );
          expected = state === "revoke" ? 204 : 400;
          value = expected === 400 ? { status: "invalid" } : null;
          expect(voice.revoke).toHaveBeenCalledTimes(expected === 204 ? 1 : 0);
          break;
        case "waiting":
        case "running":
        case "unknown":
          value = { status: state.toUpperCase() };
          runtime.poll.mockResolvedValue(value);
          res = await fetch(base + "/" + id, { headers });
          if (state === "unknown") {
            expected = 503;
            value = null;
          }
          break;
        case "cancelled":
        case "pending":
        case "refused":
          value = {
            status: state === "pending" ? "cancellation-pending" : "cancelled",
          };
          runtime.cancel.mockResolvedValue(value);
          res = await post(
            "/" + id + "/cancel",
            state === "refused" ? { bad: true } : {},
          );
          expected =
            state === "refused" ? 400 : state === "pending" ? 202 : 200;
          if (expected === 400) {
            expect(runtime.cancel).not.toHaveBeenCalled();
            value = null;
          }
          break;
        case "rated":
        case "badRating":
          runtime.feedback.mockResolvedValue({
            status: state === "rated" ? "recorded" : "invalid",
          });
          res = await post("/" + id + "/feedback", {
            rating: state === "rated" ? "positive" : "?",
          });
          expected = state === "rated" ? 204 : 400;
          break;
        case "clicked":
          value = { status: "unavailable" };
          runtime.click.mockResolvedValue(value);
          res = await post("/" + id + "/click");
          break;
        default:
          if (state === "failed")
            runtime.submit.mockRejectedValue(Error("private failure"));
          else
            runtime.submit.mockResolvedValue({
              status: state === "hidden" ? "not-found" : state,
              jobId: id,
              scope: "private",
            });
          res = await post("/", { text: "Prueba", controls: [], ownerId: id });
          expected =
            state === "admitted"
              ? 201
              : state === "invalid"
                ? 400
                : state === "hidden"
                  ? 404
                  : state === "unauthorized"
                    ? 401
                    : state === "saturated"
                      ? 429
                      : 503;
          value =
            expected === 201
              ? { id }
              : expected === 429
                ? { code: "QUEUE_SATURATED" }
                : null;
      }
      expect(res.status).toBe(expected);
      expect(res.headers.get("cache-control")).toBe("no-store");
      if (value) expect(await res.json()).toEqual(value);
      else expect(await res.text()).toBe("");
    }
  });
