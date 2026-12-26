const commands = new Set(["confirmo", "confirmo cita", "confirmo la cita"]);

/** Text alone grants no capability. Call only with a trusted final STT turn. */
export function isAriVoiceConfirmation(text: string): boolean {
  const phrase = text
    .trim()
    .toLocaleLowerCase("es-MX")
    .replace(/[ \t]+/g, " ")
    .replace(/\.$/, "")
    .trimEnd();
  return commands.has(phrase);
}
