import { afterEach, expect, test, vi } from "vitest";
import { VoiceCall } from "../src/ari-call";
import { startWavCapture } from "../src/wavMicrophone";

afterEach(() => vi.unstubAllGlobals());

function microphone() {
  const track = Object.assign(new EventTarget(), { stop: vi.fn() });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const processor = {
    ...node(),
    onaudioprocess: null as null | ((e: unknown) => void),
  };
  const close = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      }),
    },
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      sampleRate = 16000;
      state = "running";
      resume = vi.fn().mockResolvedValue(undefined);
      close = close;
      createMediaStreamSource = node;
      createScriptProcessor = () => processor;
      createGain = () => ({ ...node(), gain: { value: 1 } });
    },
  );
  return {
    track,
    close,
    feed: (samples: Float32Array) =>
      processor.onaudioprocess!({
        inputBuffer: { getChannelData: () => samples },
      }),
  };
}

test("call VAD tolerates a natural pause and ends after sustained silence", async () => {
  const mic = microphone();
  const capture = await startWavCapture(new AbortController().signal, true);
  mic.feed(new Float32Array(3200).fill(0.1));
  mic.feed(new Float32Array(24000));
  expect(mic.track.stop).not.toHaveBeenCalled();
  mic.feed(new Float32Array(3200).fill(0.1));
  mic.feed(new Float32Array(28000));
  expect((await capture.result).type).toBe("audio/wav");
  expect(mic.track.stop).toHaveBeenCalledOnce();
  expect(mic.close).toHaveBeenCalledOnce();
});

test("call silence is identifiable and releases the microphone", async () => {
  const mic = microphone();
  const capture = await startWavCapture(new AbortController().signal, true);
  mic.feed(new Float32Array(160000));
  await expect(capture.result).rejects.toMatchObject({ name: "NoSpeechError" });
  expect(mic.track.stop).toHaveBeenCalledOnce();
  expect(mic.close).toHaveBeenCalledOnce();
});

test("the hands-free microphone requests hardware AEC and tears down on track loss", async () => {
  const mic = microphone();
  const lost = vi.fn();
  const line = new VoiceCall(vi.fn(), lost);
  await line.connect();
  expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
    audio: expect.objectContaining({
      echoCancellation: true,
      noiseSuppression: true,
      channelCount: 1,
    }),
    video: false,
  });
  const turn = line.listen(new AbortController().signal, undefined, () => "");
  mic.feed(new Float32Array(3200).fill(0.2));
  mic.track.dispatchEvent(new Event("ended"));
  await expect(turn.result).rejects.toThrow("Microphone ended");
  expect(line.state).toBe("closed");
  expect(mic.track.stop).toHaveBeenCalledOnce();
  expect(mic.close).toHaveBeenCalledOnce();
  expect(lost).toHaveBeenCalledOnce();
});
