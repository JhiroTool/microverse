import { describe, expect, it } from 'vitest';

import { MAX_ELEVATION, WATER_TOOL_LEVEL } from '@/domain/terrain/constants';
import {
  createTerrainGrid,
  elevationAt,
  indexOf,
  planeAt,
  substrateAt,
  waterAt,
} from '@/domain/terrain/grid';
import { TerrainType } from '@/domain/terrain/types';
import type { EnvironmentContext } from '@/engine/terrain/environment';
import {
  applyBrush,
  applyToolToTile,
  brushOffsets,
  isEditingTool,
} from '@/engine/terrain/commands';

const CONTEXT: EnvironmentContext = { humidityPercent: 62, vegetationDensityPercent: 34 };

function flatGrid(size = 12) {
  const grid = createTerrainGrid(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      grid.elevation[indexOf(grid, x, y)] = 2;
      grid.substrate[indexOf(grid, x, y)] = TerrainType.Grass;
      grid.moisture[indexOf(grid, x, y)] = 120;
    }
  }
  return grid;
}

describe('terrain commands', () => {
  it('paints substrate on dry land', () => {
    const grid = flatGrid();

    expect(applyToolToTile(grid, 'soil', 3, 4, CONTEXT)).toBe(true);
    expect(substrateAt(grid, 3, 4)).toBe(TerrainType.Soil);
  });

  it('does not paint substrate underneath water', () => {
    const grid = flatGrid();
    grid.water[indexOf(grid, 5, 5)] = 200;

    expect(applyToolToTile(grid, 'sand', 5, 5, CONTEXT)).toBe(false);
    expect(substrateAt(grid, 5, 5)).toBe(TerrainType.Grass);
  });

  it('rejects out-of-bounds coordinates', () => {
    const grid = flatGrid();

    expect(applyToolToTile(grid, 'rock', -1, 0, CONTEXT)).toBe(false);
    expect(applyToolToTile(grid, 'rock', grid.width, 0, CONTEXT)).toBe(false);
    expect(applyBrush(grid, 'rock', -4, -4, 'medium', CONTEXT).changed).toBe(0);
  });

  it('adds and removes water while preserving the substrate', () => {
    const grid = flatGrid();
    grid.substrate[indexOf(grid, 6, 6)] = TerrainType.Sand;

    expect(applyToolToTile(grid, 'water', 6, 6, CONTEXT)).toBe(true);
    expect(waterAt(grid, 6, 6)).toBe(WATER_TOOL_LEVEL);
    expect(substrateAt(grid, 6, 6)).toBe(TerrainType.Sand);

    expect(applyToolToTile(grid, 'removeWater', 6, 6, CONTEXT)).toBe(true);
    expect(waterAt(grid, 6, 6)).toBe(0);
    expect(substrateAt(grid, 6, 6)).toBe(TerrainType.Sand);
  });

  it('raises moisture on tiles next to new water', () => {
    const grid = flatGrid();
    const before = planeAt(grid.moisture, indexOf(grid, 6, 7));

    applyToolToTile(grid, 'water', 6, 6, CONTEXT);
    const after = planeAt(grid.moisture, indexOf(grid, 6, 7));

    expect(after).toBeGreaterThan(before);
  });

  it('clamps elevation at both limits', () => {
    const grid = flatGrid();
    grid.elevation[indexOf(grid, 2, 2)] = MAX_ELEVATION;
    grid.elevation[indexOf(grid, 4, 4)] = 0;

    expect(applyToolToTile(grid, 'raise', 2, 2, CONTEXT)).toBe(false);
    expect(elevationAt(grid, 2, 2)).toBe(MAX_ELEVATION);

    expect(applyToolToTile(grid, 'lower', 4, 4, CONTEXT)).toBe(false);
    expect(elevationAt(grid, 4, 4)).toBe(0);

    expect(applyToolToTile(grid, 'raise', 4, 4, CONTEXT)).toBe(true);
    expect(elevationAt(grid, 4, 4)).toBe(1);
  });

  it('clips brush strokes to world boundaries', () => {
    const grid = flatGrid(12);
    const result = applyBrush(grid, 'soil', 0, 0, 'medium', CONTEXT);

    expect(result.changed).toBeGreaterThan(0);
    expect(result.minX).toBeGreaterThanOrEqual(0);
    expect(result.minY).toBeGreaterThanOrEqual(0);
    expect(result.maxX).toBeLessThan(grid.width);
    expect(result.maxY).toBeLessThan(grid.height);

    for (const [dx, dy] of brushOffsets('medium')) {
      const x = 0 + dx;
      const y = 0 + dy;
      if (x < 0 || y < 0) {
        continue;
      }
      expect(substrateAt(grid, x, y)).toBe(TerrainType.Soil);
    }
  });

  it('never edits with the navigation tool', () => {
    const grid = flatGrid();
    const before = substrateAt(grid, 3, 3);

    expect(isEditingTool('navigate')).toBe(false);
    expect(applyBrush(grid, 'navigate', 3, 3, 'medium', CONTEXT).changed).toBe(0);
    expect(substrateAt(grid, 3, 3)).toBe(before);
  });

  it('reports one bounding box for a whole brush stroke', () => {
    const grid = flatGrid();
    const result = applyBrush(grid, 'rock', 6, 6, 'small', CONTEXT);

    expect(result.minX).toBe(5);
    expect(result.minY).toBe(5);
    expect(result.maxX).toBe(7);
    expect(result.maxY).toBe(7);
  });
});
