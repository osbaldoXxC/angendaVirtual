import React from "react";
import { afterEach, test, vi, expect } from "vitest";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/entry.json";
const { createRoot, render, make, app } = vi.hoisted(() => ({
  createRoot: vi.fn(),
  render: vi.fn(),
  make: vi.fn(),
  app: vi.fn(),
}));
vi.mock("react-dom/client", () => ({ createRoot }));
vi.mock("../src/NluConversation", () => ({ createHttpNluTransport: make }));
vi.mock("../src/AgendaApp", () => ({ AgendaApp: app }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  vi.resetModules();
});
for (const [scenario, steps] of Object.entries(traces))
  test(scenario, async () => {
    for (const [action] of steps) {
      const root = action === "missing" ? null : { id: "root" },
        getElementById = vi.fn(() => root);
      vi.stubGlobal("React", React);
      vi.stubGlobal("document", { getElementById });
      const enabled = action === "mountText";
      vi.stubEnv("VITE_AGENDA_NLU_TEXT", enabled ? "1" : "0");
      createRoot.mockReturnValue({ render });
      const client = vi.fn();
      make.mockReturnValue(client);
      if (action === "missing") {
        await expect(import("../src/main")).rejects.toThrow(
          "Application root is unavailable",
        );
        expect(createRoot).not.toHaveBeenCalled();
        expect(make).not.toHaveBeenCalled();
      } else {
        const { sessionChecked } = await import("../src/main");
        expect(createRoot).toHaveBeenCalledWith(root);
        expect(make).toHaveBeenCalledTimes(enabled ? 1 : 0);
        expect(render).toHaveBeenCalledWith(
          expect.objectContaining({
            type: app,
            props: {
              nluTransport: enabled ? client : undefined,
              onSessionChecked: expect.any(Function),
            },
          }),
        );
        const settled = vi.fn();
        void sessionChecked.then(settled);
        await Promise.resolve();
        expect(settled).not.toHaveBeenCalled();
        render.mock.calls[0][0].props.onSessionChecked();
        await sessionChecked;
        expect(settled).toHaveBeenCalledOnce();
      }
      expect(getElementById).toHaveBeenCalledWith("root");
    }
  });
