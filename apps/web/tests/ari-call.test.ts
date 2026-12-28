import { afterEach, expect, test, vi } from "vitest";
import {
  VoiceCall,
  callDefaults,
  canInterpretSpeech,
  endpoint,
} from "../src/ari-call";

afterEach(() => vi.useRealTimers());

function setup(options: Partial<typeof callDefaults> = {}) {
  const stop = vi.fn(),
    disconnected = vi.fn(),
    frames = vi.fn();
  const line = new VoiceCall(stop, disconnected, options);
  let text = "";
  function listen(interrupt?: () => void, stream = true) {
    const abort = new AbortController();
    return {
      ...line.listen(
        abort.signal,
        stream ? frames : undefined,
        () => text,
        interrupt,
      ),
      abort,
    };
  }
  function audio(ms: number, amplitude = 0) {
    for (let i = 0; i < ms; i += 20)
      line.feed(new Int16Array(320).fill(amplitude));
  }
  return {
    line,
    stop,
    disconnected,
    frames,
    listen,
    audio,
    partial: (v: string) => {
      text = v;
    },
  };
}

test("an unfinished sentence spans natural pauses; changing partials must stabilize", async () => {
  const { line, listen, audio, partial } = setup();
  const turn = listen(undefined, false);
  audio(400, 3200);
  partial("agenda una cita para");
  audio(2300);
  expect(line.state).toBe("WAITING_END");
  audio(300, 3200);
  partial("agenda una cita para mañana.");
  audio(800);
  partial("agenda una cita para mañana a las tres.");
  audio(200);
  expect(line.state).toBe("WAITING_END");
  audio(300);
  expect(line.state).toBe("TRANSCRIBING");
  // 3.8 s before the last partial, one observation block and 450 ms rounded up to 20 ms blocks.
  expect((await turn.result).size).toBe(44 + (3800 + 20 + 460) * 32);
  line.close();
});

test("noise, clicks, prolonged silence and residual speaker echo never start STT", async () => {
  const { line, listen, audio, frames, stop } = setup();
  const turn = listen();
  audio(120000);
  audio(2000, 300);
  audio(60, 8000);
  audio(200);
  expect(line.state).toBe("LISTENING");
  line.playback(true);
  audio(5000, 900);
  expect(stop).not.toHaveBeenCalled();
  expect(frames).not.toHaveBeenCalled();
  line.playback(false);
  audio(200, 900);
  expect(frames).not.toHaveBeenCalled();
  turn.abort.abort();
  await expect(turn.result).rejects.toMatchObject({ name: "AbortError" });
  line.close();
});

test("barge-in stops playback once, retains onset and re-arms without overlapping turns", async () => {
  const { line, listen, audio, stop, frames } = setup();
  line.playback(true);
  const turn = listen();
  expect(() => listen()).toThrow();
  audio(200, 5000);
  expect(stop).toHaveBeenCalledOnce();
  expect(frames).toHaveBeenCalledTimes(10);
  line.playback(false);
  expect(line.state).toBe("USER_SPEAKING");
  audio(1800);
  await turn.result;
  line.playback(true);
  const next = listen();
  line.playback(false);
  expect(line.state).toBe("LISTENING");
  line.close();
  await expect(next.result).rejects.toMatchObject({ name: "AbortError" });
});

test("speech while processing invalidates late output and streams the new turn from its first block", async () => {
  const { line, listen, audio, frames } = setup();
  const pending = Promise.withResolvers<string>();
  const speak = vi.fn();
  let next: ReturnType<typeof listen> | undefined;
  const first = listen(() => {
    first.abort.abort();
    next = listen();
  });
  audio(300, 4000);
  audio(1800);
  await first.result;
  const answer = pending.promise.then((text) => {
    if (!first.abort.signal.aborted) speak(text);
  });
  frames.mockClear();
  audio(300, 4000);
  expect(frames).toHaveBeenCalledTimes(15);
  pending.resolve("too late");
  await answer;
  expect(speak).not.toHaveBeenCalled();
  audio(1800);
  expect(await next?.result).toBeInstanceOf(Blob);
  line.close();
});

