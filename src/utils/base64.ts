const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Int16Array(128).fill(-1);
for (let index = 0; index < ALPHABET.length; index += 1) {
  LOOKUP[ALPHABET.charCodeAt(index)] = index;
}

/** Dependency-free base64 for bounded binary world planes. */
function charAt(index: number): string {
  return ALPHABET.charAt(index & 63);
}

export function encodeBase64(bytes: Uint8Array): string {
  let output = '';
  let index = 0;
  while (index + 2 < bytes.length) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1] ?? 0;
    const third = bytes[index + 2] ?? 0;
    const value = (first << 16) | (second << 8) | third;
    output +=
      charAt(value >> 18) +
      charAt(value >> 12) +
      charAt(value >> 6) +
      charAt(value);
    index += 3;
  }
  const remaining = bytes.length - index;
  if (remaining === 1) {
    const value = (bytes[index] ?? 0) << 16;
    output += `${charAt(value >> 18)}${charAt(value >> 12)}==`;
  } else if (remaining === 2) {
    const value = ((bytes[index] ?? 0) << 16) | ((bytes[index + 1] ?? 0) << 8);
    output += `${charAt(value >> 18)}${charAt(value >> 12)}${charAt(value >> 6)}=`;
  }
  return output;
}

export function decodeBase64(text: string, expectedLength?: number): Uint8Array {
  if (typeof text !== 'string' || text.length % 4 !== 0) {
    throw new Error('Invalid base64 payload.');
  }
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const outputLength = (text.length / 4) * 3 - padding;
  if (expectedLength !== undefined && outputLength !== expectedLength) {
    throw new Error('Archive data does not match its declared dimensions.');
  }
  const output = new Uint8Array(outputLength);
  let offset = 0;
  for (let index = 0; index < text.length; index += 4) {
    const a = LOOKUP[text.charCodeAt(index)] ?? -1;
    const b = LOOKUP[text.charCodeAt(index + 1)] ?? -1;
    const c = LOOKUP[text.charCodeAt(index + 2)] ?? -1;
    const d = LOOKUP[text.charCodeAt(index + 3)] ?? -1;
    if (a < 0 || b < 0 || c < -1 || d < -1) {
      throw new Error('Invalid base64 payload.');
    }
    const value =
      (a << 18) |
      (b << 12) |
      ((c < 0 ? 0 : c) << 6) |
      (d < 0 ? 0 : d);
    if (offset < outputLength) {
      output[offset++] = (value >> 16) & 255;
    }
    if (offset < outputLength) {
      output[offset++] = (value >> 8) & 255;
    }
    if (offset < outputLength) {
      output[offset++] = value & 255;
    }
  }
  return output;
}
