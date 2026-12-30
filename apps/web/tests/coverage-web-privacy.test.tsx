import { test, vi, expect } from "vitest";
import { mount } from "./coverage-web-controls";
import { VoicePrivacyPanel } from "../src/VoicePrivacyPanel";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/privacy.json";
for (const [scenario, steps] of Object.entries(traces))
  test(scenario, async () => {
    const onChange = vi.fn(),
      control = vi.fn(),
      enabled = !["Enabled", "Allowed"].includes(scenario);
    const state =
      scenario === "Notice"
        ? "unavailable"
        : scenario === "Playing"
          ? "paused"
          : "playing";
    const ui = await mount(() =>
      VoicePrivacyPanel({
        locale: "en-US",
        state,
        busy: false,
        enabled,
        control,
        onChange,
      }),
    );
    for (const [action] of steps) {
      switch (action) {
        case "optIn":
          expect(ui.field("Speech rate").disabled).toBe(true);
          await ui.change("Play general", "");
          expect(ui.field("Speech rate").disabled).toBe(false);
          await ui.change("Speech rate", "1.5");
          await ui.change("Names", "");
          expect(onChange).not.toHaveBeenCalled();
          break;
        case "defaults":
        case "enable":
          await ui.press("Enable microphone for this session");
          expect(onChange).toHaveBeenCalledWith({
            microphone: true,
            notices: action === "enable",
            name: action === "enable",
            rate: action === "enable" ? 1.5 : 1,
            case: false,
            reason: false,
            address: false,
            time: false,
          });
          break;
        case "pause":
        case "resume":
        case "stop":
          await ui.press(
            action[0].toUpperCase() + action.slice(1) + " announcement",
          );
          expect(control).toHaveBeenCalledWith(action);
          break;
        case "disable":
          await ui.press("Disable voice and review privacy");
          expect(onChange).toHaveBeenCalledWith();
          break;
        case "unavailable":
          expect(ui.notice()[0]).toContain("Local speech is unavailable");
          expect(ui.button("Stop announcement")).toBeUndefined();
          break;
        default:
          throw Error(action);
      }
    }
  });
