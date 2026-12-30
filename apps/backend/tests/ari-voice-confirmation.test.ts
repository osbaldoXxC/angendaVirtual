import { describe, expect, it } from "vitest";
import { isAriVoiceConfirmation } from "../src/ari-voice-confirmation.js";

describe("Ari's deterministic spoken confirmation", () => {
  it.each(["confirmo", "CONFIRMO CITA.", " confirmo   la cita "])(
    "accepts the exact standalone command %j",
    (phrase) => expect(isAriVoiceConfirmation(phrase)).toBe(true),
  );

  it.each([
    "",
    "No confirmo cita",
    "¿Confirmo cita?",
    "Dijo que confirmo cita",
    "Si confirmo cita, ¿a quién se avisa?",
    "No, todavía no confirmo",
    "Confirmo cita si no llueve",
    "Confirmo cita, pero a las once de la mañana",
    "Confirmo, pero mejor a las once de la mañana",
    "«confirmo cita»",
    "confirmó",
    "Sí",
    "Continuar",
    "confirmo... ",
  ])("rejects %j when used as a command", (phrase) =>
    expect(isAriVoiceConfirmation(phrase)).toBe(false),
  );
});
