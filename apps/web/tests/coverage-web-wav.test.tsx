import { test, vi, expect, afterEach } from "vitest";
import { startWavCapture, type WavCapture } from "../src/wavMicrophone";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/wav.json";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
for (const [scenario, steps] of Object.entries(traces)) {
  const variants: Record<string, string[]> = {
    Invalid: ["signal", "abort", "missing"],
    Rejected: ["rate", "denied", "suspended", "tracks"],
    Empty: ["none", "zeros"],
    Saved: ["normal", "closed"],
  };
  for (const variant of variants[scenario] ?? ["normal"])
    test(scenario + " " + variant, async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const controller = new AbortController(),
        track = Object.assign(new EventTarget(), { stop: vi.fn() });
      const stream = {
        getTracks: () => [track],
        getAudioTracks: () => (variant === "tracks" ? [] : [track]),
      };
      const permission = Promise.withResolvers<typeof stream>();
      const getUserMedia = vi.fn().mockResolvedValue(stream);
      const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
      const source = node(),
        mute = { ...node(), gain: { value: 1 } },
        processor = {
          ...node(),
          onaudioprocess: null as null | ((event: unknown) => void),
        };
      const close = vi.fn().mockResolvedValue(undefined);
      if (variant === "closed") {
        close.mockRejectedValue(Error("closed"));
        source.disconnect.mockImplementation(() => {
          throw Error("closed");
        });
      }
      vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
      vi.stubGlobal(
        "AudioContext",
        class {
          sampleRate = variant === "rate" ? 48000 : 16000;
          state = variant === "suspended" ? "suspended" : "running";
          resume = vi.fn().mockResolvedValue(undefined);
          close = close;
          createMediaStreamSource = () => source;
          createScriptProcessor = () => processor;
          createGain = () => mute;
        },
      );
      const feed = (samples: Float32Array) =>
        processor.onaudioprocess!({
          inputBuffer: {
            getChannelData: (channel: number) => {
              expect(channel).toBe(0);
              return samples;
            },
          },
        });
      let capture: WavCapture;
      for (const [action] of steps) {
        switch (action) {
          case "preflight":
            if (variant === "abort") controller.abort();
            if (variant === "missing") vi.stubGlobal("navigator", {});
            await expect(
              startWavCapture(
                variant === "signal"
                  ? (null as unknown as AbortSignal)
                  : controller.signal,
              ),
            ).rejects.toThrow(
              variant === "signal"
                ? "AbortSignal"
                : variant === "missing"
                  ? "unavailable"
                  : "cancelled",
            );
            expect(getUserMedia).not.toHaveBeenCalled();
            break;
          case "refuse":
            if (variant === "denied")
              getUserMedia.mockRejectedValueOnce(Error("denied"));
            await expect(startWavCapture(controller.signal)).rejects.toThrow(
              variant === "denied"
                ? "denied"
                : variant === "rate"
                  ? "16 kHz"
                  : "Microphone unavailable",
            );
            expect(close).toHaveBeenCalledOnce();
            expect(track.stop).toHaveBeenCalledTimes(
              ["tracks", "suspended"].includes(variant) ? 1 : 0,
            );
            break;
          case "latePermission": {
            getUserMedia.mockReturnValueOnce(permission.promise);
            const p = startWavCapture(controller.signal);
            controller.abort();
            await expect(p).rejects.toMatchObject({ name: "AbortError" });
            permission.resolve(stream);
            await permission.promise;
            expect(track.stop).toHaveBeenCalledOnce();
            expect(close).toHaveBeenCalledOnce();
            break;
          }
          case "start":
            capture = await startWavCapture(controller.signal);
            expect(getUserMedia).toHaveBeenCalledWith({
              audio: { channelCount: 1, sampleRate: 16000 },
              video: false,
            });
            expect(mute.gain.value).toBe(0);
            expect(source.connect).toHaveBeenCalledWith(processor);
            break;
          case "feed":
            feed(Float32Array.of(-2, 0, 0.5, 2));
            expect(track.stop).not.toHaveBeenCalled();
            break;
          case "stop":
          case "timeout": {
            if (action === "timeout") vi.advanceTimersByTime(60000);
            else capture!.stop();
            const blob = await capture!.result;
            capture!.stop();
            expect(blob.type).toBe("audio/wav");
            expect(blob.size).toBe(52);
            const view = new DataView(await blob.arrayBuffer());
            expect(view.getUint32(0)).toBe(0x52494646);
            expect(view.getUint16(22, true)).toBe(1);
            expect(view.getUint32(24, true)).toBe(16000);
            expect(view.getUint32(40, true)).toBe(8);
            expect([44, 46, 48, 50].map((i) => view.getInt16(i, true))).toEqual(
              [-32768, 0, 16384, 32767],
            );
            expect(track.stop).toHaveBeenCalledOnce();
            expect(close).toHaveBeenCalledOnce();
            expect(processor.onaudioprocess).toBeNull();
            break;
          }
          case "limit":
            // A full minute is valid. A longer recording must never be truncated.
            feed(new Float32Array(960000).fill(1));
            expect((await capture!.result).size).toBe(44 + 960000 * 2);
            expect(close).toHaveBeenCalledOnce();
            break;
          case "interrupt":
          case "endTrack":
          case "badSample":
          case "silence":
            if (action === "interrupt") controller.abort();
            else if (action === "endTrack")
              track.dispatchEvent(new Event("ended"));
            else if (action === "badSample") feed(Float32Array.of(NaN));
            else {
              if (variant === "zeros") feed(Float32Array.of(0, 0));
              capture!.stop();
            }
            await expect(capture!.result).rejects.toThrow(
              {
                interrupt: "cancelled",
                endTrack: "ended",
                badSample: "Invalid audio",
                silence: "silent",
              }[action],
            );
            expect(track.stop).toHaveBeenCalledOnce();
            expect(processor.disconnect).toHaveBeenCalledOnce();
            break;
          default:
            throw Error(action);
        }
      }
    });
}
