import { test, expect, vi, afterEach } from "vitest";
import {
  createLocalVoiceFeedback,
  selectLocalSpeech,
} from "../src/localVoiceFeedback";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/speech.json";
afterEach(() => vi.unstubAllGlobals());
class Utterance {
  text: string;
  lang = "";
  rate = 0;
  onstart?: () => void;
  onend?: () => void;
  onpause?: () => void;
  onresume?: () => void;
  onerror?: () => void;
  constructor(text: string) {
    this.text = text;
  }
}
for (const [scenario, steps] of Object.entries(traces)) {
  const variants: Record<string, string[]> = {
    Silent: ["inherited", "hidden", "denied", "text", "unset", "off", "empty"],
    Ignored: ["low", "high", "nan", "step", "pending", "speaking", "paused"],
    Missing: ["engine", "voices"],
    Failed: ["before", "after", "voices"],
    Finished: ["events", "buttons", "fallback"],
    Stopped: ["normal", "paused", "failure"],
  };
  for (const variant of variants[scenario] ?? ["normal"])
    test(scenario + " " + variant, () => {
      const remote = { lang: "es-MX", localService: false },
        local = { lang: "es-ES", localService: true },
        mx = { lang: "es-MX", localService: true };
      const synth = {
        getVoices: vi.fn(() => [remote, local, mx]),
        speak: vi.fn<(u: Utterance) => void>(),
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        paused: false,
        pending: false,
        speaking: false,
      };
      vi.stubGlobal("window", {
        speechSynthesis: synth,
        SpeechSynthesisUtterance: Utterance,
      });
      const state = vi.fn();
      const player = createLocalVoiceFeedback(state);
      const fail = () => {
        throw Error("unavailable");
      };
      let u: Utterance;
      for (const [action] of steps) {
        switch (action) {
          case "filter":
          case "withhold": {
            const preferences = {
              notices: variant !== "off",
              name: variant !== "empty",
              case: false,
              address: false,
              time: variant !== "empty",
              reason: false,
            };
            const context = {
              source:
                variant === "text" ? ("text" as const) : ("voice" as const),
              visible: variant !== "hidden",
              authorizationVerified: variant !== "denied",
              preferences:
                variant === "unset"
                  ? undefined
                  : variant === "inherited"
                    ? Object.create(preferences)
                    : preferences,
            };
            expect(
              selectLocalSpeech(
                [
                  { field: "name", text: " Sample " },
                  { field: "address", text: "private" },
                  { field: "other", text: "hidden" },
                  { field: "time", text: " 10 " },
                  { field: "time", text: " " },
                ],
                context,
              ),
            ).toBe(action === "filter" ? "Sample 10" : null);
            break;
          }
          case "reject":
            Object.assign(synth, {
              pending: variant === "pending",
              speaking: variant === "speaking",
              paused: variant === "paused",
            });
            player.play(
              "review",
              { low: 0.25, high: 2.25, nan: NaN, step: 0.9 }[variant] ?? 1,
            );
            expect(state).not.toHaveBeenCalled();
            expect(synth.speak).not.toHaveBeenCalled();
            break;
          case "disabled":
            if (variant === "engine") vi.stubGlobal("window", {});
            else
              synth.getVoices.mockReturnValue([
                remote,
                { lang: "en", localService: true },
              ]);
            player.play("review", 1);
            expect(state).toHaveBeenLastCalledWith("unavailable");
            expect(synth.speak).not.toHaveBeenCalled();
            break;
          case "failSubmit":
            if (variant === "voices") synth.getVoices.mockImplementation(fail);
            else
              synth.speak.mockImplementation((v) => {
                if (variant === "after") v.onstart!();
                fail();
              });
            player.play("review", 1);
            expect(state).toHaveBeenLastCalledWith("unavailable");
            expect(synth.cancel).toHaveBeenCalledTimes(
              variant === "after" ? 1 : 0,
            );
            break;
          case "revoke":
            state.mockImplementationOnce(() => player.stop());
            player.play("review", 1);
            expect(state).toHaveBeenLastCalledWith("idle");
            expect(synth.speak).not.toHaveBeenCalled();
            break;
          case "play":
            if (variant === "fallback")
              synth.getVoices.mockReturnValue([remote, local]);
            player.play("review", 1.25);
            u = synth.speak.mock.calls[0][0];
            expect(u).toMatchObject({
              text: "Revisa la transcripción antes de continuar.",
              rate: 1.25,
              voice: variant === "fallback" ? local : mx,
            });
            player.pause();
            expect(synth.pause).not.toHaveBeenCalled();
            break;
          case "start":
            u!.onstart!();
            player.play("answer", 1);
            expect(synth.speak).toHaveBeenCalledOnce();
            expect(state).toHaveBeenLastCalledWith("playing");
            break;
          case "pause":
            if (variant === "events") u!.onpause!();
            else player.pause();
            expect(state).toHaveBeenLastCalledWith("paused");
            break;
          case "resume":
            if (variant === "events") u!.onresume!();
            else player.resume();
            expect(state).toHaveBeenLastCalledWith("playing");
            break;
          case "end":
            u!.onend!();
            expect(state).toHaveBeenLastCalledWith("idle");
            expect(u!.onstart).toBeNull();
            break;
          case "error":
            u!.onerror!();
            expect(state).toHaveBeenLastCalledWith("unavailable");
            expect(u!.onend).toBeNull();
            break;
          case "stop":
            if (variant === "failure") synth.cancel.mockImplementation(fail);
            synth.paused = variant === "paused";
            player.stop();
            expect(synth.cancel).toHaveBeenCalledOnce();
            expect(synth.resume).toHaveBeenCalledTimes(
              variant === "paused" ? 1 : 0,
            );
            expect(state).toHaveBeenLastCalledWith(
              variant === "failure" ? "unavailable" : "idle",
            );
            break;
          case "pauseFail":
          case "resumeFail":
            if (action === "pauseFail") {
              synth.pause.mockImplementation(fail);
              player.pause();
            } else {
              synth.resume.mockImplementation(fail);
              player.resume();
            }
            expect(synth.cancel).toHaveBeenCalledOnce();
            expect(state).toHaveBeenLastCalledWith("unavailable");
            break;
          case "busy":
            synth.pending = true;
            player.stop();
            expect(synth.cancel).not.toHaveBeenCalled();
            expect(state).toHaveBeenLastCalledWith("unavailable");
            break;
          default:
            throw Error(action);
        }
      }
    });
}
