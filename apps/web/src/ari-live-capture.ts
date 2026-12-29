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

export const streamDefaults = {
  admissionChecks: 30,
  pollMs: 100,
  maxQueueSamples: 12 * 4096,
  maxQueueFrames: 192,
  coalesceSamples: 256,
};

/** Deliver audio in order, with a bounded in-memory queue while STT is admitted. */
export function createLiveCapture(
  revision: number | Promise<number | undefined>,
  signal: AbortSignal,
  request: RequestLive,
  partial: (text: string) => void,
  proposalId?: string,
  settings = streamDefaults,
): LiveCapture {
  if (
    Object.values(settings).some((v) => !Number.isSafeInteger(v) || v < 1) ||
    settings.maxQueueSamples > 12 * 4096 ||
    settings.maxQueueFrames > 192
  )
    throw new RangeError("Invalid stream limits");
  const controller = new AbortController();
  const live = AbortSignal.any([signal, controller.signal]);
  let path = "live/" + crypto.randomUUID();
  const queue: Int16Array[] = [];
  let buffered = 0;
  let seq = 0;
  let ready = false;
  let finishing = false;
  let denied = false;
  function stop(response?: NluClickResult) {
    if (response?.status === "unauthorized") denied = true;
    controller.abort();
  }
  // At 16 kHz the 256-frame API budget covers 60 s only with packed PCM.
  // Start immediately, then send full packets and drain the tail on finish.
  const packetSamples = Math.min(4096, settings.maxQueueSamples);
  const canSend = () =>
    !live.aborted &&
    queue.length > 0 &&
    (seq === 0 ||
      finishing ||
      buffered >= packetSamples ||
      queue.length >= settings.maxQueueFrames);
  let sending: Promise<void> | undefined;
  let result: Promise<NluClickResult | undefined> | undefined;
  const clear = () => {
    for (const frame of queue) frame.fill(0);
    queue.length = 0;
    buffered = 0;
  };
  live.addEventListener("abort", clear, { once: true });
  async function initialize() {
    // Buffer the onset while the replacement channel is authorized. A
    // revoked worker may still hold the account slot until it has stopped.
    const replacing = typeof revision !== "number";
    const current = replacing ? await revision : revision;
    if (live.aborted || !current) return stop();
    for (
      let attempt = 0;
      attempt < settings.admissionChecks && !live.aborted;
      attempt++
    ) {
      if (!result) {
        if (attempt) path = "live/" + crypto.randomUUID();
        const start = request(
          path,
          { revision: current, ...(proposalId ? { proposalId } : {}) },
          live,
        );
        result = start;
        void start.then(
          (response) => {
            // Only retry rejected admission. Never replay PCM or confirmations.
            if (
              !ready &&
              replacing &&
              !proposalId &&
              response?.status === "unavailable"
            ) {
              result = undefined;
            } else if (!ready || response?.status === "unauthorized")
              stop(response);
          },
          () => controller.abort(),
        );
      }
      const state = await request(path + "/frame", { action: "state" }, live);
      if (state?.status === "ready" && result) {
        ready = true;
        return;
      }
      if (state?.status !== "waiting") return stop(state);
      await new Promise<void>((resolve) =>
        setTimeout(resolve, settings.pollMs),
      );
    }
    controller.abort();
  }
  async function flush() {
    if (!ready) await initialize();
    while (canSend()) {
      const size =
        queue[0].length < settings.coalesceSamples
          ? queue[0].length
          : Math.min(buffered, packetSamples);
      const next = new Int16Array(size);
      let offset = 0;
      while (offset < size) {
        const chunk = queue.shift()!;
        const count = Math.min(chunk.length, size - offset);
        next.set(chunk.subarray(0, count), offset);
        if (count < chunk.length) queue.unshift(chunk.slice(count));
        chunk.fill(0);
        offset += count;
      }
      buffered -= next.length;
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
      if (response?.status !== "ready") return stop(response);
      seq++;
      if (!live.aborted && typeof response.text === "string")
        partial(response.text);
    }
  }
  function pump() {
    if (!sending && canSend())
      sending = flush()
        .catch(() => controller.abort())
        .finally(() => {
          sending = undefined;
          pump();
        });
  }
  return {
    frame(pcm) {
      if (live.aborted || finishing) return;
      if (
        !pcm.length ||
        pcm.length > 4096 ||
        buffered + pcm.length > settings.maxQueueSamples ||
        queue.length >= settings.maxQueueFrames
      ) {
        controller.abort();
        return;
      }
      buffered += pcm.length;
      queue.push(pcm.slice());
      pump();
    },
    async finish() {
      finishing = true;
      pump();
      while (sending && !live.aborted) await sending;
      if (!result || !seq || live.aborted) {
        controller.abort();
        return denied && !signal.aborted
          ? { status: "unauthorized" }
          : undefined;
      }
      const response = await request(
        path + "/frame",
        { action: "finish", seq },
        live,
      );
      if (response?.status !== "ready") {
        stop(response);
        return denied && !signal.aborted
          ? { status: "unauthorized" }
          : undefined;
      }
      const value = await result;
      if (!live.aborted || (denied && !signal.aborted)) return value;
    },
    cancel: () => controller.abort(),
  };
}
