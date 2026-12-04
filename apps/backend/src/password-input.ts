export const MIN_PASSWORD_CODE_POINTS = 12;
export const MAX_PASSWORD_CODE_POINTS = 1024;
const MAX_INPUT_CODE_UNITS = 4 * MAX_PASSWORD_CODE_POINTS;

/** Normalize and bound a submitted password without trimming or case folding. */
export function preparePasswordInput(input: unknown): Buffer {
  if (typeof input !== "string") {
    throw new TypeError("Password must be a well-formed Unicode string");
  }
  if (input.length > MAX_INPUT_CODE_UNITS) {
    throw new RangeError("Password input is too large to normalize safely");
  }
  if (!isWellFormedUnicode(input)) {
    throw new TypeError("Password must be a well-formed Unicode string");
  }

  const normalized = input.normalize("NFC");
  const codePoints = Array.from(normalized).length;
  if (
    codePoints < MIN_PASSWORD_CODE_POINTS ||
    codePoints > MAX_PASSWORD_CODE_POINTS
  ) {
    throw new RangeError("Password length is outside the allowed range");
  }

  return Buffer.from(normalized, "utf8");
}

function isWellFormedUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      return false;
    }
  }
  return true;
}
