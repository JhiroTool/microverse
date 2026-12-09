/**
 * Deterministic randomness.
 *
 * Seeds are unsigned 32-bit integers. Every random decision in terrain
 * generation derives from `hash32(seed, salt, index)` rather than from a
 * mutable global generator, so results never depend on call order, platform
 * timing, or device state.
 */

/** 32-bit avalanche mix of three integer inputs. */
export function hash32(a: number, b: number, c: number): number {
  let hash = (a ^ Math.imul(b | 0, 0x9e3779b1) ^ Math.imul(c | 0, 0x85ebca6b)) >>> 0;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d) >>> 0;
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b) >>> 0;
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/** Derives a stable sub-seed for a named generation channel. */
export function mixSeed(seed: number, salt: number): number {
  return hash32(seed >>> 0, salt, 0x5f356495);
}

export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) {
    return 0;
  }
  return Math.trunc(seed) >>> 0;
}

/** Uniform value in [0, 1) derived from coordinates. */
export function randomAt(seed: number, x: number, y: number): number {
  return hash32(seed, x, y) / 4_294_967_296;
}

/**
 * SplitMix32 stream. Used where a sequence is genuinely needed (ranking
 * tie-breaks); coordinate-based `randomAt` remains the default.
 */
export function createSeededRandom(seed: number): () => number {
  let state = normalizeSeed(seed);
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 16), 0x21f0aaad) >>> 0;
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97) >>> 0;
    return ((value ^ (value >>> 15)) >>> 0) / 4_294_967_296;
  };
}
