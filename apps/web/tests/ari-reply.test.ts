import {
  confirmationText,
  createLocalVoiceFeedback,
  notices,
} from "../src/localVoiceFeedback";
import { expect, test, vi } from "vitest";
import { callReply, publicReply } from "../src/ari-reply";
test("T03 and T17 use only public conversational questions", () => {
  expect(callReply("Hola", ["¿Qué deseas hacer con tu agenda?"], true)).toBe(
    "¡Hola! ¿Qué deseas hacer con tu agenda?",
  );
  expect(
    callReply("agenda", ["¿A qué hora comienza?", "¿Cuál es el motivo?"], true),
  ).toBe("¿A qué hora comienza?\n¿Cuál es el motivo?");
  expect(
    publicReply("Revisa cada propuesta por separado antes de confirmar."),
  ).toBe(true);
  expect(
    publicReply(
      "Actualicé el borrador. Revisa la fecha y la hora antes de confirmar.",
    ),
  ).toBe(true);
  for (const value of [
    "clarification_required",
    "CREATE_EVENT",
    '{"event":1}',
    "¿A las 9 de la mañana?",
    "¿Dónde será la cita?\nPaciente Ejemplo",
    "Se necesita una aclaración.",
  ]) {
    expect(publicReply(value)).toBe(false);
    expect(callReply("hola", [value], true)).not.toContain(value);
  }
});

test("T03/T12: privacy checks precede local playback and stale callbacks cannot stop a replacement", () => {
  const privacy = {
    microphone: true,
    notices: true,
    time: false,
    rate: 1,
    name: false,
    case: false,
    address: false,
    reason: false,
  } as const;
  const enabled = { ...privacy, time: true };
  const hidden = { ...enabled, notices: false };
  const date = "2028-02-01T15:20:00Z";
  expect(confirmationText(date, "UTC", privacy)).toBe(notices.confirmVisit);
  expect(confirmationText(date, "UTC", hidden)).toBe(notices.confirmVisit);
  expect(confirmationText(date, "bad-zone", enabled)).toBe(
    notices.confirmVisit,
  );
  const spoken = vi.fn(),
    cancel = vi.fn(),
    changed = vi.fn();
  const player = createLocalVoiceFeedback(changed);
  vi.stubGlobal("window", {
    SpeechSynthesisUtterance: class {
      constructor(readonly text: string) {}
    },
    speechSynthesis: {
      getVoices: () => [{ lang: "es-MX", localService: true }],
      speak: spoken,
      cancel,
    },
  });
  try {
    vi.stubGlobal("document", { visibilityState: "hidden" });
    player.respond("¿En qué lugar?", enabled);
    player.confirmTime(date, "UTC", enabled);
    vi.stubGlobal("document", { visibilityState: "visible" });
    player.respond("¿En qué lugar?", hidden);
    player.confirmTime(date, "UTC", hidden);
    player.respond("CREATE_EVENT", enabled);
    expect(spoken).not.toHaveBeenCalled();
    player.confirmTime(date, "UTC", enabled);
    const prior = spoken.mock.calls[0][0];
    expect(prior.text).toBe(confirmationText(date, "UTC", enabled));
    const late = prior.onend;
    player.respond("¿En qué lugar?", enabled);
    expect(cancel).toHaveBeenCalledOnce();
    late();
    expect(changed).toHaveBeenLastCalledWith("playing");
    expect(spoken.mock.calls[1][0].text).toBe("¿En qué lugar?");
    player.stop();
  } finally {
    vi.unstubAllGlobals();
  }
});
