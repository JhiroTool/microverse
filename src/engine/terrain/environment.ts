import { MAX_ELEVATION, WATER_INFLUENCE_RADIUS } from '@/domain/terrain/constants';
import {
  elevationAt,
  indexOf,
  inBounds,
  planeAt,
  substrateAt,
  waterAt,
} from '@/domain/terrain/grid';
import { TerrainType, type TerrainGrid } from '@/domain/terrain/types';

/**
 * Static environmental initialization.
 *
 * These formulas run once at generation and again locally after a terrain edit.
 * They are *not* a simulation: nothing changes with time in Phase 02.
 */

const FERTILITY_BASE: Record<number, number> = {
  [TerrainType.Grass]: 0.72,
  [TerrainType.Soil]: 0.88,
  [TerrainType.Sand]: 0.24,
  [TerrainType.Rock]: 0.06,
  [TerrainType.Mud]: 0.62,
  [TerrainType.Snow]: 0.1,
  [TerrainType.Ice]: 0.05,
};

const VEGETATION_BASE: Record<number, number> = {
  [TerrainType.Grass]: 1,
  [TerrainType.Soil]: 0.92,
  [TerrainType.Sand]: 0.22,
  [TerrainType.Rock]: 0,
  [TerrainType.Mud]: 0.45,
  [TerrainType.Snow]: 0.08,
  [TerrainType.Ice]: 0,
};

export interface EnvironmentContext {
  /** World humidity, 0–100. */
  humidityPercent: number;
  /** World vegetation density parameter, 0–100. */
  vegetationDensityPercent: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function fertilityBase(substrate: number): number {
  return FERTILITY_BASE[substrate] ?? 0.2;
}

export function vegetationBase(substrate: number): number {
  return VEGETATION_BASE[substrate] ?? 0.2;
}

/** Chebyshev distance to the nearest wet tile, capped at the influence radius. */
export function waterDistance(grid: TerrainGrid, x: number, y: number): number {
  if (waterAt(grid, x, y) > 0) {
    return 0;
  }
  let best = WATER_INFLUENCE_RADIUS + 1;
  for (let dy = -WATER_INFLUENCE_RADIUS; dy <= WATER_INFLUENCE_RADIUS; dy += 1) {
    for (let dx = -WATER_INFLUENCE_RADIUS; dx <= WATER_INFLUENCE_RADIUS; dx += 1) {
      if (dx === 0 && dy === 0) {
        continue;
      }
      if (!inBounds(grid, x + dx, y + dy)) {
        continue;
      }
      if (waterAt(grid, x + dx, y + dy) > 0) {
        best = Math.min(best, Math.max(Math.abs(dx), Math.abs(dy)));
      }
    }
  }
  return best;
}

export function computeMoisture(
  grid: TerrainGrid,
  x: number,
  y: number,
  context: EnvironmentContext,
): number {
  const distance = waterDistance(grid, x, y);
  if (distance === 0) {
    return 255;
  }

  const humidity = clamp01(context.humidityPercent / 100);
  const elevation = elevationAt(grid, x, y) / MAX_ELEVATION;
  const base = 0.16 + humidity * 0.24 + (1 - elevation) * 0.2;
  const proximity = distance === 1 ? 0.62 : distance === 2 ? 0.42 : 0.18;

  return Math.round(clamp01(Math.max(base, proximity)) * 255);
}

export function computeFertility(grid: TerrainGrid, x: number, y: number): number {
  const substrate = substrateAt(grid, x, y);
  const moisture = planeAt(grid.moisture, indexOf(grid, x, y)) / 255;
  const value = fertilityBase(substrate) * (0.45 + 0.55 * moisture);
  return Math.round(clamp01(value) * 255);
}

export function computeVegetationPotential(
  grid: TerrainGrid,
  x: number,
  y: number,
  context: EnvironmentContext,
): number {
  const substrate = substrateAt(grid, x, y);
  if (waterAt(grid, x, y) > 0) {
    return 0;
  }
  const moisture = planeAt(grid.moisture, indexOf(grid, x, y)) / 255;
  const fertility = planeAt(grid.fertility, indexOf(grid, x, y)) / 255;
  const density = Math.sqrt(clamp01(context.vegetationDensityPercent / 100));
  const value =
    vegetationBase(substrate) * (0.4 + 0.6 * moisture) * (0.55 + 0.45 * fertility) * density;
  return Math.round(clamp01(value) * 255);
}

/**
 * Recomputes the static environment for one tile. Callers refresh a small
 * neighbourhood after water or elevation changes, because moisture depends on
 * distance to water.
 */
export function refreshTileEnvironment(
  grid: TerrainGrid,
  x: number,
  y: number,
  context: EnvironmentContext,
): void {
  if (!inBounds(grid, x, y)) {
    return;
  }
  const index = indexOf(grid, x, y);
  grid.moisture[index] = computeMoisture(grid, x, y, context);
  grid.fertility[index] = computeFertility(grid, x, y);
  grid.vegetation[index] = computeVegetationPotential(grid, x, y, context);
}

export function refreshArea(
  grid: TerrainGrid,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  context: EnvironmentContext,
): void {
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      refreshTileEnvironment(grid, x, y, context);
    }
  }
}
