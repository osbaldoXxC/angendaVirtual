import { vi } from "vitest";
import { checkCalendar } from "../../../tests/fixtures/calendar-hooks";
import { useCivilCalendar } from "../src/useCivilCalendar";
import { useTimedCalendar } from "../src/useTimedCalendar";
import { getWithSession, postReadWithSession } from "../src/http";
vi.mock("../src/http", () => ({
  getWithSession: vi.fn(),
  postReadWithSession: vi.fn(),
}));
checkCalendar("civil", (read, deny, start, end) => {
  vi.mocked(getWithSession).mockImplementation(read);
  return () => useCivilCalendar(start, end, deny);
});
checkCalendar("timed", (read, deny, start, end) => {
  vi.mocked(postReadWithSession).mockImplementation(read);
  return () => useTimedCalendar(start, end, 0, deny);
});
