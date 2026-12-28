import { describe, expect, it, vi } from "vitest";
import { createLiveCapture } from "../src/ari-live-capture.js";
import type { NluClickResult } from "../src/NluConversation.js";

describe("Ari live capture", () => {
  it("sends ordered PCM frames and displays partials before finishing", async () => {
    const finalize = Promise.withResolvers<NluClickResult>();
    const partial = vi.fn();
    const bodies: object[] = [];
    const capture = createLiveCapture(
      3,
      new AbortController().signal,
      async (path, body) => {
        bodies.push(body);
        if (!path.endsWith("/frame")) return finalize.promise;
        if ("action" in body && body.action === "finish") {
          finalize.resolve({
            status: "review_required",
            text: "Agenda mañana",
            revision: 4,
          });
        }
        return { status: "ready", text: "Agenda" };
      },
      partial,
    );
    capture.frame(Int16Array.from([1, -2]));
    capture.frame(Int16Array.from([3]));
    expect(await capture.finish()).toMatchObject({
      status: "review_required",
      revision: 4,
    });
    expect(partial).toHaveBeenCalledWith("Agenda");
    expect(bodies).toEqual([
      { revision: 3 },
      { action: "state" },
      { action: "frame", seq: 0, pcm: "AQD+/w==" },
      { action: "frame", seq: 1, pcm: "AwA=" },
      { action: "finish", seq: 2 },
    ]);
  });

  it("cancels instead of buffering audio for an unresponsive worker", async () => {
    let connection: AbortSignal | undefined;
    const capture = createLiveCapture(
      1,
      new AbortController().signal,
      async (_path, _body, signal) => {
        connection = signal;
        return { status: "waiting" };
      },
      () => {},
    );
    for (let index = 0; index < 13; index++)
      capture.frame(new Int16Array(4096));
    expect(await capture.finish()).toBeUndefined();
    expect(connection?.aborted).toBe(true);
  });
});

it("discards delayed STT results after abort even if the adapter ignores its signal", async () => {
  const done = Promise.withResolvers<NluClickResult>();
  const finishing = Promise.withResolvers<void>();
  const controller = new AbortController();
  const capture = createLiveCapture(
    1,
    controller.signal,
    async (path, body) => {
      if (!path.endsWith("/frame")) return done.promise;
      if ("action" in body && body.action === "finish") finishing.resolve();
      return { status: "ready" };
    },
    vi.fn(),
  );
  capture.frame(new Int16Array(1024));
  const result = capture.finish();
  await finishing.promise;
  controller.abort();
  done.resolve({ status: "review_required", text: "late", revision: 3 });
  expect(await result).toBeUndefined();
});

it("batches small blocks without exceeding the backend frame limit", async () => {
  const done = Promise.withResolvers<NluClickResult>();
  const sizes: number[] = [];
  const capture = createLiveCapture(
    1,
    new AbortController().signal,
    async (path, body) => {
      if (!path.endsWith("/frame")) return done.promise;
      if ("pcm" in body && typeof body.pcm === "string")
        sizes.push(atob(body.pcm).length);
      if ("action" in body && body.action === "finish")
        done.resolve({ status: "review_required", text: "hola", revision: 3 });
      return { status: "ready" };
    },
    vi.fn(),
  );
  for (let i = 0; i < 5; i++) capture.frame(new Int16Array(1024));
  await capture.finish();
  expect(sizes).toEqual([8192, 2048]);
});
