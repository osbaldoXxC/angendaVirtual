// A missing preference starts at 1×. Invalid stored or supplied values are rejected.
export function ttsSpeed(value = 1) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.5 || value > 2 || !Number.isInteger(value * 4)) {
    throw new RangeError('Unsupported TTS speed');
  }
  return value;
}
