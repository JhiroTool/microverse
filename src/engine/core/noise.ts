import { hash32 } from './rng';

/**
 * Seeded value noise.
 *
 * Chosen over gradient/simplex noise deliberately: it is a handful of integer
 * hashes and one smoothstep per sample, which keeps generation of a 64 × 64
 * world in the low milliseconds on a phone, and its blocky-under-controls
 * character suits a miniature diorama.
 */

function latticeValue(ix: number, iy: number, seed: number): number {
  return hash32(seed, ix, iy) / 4_294_967_296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Value noise in [0, 1) at continuous coordinates. */
export function valueNoise2D(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smoothstep(x - x0);
  const ty = smoothstep(y - y0);

  const v00 = latticeValue(x0, y0, seed);
  const v10 = latticeValue(x0 + 1, y0, seed);
  const v01 = latticeValue(x0, y0 + 1, seed);
  const v11 = latticeValue(x0 + 1, y0 + 1, seed);

  return lerp(lerp(v00, v10, tx), lerp(v01, v11, tx), ty);
}

/**
 * Fractal Brownian motion: octaves of value noise at doubling frequency with
 * halving amplitude, normalized back into [0, 1).
 */
export function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let amplitude = 1;
  let frequency = 1;
  let total = 0;
  let normalization = 0;

  for (let octave = 0; octave < octaves; octave += 1) {
    total += valueNoise2D(x * frequency, y * frequency, (seed + octave * 0x9e37) >>> 0) * amplitude;
    normalization += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }

  return normalization === 0 ? 0 : total / normalization;
}
