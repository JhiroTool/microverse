/**
 * Deterministic biological random stream.
 *
 * Mulberry32, seeded from the world and persisted with the vegetation state so
 * reproduction and dispersal stay reproducible across saves and duplicates.
 * The environmental simulation keeps its own separate `rngState`.
 */

export interface RandomHolder {
  rngState: number;
}

export function nextRandom(holder: RandomHolder): number {
  let state = (holder.rngState + 0x6d2b79f5) >>> 0;
  holder.rngState = state;
  state = Math.imul(state ^ (state >>> 15), state | 1) >>> 0;
  state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
  return ((state ^ (state >>> 14)) >>> 0) / 4_294_967_296;
}

export function randomInt(holder: RandomHolder, maxExclusive: number): number {
  if (maxExclusive <= 0) {
    return 0;
  }
  return Math.min(maxExclusive - 1, Math.floor(nextRandom(holder) * maxExclusive));
}
