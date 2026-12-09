/**
 * Identifier generation for local records.
 *
 * These identifiers are not secrets and never leave the device; they only need
 * to be practically unique per install. A timestamp prefix keeps them sortable
 * when read by a human, and the random suffix avoids collisions between worlds
 * created in the same millisecond.
 */
export function createLocalId(): string {
  const time = Date.now().toString(36);
  let suffix = '';
  for (let index = 0; index < 10; index += 1) {
    suffix += Math.floor(Math.random() * 36).toString(36);
  }
  return `${time}-${suffix}`;
}

/**
 * Random world seed. This is generation input, not simulation state, so a
 * platform random source is appropriate here.
 */
export const MAX_SEED = 4_294_967_295;

export function createRandomSeed(): number {
  const value = Math.floor(Math.random() * (MAX_SEED + 1));
  return value > MAX_SEED ? MAX_SEED : value;
}
