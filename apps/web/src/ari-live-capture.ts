import type { NluClickResult } from "./NluConversation";

type RequestLive = (
  operation: string,
  body: object,
  signal: AbortSignal,
) => Promise<NluClickResult | undefined>;

export type LiveCapture = {
  frame(pcm: Int16Array): void;
  finish(): Promise<NluClickResult | undefined>;
  cancel(): void;
};

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 100));

/** Deliver audio in order, with a bounded in-memory queue while STT is admitted. */
export function createLiveCapture(
  revision: number,
  signal: AbortSignal,
  request: RequestLive,
  partial: (text: string) => void,
  proposalId?: string,
): LiveCapture {
  const controller = new AbortController();
  const live = AbortSignal.any([signal, controller.signal]);
  const path = "live/" + crypto.randomUUID();
  const queue: Int16Array[] = [];
  let seq = 0;
  let ready = false;
  let sending: Promise<void> | undefined;
  let result: Promise<NluClickResult | undefined> | undefined;
  const clear = () => {
    for (const frame of queue) frame.fill(0);
    queue.length = 0;
  };
  live.addEventListener("abort", clear, { once: true });
  async function initialize() {
    if (!result) {
      const start = request(
        path,
        { revision, ...(proposalId ? { proposalId } : {}) },
        live,
      );
      result = start;
      void start.then(
        () => {
          if (!ready) controller.abort();
        },
        () => controller.abort(),
      );
    }
    for (let attempt = 0; attempt < 30 && !live.aborted; attempt++) {
      const state = await request(path + "/frame", { action: "state" }, live);
      if (state?.status === "ready") {
        ready = true;
        return;
      }
      if (state?.status !== "waiting") break;
      await pause();
    }
    controller.abort();
  }
  async function flush() {
    if (!ready) await initialize();
    while (!live.aborted && queue.length) {
      const next = queue.shift()!;
      const encoded = new Uint8Array(next.length * 2);
      const view = new DataView(encoded.buffer);
      next.forEach((value, index) => view.setInt16(index * 2, value, true));
      next.fill(0);
      const pcm = btoa(String.fromCharCode(...encoded));
      encoded.fill(0);
      const response = await request(
        path + "/frame",
        { action: "frame", seq, pcm },
        live,
      );
      if (response?.status !== "ready") {
        controller.abort();
        return;
      }
      seq++;
      if (!live.aborted && typeof response.text === "string")
        partial(response.text);
    }
  }
  function pump() {
    if (!sending)
      sending = flush().finally(() => {
        sending = undefined;
        if (!live.aborted && queue.length) pump();
      });
  }
  return {
    frame(pcm) {
      if (live.aborted) return;
      if (queue.length >= 12) {
        controller.abort();
        return;
      }
      queue.push(pcm.slice());
      pump();
    },
    async finish() {
      while (sending && !live.aborted) await sending;
      if (!result || !seq || live.aborted) {
        controller.abort();
        return;
      }
      if (
        (await request(path + "/frame", { action: "finish", seq }, live))
          ?.status !== "ready"
      ) {
        controller.abort();
        return;
      }
      return await result;
    },
    cancel: () => controller.abort(),
  };
}
