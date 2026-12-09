import { monthGrid } from './month-grid.mjs';

// Civil calendar state only. The caller supplies the date in the user's
// effective timezone; this model never reads the device clock or appointments.
export function createMonthNavigation({ year, month, day }) {
  let currentYear = year;
  let currentMonth = month;
  let selectedDay = day;

  function validateSelection(grid, value) {
    if (!Number.isInteger(value) || !grid.some((week) => week.includes(value))) {
      throw new RangeError('Expected a valid day in the displayed month');
    }
  }

  let grid = monthGrid(currentYear, currentMonth);
  validateSelection(grid, selectedDay);

  function snapshot() {
    return {
      year: currentYear,
      month: currentMonth,
      selectedDay,
      weeks: grid.map((week) => [...week]),
      canGoPrevious: currentYear !== 1 || currentMonth !== 1,
      canGoNext: currentYear !== 9999 || currentMonth !== 12,
    };
  }

  function move(delta) {
    const absoluteMonth = (currentYear - 1) * 12 + currentMonth - 1 + delta;
    if (absoluteMonth < 0 || absoluteMonth >= 9999 * 12) return false;
    const nextYear = Math.floor(absoluteMonth / 12) + 1;
    const nextMonth = absoluteMonth % 12 + 1;
    const nextGrid = monthGrid(nextYear, nextMonth);
    // Moving between months selects the first day, avoiding an invalid date.
    currentYear = nextYear;
    currentMonth = nextMonth;
    selectedDay = 1;
    grid = nextGrid;
    return true;
  }

  return Object.freeze({
    snapshot,
    previous: () => move(-1),
    next: () => move(1),
    select(dayOfMonth) {
      validateSelection(grid, dayOfMonth);
      selectedDay = dayOfMonth;
      return snapshot();
    },
  });
}
