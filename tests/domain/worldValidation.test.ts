import { describe, expect, it } from 'vitest';

import type { WorldConfig } from '@/domain/world/types';
import {
  parseSeed,
  sanitizeWorldName,
  validateBiome,
  validateWorldConfig,
  validateWorldName,
  worldNameLength,
} from '@/domain/world/validation';

const validConfig: WorldConfig = {
  name: 'Quiet Grove',
  biomeId: 'temperate_forest',
  seed: 123_456,
  width: 48,
  height: 48,
  initialTemperature: 16,
  initialHumidity: 62,
  initialWaterCoverage: 18,
  initialVegetationDensity: 34,
  initialBiodiversity: 'none',
};

describe('sanitizeWorldName', () => {
  it('collapses whitespace and trims', () => {
    expect(sanitizeWorldName('  Quiet   Grove  ')).toBe('Quiet Grove');
  });

  it('removes control characters and bidi overrides', () => {
    expect(sanitizeWorldName('Pond\u0000\u202EGrove')).toBe('PondGrove');
  });
});

describe('validateWorldName', () => {
  it('rejects an empty name', () => {
    const result = validateWorldName('   ');
    expect(result.ok).toBe(false);
  });

  it('rejects a name beyond the limit', () => {
    const result = validateWorldName('a'.repeat(41));
    expect(result.ok).toBe(false);
  });

  it('accepts a name at the limit and counts code points', () => {
    const result = validateWorldName('ß'.repeat(40));
    expect(result.ok).toBe(true);
    expect(worldNameLength('ß'.repeat(40))).toBe(40);
  });
});

describe('parseSeed', () => {
  it('accepts the supported bounds', () => {
    expect(parseSeed('0')).toEqual({ ok: true, value: 0 });
    expect(parseSeed('4294967295')).toEqual({ ok: true, value: 4_294_967_295 });
  });

  it('rejects empty, negative, non-numeric and oversized seeds', () => {
    expect(parseSeed('').ok).toBe(false);
    expect(parseSeed('-1').ok).toBe(false);
    expect(parseSeed('12a').ok).toBe(false);
    expect(parseSeed('4294967296').ok).toBe(false);
  });
});

describe('validateBiome', () => {
  it('accepts all five operational biomes', () => {
    for (const biome of ['temperate_forest', 'desert', 'wetland', 'tropical_island', 'frozen_tundra']) {
      expect(validateBiome(biome).ok).toBe(true);
    }
  });

  it('rejects unknown biomes', () => {
    expect(validateBiome('lava_field').ok).toBe(false);
  });
});

describe('validateWorldConfig', () => {
  it('accepts a complete supported configuration', () => {
    const result = validateWorldConfig(validConfig);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe('Quiet Grove');
      expect(result.value.width).toBe(48);
    }
  });

  it('rejects dimensions outside the supported presets', () => {
    const result = validateWorldConfig({ ...validConfig, width: 30, height: 30 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.field === 'dimensions')).toBe(true);
    }
  });

  it('rejects environmental values outside their ranges', () => {
    const result = validateWorldConfig({ ...validConfig, initialHumidity: 140 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.field === 'initialHumidity')).toBe(true);
    }
  });

  it('rejects a non-integer seed', () => {
    const result = validateWorldConfig({ ...validConfig, seed: 12.5 });
    expect(result.ok).toBe(false);
  });

  it('rounds fractional slider values on the accepted result', () => {
    const result = validateWorldConfig({ ...validConfig, initialTemperature: 16.4 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.initialTemperature).toBe(16);
    }
  });
});
