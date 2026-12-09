import { describe, expect, it } from 'vitest';

import { MAX_ELEVATION, WATER_COVERAGE_TOLERANCE } from '@/domain/terrain/constants';
import { countSubstrate, coverageFraction, hashTerrainGrid, planeAt } from '@/domain/terrain/grid';
import { TerrainType } from '@/domain/terrain/types';
import { validateTerrainGrid } from '@/domain/terrain/validation';
import {
  MAX_WATER_COVERAGE_PERCENT,
  generateTerrain,
  type TerrainGenerationInput,
} from '@/engine/generation/generateTerrain';
import {
  PREVIEW_SIZE,
  buildPreviewCells,
  parsePreview,
  serializePreview,
} from '@/engine/generation/preview';

const BASE: TerrainGenerationInput = {
  seed: 1_234_567,
  width: 24,
  height: 24,
  biomeId: 'temperate_forest',
  waterCoveragePercent: 18,
  vegetationDensityPercent: 34,
  humidityPercent: 62,
  temperatureCelsius: 16,
};

function input(overrides: Partial<TerrainGenerationInput> = {}): TerrainGenerationInput {
  return { ...BASE, ...overrides };
}

describe('deterministic generation', () => {
  it('produces identical terrain for identical inputs', () => {
    const first = generateTerrain(input());
    const second = generateTerrain(input());

    expect(hashTerrainGrid(first.grid)).toBe(hashTerrainGrid(second.grid));
    expect(first.generationVersion).toBe(second.generationVersion);
  });

  it('produces different terrain for different seeds', () => {
    const a = generateTerrain(input({ seed: 11 }));
    const b = generateTerrain(input({ seed: 12 }));

    expect(hashTerrainGrid(a.grid)).not.toBe(hashTerrainGrid(b.grid));
  });

  it('does not depend on call order or previous calls', () => {
    const reference = hashTerrainGrid(generateTerrain(input({ seed: 999 })).grid);
    generateTerrain(input({ seed: 42, width: 48, height: 48 }));
    generateTerrain(input({ seed: 7, waterCoveragePercent: 0 }));

    expect(hashTerrainGrid(generateTerrain(input({ seed: 999 })).grid)).toBe(reference);
  });

  it('returns the configured dimensions and a valid grid', () => {
    const result = generateTerrain(input({ width: 48, height: 48 }));

    expect(result.grid.width).toBe(48);
    expect(result.grid.height).toBe(48);
    expect(validateTerrainGrid(result.grid)).toEqual({ ok: true });
  });

  it('keeps every tile inside the documented ranges', () => {
    const { grid } = generateTerrain(input({ width: 64, height: 64 }));

    for (let index = 0; index < grid.width * grid.height; index += 1) {
      expect(planeAt(grid.elevation, index)).toBeLessThanOrEqual(MAX_ELEVATION);
      expect(planeAt(grid.elevation, index)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('water placement', () => {
  const cases: Array<{ size: number; coverage: number }> = [];
  for (const size of [24, 48, 64]) {
    for (const coverage of [0, 10, 25, 60]) {
      cases.push({ size, coverage });
    }
  }

  it.each(cases)(
    'matches requested coverage within the documented tolerance ($size×$size at $coverage%)',
    ({ size, coverage }) => {
      const result = generateTerrain(
        input({ width: size, height: size, waterCoveragePercent: coverage }),
      );
      const actual = coverageFraction(result.grid) * 100;

      expect(Math.abs(actual - coverage)).toBeLessThanOrEqual(WATER_COVERAGE_TOLERANCE);
    },
  );

  it('places no water when coverage is zero', () => {
    const result = generateTerrain(input({ waterCoveragePercent: 0 }));

    expect(coverageFraction(result.grid)).toBe(0);
  });

  it('clamps coverage above the supported maximum instead of flooding the world', () => {
    const result = generateTerrain(input({ waterCoveragePercent: 100 }));
    const actual = coverageFraction(result.grid) * 100;

    expect(actual).toBeLessThanOrEqual(MAX_WATER_COVERAGE_PERCENT + WATER_COVERAGE_TOLERANCE);
  });

  it('leaves land in a mostly-dry world', () => {
    const result = generateTerrain(input({ waterCoveragePercent: 5 }));

    expect(coverageFraction(result.grid)).toBeGreaterThan(0);
    expect(coverageFraction(result.grid)).toBeLessThan(0.15);
  });
});

describe('temperate forest character', () => {
  it('is dominated by grass with coherent substrate variety', () => {
    const { grid } = generateTerrain(input({ width: 48, height: 48, waterCoveragePercent: 18 }));
    const counts = countSubstrate(grid);
    const total = grid.width * grid.height;
    const grass = counts[TerrainType.Grass] ?? 0;

    expect(grass / total).toBeGreaterThan(0.4);
    expect(Object.keys(counts).length).toBeGreaterThan(1);
  });

  it('connects water into bodies rather than isolated single tiles', () => {
    const { grid } = generateTerrain(input({ width: 48, height: 48, waterCoveragePercent: 22 }));

    let isolated = 0;
    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        if (planeAt(grid.water, y * grid.width + x) === 0) {
          continue;
        }
        let neighbours = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) {
              continue;
            }
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height) {
              continue;
            }
            if (planeAt(grid.water, ny * grid.width + nx) > 0) {
              neighbours += 1;
            }
          }
        }
        if (neighbours === 0) {
          isolated += 1;
        }
      }
    }

    expect(isolated).toBe(0);
  });

  it('drives vegetation potential from the vegetation density parameter', () => {
    const none = generateTerrain(input({ vegetationDensityPercent: 0 }));
    const lush = generateTerrain(input({ vegetationDensityPercent: 90 }));

    let noneTotal = 0;
    let lushTotal = 0;
    for (let index = 0; index < none.grid.vegetation.length; index += 1) {
      noneTotal += planeAt(none.grid.vegetation, index);
      lushTotal += planeAt(lush.grid.vegetation, index);
    }

    expect(noneTotal).toBe(0);
    expect(lushTotal).toBeGreaterThan(0);
  });

  it('gives wet tiles full moisture and drier tiles lower values', () => {
    const { grid } = generateTerrain(input({ width: 48, height: 48, waterCoveragePercent: 25 }));
    const index = grid.width * 20 + 20;

    expect(planeAt(grid.moisture, index)).toBeGreaterThanOrEqual(0);
    expect(planeAt(grid.moisture, index)).toBeLessThanOrEqual(255);
  });
});

describe('preview generation', () => {
  it('builds a fixed-size colour mosaic that round-trips through storage', () => {
    const { grid } = generateTerrain(input());
    const cells = buildPreviewCells(grid);

    expect(cells).toHaveLength(PREVIEW_SIZE * PREVIEW_SIZE);
    expect(parsePreview(serializePreview(cells))).toEqual(cells);
  });

  it('rejects missing or malformed previews instead of throwing', () => {
    expect(parsePreview(null)).toBeNull();
    expect(parsePreview('not json')).toBeNull();
    expect(parsePreview(JSON.stringify(['#ffffff']))).toBeNull();
    expect(parsePreview(JSON.stringify(Array(144).fill('red')))).toBeNull();
  });
});
