// Civil dates only: no timezone conversion or appointment data is involved.
export function monthGrid(year, month) {
  if (!Number.isInteger(year) || year < 1 || year > 9999 ||
      !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError('Expected a year from 1 to 9999 and a month from 1 to 12');
  }

  const first = new Date(0);
  first.setUTCFullYear(year, month - 1, 1);
  const leading = (first.getUTCDay() + 6) % 7;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  const cells = Array(leading).fill(null);
  for (let day = 1; day <= days; day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
