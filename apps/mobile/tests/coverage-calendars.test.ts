import { vi } from "vitest";
import { checkCalendar } from "../../../tests/fixtures/calendar-hooks";
import { useCivilCalendar } from "../src/useCivilCalendar";
import { useTimedCalendar } from "../src/useTimedCalendar";
// Keep the hooks and renderer on one React instance.
vi.mock(
  "react",
  async () => (await import("../../../tests/fixtures/calendar-hooks")).react,
);
checkCalendar("civil", (read, deny, start, end) => {
  const session = { read } as NonNullable<
    Parameters<typeof useCivilCalendar>[2]
  >;
  return () => useCivilCalendar(start, end, session, true, deny);
});
checkCalendar("timed", (read, deny, start, end) => {
  const session = { read } as Parameters<typeof useTimedCalendar>[2];
  return () => useTimedCalendar(start, end, session, 0, deny);
});