test("disconnect clears audio, prevents late input and closes only once", async () => {
  const { line, listen, audio, frames, stop } = setup();
  const turn = listen();
  audio(200, 3500);
  const block = frames.mock.calls[0][0];
  line.close();
  line.close();
  audio(500, 3500);
  expect(block.every((n: number) => n === 0)).toBe(true);
  expect(stop).toHaveBeenCalledOnce();
  expect(line.state).toBe("closed");
  expect(() => listen()).toThrow();
  await expect(turn.result).rejects.toMatchObject({ name: "AbortError" });
});

test("processing and playback watchdogs are configurable and cancelled on close", async () => {
  vi.useFakeTimers();
  const { line, listen, audio, disconnected, stop } = setup({
    processingMs: 80,
    playbackMs: 100,
  });
  const turn = listen();
  line.playback(true);
  vi.advanceTimersByTime(100);
  expect(stop).toHaveBeenCalledOnce();
  expect(line.state).toBe("LISTENING");
  audio(500, 5000);
  audio(1800);
  await turn.result;
  vi.advanceTimersByTime(80);
  expect(disconnected).toHaveBeenCalledOnce();
  expect(line.state).toBe("closed");
  expect(vi.getTimerCount()).toBe(0);
});

test("limits fail closed and partials never constitute a confirmation", async () => {
  expect(() => setup({ maxTurnMs: 61000 })).toThrow();
  expect(() => setup({ minRms: NaN })).toThrow();
  expect(endpoint("confirmo", callDefaults)).toBe(callDefaults.completeMs);
  expect(endpoint("at the", callDefaults)).toBe(callDefaults.unfinishedMs);
  const { listen, audio, disconnected } = setup({ maxTurnMs: 300 });
  const turn = listen();
  audio(400, 5000);
  await expect(turn.result).rejects.toThrow(/limit/);
  expect(disconnected).toHaveBeenCalledOnce();
});

test("T06: 200 ms onset with 300 ms pre-roll and a 900 ms endpoint", async () => {
  const { line, listen, audio } = setup();
  const turn = listen(undefined, false);
  audio(1500);
  audio(180, 3000);
  expect(line.state).toBe("LISTENING");
  audio(20, 3000);
  expect(line.state).toBe("USER_SPEAKING");
  audio(880);
  expect(line.state).toBe("WAITING_END");
  audio(20);
  expect((await turn.result).size).toBe(44 + 1400 * 32);
  expect(line.state).toBe("TRANSCRIBING");
  line.processing();
  expect(line.state).toBe("PROCESSING");
  line.settled();
  expect(line.state).toBe("LISTENING");
  line.close();
});
test("T08: a reply just after TTS retains soft initial sounds but excludes speaker output", async () => {
  const { line, listen, audio } = setup();
  line.playback(true);
  const turn = listen(undefined, false);
  audio(800, 600);
  line.playback(false);
  audio(100, 650);
  audio(300, 5000);
  audio(900);
  const data = await (await turn.result).arrayBuffer();
  const pcm = new Int16Array(data, 44);
  expect(pcm[0]).toBe(650);
  expect(pcm).not.toContain(600);
  line.close();
});

test("a weak possessive does not discard a corroborated personal lookup", () => {
  const query = "Consulta mis citas de mañana.";
  expect(canInterpretSpeech(query, "consulta mi citas de mañana", 0.37)).toBe(
    true,
  );
  expect(canInterpretSpeech(query, "consulta mis citas de hoy", 0.37)).toBe(
    false,
  );
  expect(canInterpretSpeech(query, "", 0.37)).toBe(false);
  for (const text of [
    "confirmo",
    "borra mis citas",
    "consulta mis citas y borra una",
    "consulta las citas de Ana",
    "una cita",
  ]) {
    expect(canInterpretSpeech(text, text, 0.37)).toBe(false);
  }
  for (const score of [0, -1, NaN, Infinity, 1.1])
    expect(canInterpretSpeech(query, query, score)).toBe(false);
});
