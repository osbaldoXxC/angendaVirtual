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

it("fits a minute of real-time microphone blocks in 256 ordered packets with no missing samples", async () => {
  const end = Promise.withResolvers<NluClickResult>();
  const packets: Buffer[] = [];
  const capture = createLiveCapture(
    1,
    new AbortController().signal,
    async (path, body) => {
      if (!path.endsWith("/frame")) return end.promise;
      if ("seq" in body) expect(body.seq).toBe(packets.length);
      if ("pcm" in body && typeof body.pcm === "string")
        packets.push(Buffer.from(body.pcm, "base64"));
      if ("action" in body && body.action === "finish")
        end.resolve({ status: "review_required" });
      return { status: "ready" };
    },
    vi.fn(),
  );
  const source = Int16Array.from({ length: 60 * 16000 }, (_, i) => i);
  for (let start = 0; start < source.length;) {
    const limit = start + (start ? 1024 : 704);
    capture.frame(source.subarray(start, limit));
    start = limit;
    // Even when the server drains faster than the microphone.
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  expect(packets.length).toBeGreaterThan(1);
  expect((await capture.finish())?.status).toBe("review_required");
  expect(packets.length).toBeLessThanOrEqual(256);
  expect(packets.every((packet) => packet.length <= 8192)).toBe(true);
  expect(Buffer.concat(packets).equals(Buffer.from(source.buffer))).toBe(true);
});

it.each(["state", "frame", "finish"])(
  "propagates unauthorized during %s instead of retrying",
  async (action) => {
    const capture = createLiveCapture(
      1,
      new AbortController().signal,
      async (path, body) => {
        if (!path.endsWith("/frame")) return new Promise<never>(() => {});
        return {
          status:
            "action" in body && body.action === action
              ? "unauthorized"
              : "ready",
        };
      },
      vi.fn(),
    );
    capture.frame(new Int16Array(1024));
    expect(await capture.finish()).toEqual({ status: "unauthorized" });
  },
);
