export type AgendaAmbience = "dawn" | "morning" | "afternoon" | "night";

/** Use the device's local clock, independently of the date being viewed. */
export function agendaAmbience(now: Date): AgendaAmbience {
  const hour = now.getHours();
  if (hour < 6) return "dawn";
  if (hour < 12) return "morning";
  if (hour < 19) return "afternoon";
  return "night";
}
