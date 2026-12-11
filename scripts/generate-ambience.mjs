/**
 * Generates small, seamless ambient loops for Microverse.
 *
 * These are original procedurally synthesised recordings (soft filtered noise,
 * slow amplitude movement and quiet tonal layers). No third-party recording is
 * used, so there is no attribution requirement. The output is mono 16-bit PCM
 * WAV at 22.05 kHz, which every supported Android decoder reads.
 *
 * Run: node scripts/generate-ambience.mjs
 */
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'assets', 'audio');
const RATE = 22050;
const SECONDS = 8;

function wavFromSamples(samples, rate = RATE) {
  const data = Buffer.alloc(samples.length * 2);
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    data.writeInt16LE(Math.round(value * 32767), index * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Small deterministic PRNG so generated assets are reproducible. */
function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

/** One-pole low-pass filter. */
function lowPass(cutoffHz) {
  const alpha = 1 - Math.exp((-2 * Math.PI * cutoffHz) / RATE);
  let value = 0;
  return (input) => {
    value += alpha * (input - value);
    return value;
  };
}

/** Loop length must contain whole cycles so the loop point does not click. */
function loopTone(frequency) {
  const rounded = Math.round(frequency * SECONDS) / SECONDS;
  return rounded;
}

function build({ seed, cutoff, windDepth, tones, level, movement }) {
  const random = rng(seed);
  const filter = lowPass(cutoff);
  const samples = new Float32Array(RATE * SECONDS);
  for (let index = 0; index < samples.length; index += 1) {
    const t = index / RATE;
    const noise = random() * 2 - 1;
    const wind =
      filter(noise) *
      (0.6 + windDepth * Math.sin((2 * Math.PI * movement * t) * 1 + Math.sin(t * 0.7)));
    let tonal = 0;
    for (const [frequency, amplitude] of tones) {
      const cycle = loopTone(frequency);
      tonal += Math.sin(2 * Math.PI * cycle * t) * amplitude;
    }
    const fade = Math.min(1, t / 0.6) * Math.min(1, (SECONDS - t) / 0.6);
    samples[index] = (wind * 0.85 + tonal) * level * fade;
  }
  return wavFromSamples(samples);
}

const BIOMES = {
  temperate_forest: {
    seed: 101,
    cutoff: 1400,
    windDepth: 0.55,
    movement: 0.09,
    level: 0.5,
    tones: [
      [196, 0.012],
      [293.7, 0.008],
    ],
  },
  desert: {
    seed: 202,
    cutoff: 900,
    windDepth: 0.8,
    movement: 0.13,
    level: 0.46,
    tones: [
      [146.8, 0.01],
      [220, 0.006],
    ],
  },
  wetland: {
    seed: 303,
    cutoff: 2100,
    windDepth: 0.4,
    movement: 0.07,
    level: 0.48,
    tones: [
      [174.6, 0.012],
      [261.6, 0.007],
      [392, 0.004],
    ],
  },
  tropical_island: {
    seed: 404,
    cutoff: 2600,
    windDepth: 0.5,
    movement: 0.11,
    level: 0.46,
    tones: [
      [220, 0.01],
      [329.6, 0.006],
    ],
  },
  frozen_tundra: {
    seed: 505,
    cutoff: 700,
    windDepth: 0.95,
    movement: 0.06,
    level: 0.44,
    tones: [
      [130.8, 0.012],
      [196, 0.006],
    ],
  },
};

mkdirSync(OUT, { recursive: true });

for (const [biome, options] of Object.entries(BIOMES)) {
  const buffer = build(options);
  writeFileSync(join(OUT, `ambience-${biome}.wav`), buffer);
  console.log(`ambience-${biome}.wav ${Math.round(buffer.length / 1024)} KB`);
}

// Rain: brighter, denser noise with a slow swell.
{
  const random = rng(606);
  const filter = lowPass(5200);
  const samples = new Float32Array(RATE * SECONDS);
  for (let index = 0; index < samples.length; index += 1) {
    const t = index / RATE;
    const swell = 0.75 + 0.25 * Math.sin(2 * Math.PI * 0.08 * t);
    const fade = Math.min(1, t / 0.5) * Math.min(1, (SECONDS - t) / 0.5);
    samples[index] = filter(random() * 2 - 1) * 0.55 * swell * fade;
  }
  const buffer = wavFromSamples(samples);
  writeFileSync(join(OUT, 'weather-rain.wav'), buffer);
  console.log(`weather-rain.wav ${Math.round(buffer.length / 1024)} KB`);
}

// Distant water lapping: low filtered noise with a very slow pulse.
{
  const random = rng(707);
  const filter = lowPass(420);
  const samples = new Float32Array(RATE * SECONDS);
  for (let index = 0; index < samples.length; index += 1) {
    const t = index / RATE;
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin(2 * Math.PI * 0.25 * t));
    const fade = Math.min(1, t / 0.5) * Math.min(1, (SECONDS - t) / 0.5);
    samples[index] = filter(random() * 2 - 1) * 0.7 * pulse * fade;
  }
  const buffer = wavFromSamples(samples);
  writeFileSync(join(OUT, 'ambience-water.wav'), buffer);
  console.log(`ambience-water.wav ${Math.round(buffer.length / 1024)} KB`);
}
