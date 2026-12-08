// Offsets are Unicode code points with an exclusive end, not UTF-16 indices.
// This only checks an exact span; it does not validate entity types or intent.
export function matchesExactSpan(text, start, end, value) {
  if (
    typeof text !== 'string' ||
    typeof value !== 'string' ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start
  ) {
    return false;
  }
  const points = Array.from(text);
  if (end > points.length) return false;
  return points.slice(start, end).join('') === value;
}
