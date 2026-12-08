// Counts decoded sample frames, not encoded bytes or a declared duration.
// The decoder must supply its actual fixed sample rate and every decoded frame.
export function createDecodedDurationLimit(sampleRate) {
  if (!Number.isSafeInteger(sampleRate) || sampleRate <= 0) {
    throw new TypeError('Invalid sample rate');
  }
  const maxFrames = BigInt(sampleRate) * 60n;
  let frames = 0n;
  let rejected = false;

  return {
    addFrames(count) {
      if (rejected) return false;
      if (!Number.isSafeInteger(count) || count < 0) {
        rejected = true;
        return false;
      }
      frames += BigInt(count);
      if (frames > maxFrames) rejected = true;
      return !rejected;
    },
  };
}
