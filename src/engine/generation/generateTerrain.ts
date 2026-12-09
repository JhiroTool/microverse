import { fbm2D } from '@/engine/core/noise';
import { mixSeed } from '@/engine/core/rng';
import { getBiome, isBiomeId } from '@/domain/biomes';
import {
  MAX_ELEVATION,
  MIN_WATER_LEVEL,
  WATER_COVERAGE_TOLERANCE,
} from '@/domain/terrain/constants';
import {
  clampElevation,
  countSubstrate,
  createTerrainGrid,
  coverageFraction,
  elevationAt,
  indexOf,
  substrateAt,
  waterAt,
} from '@/domain/terrain/grid';
import {
  computeFertility,
  computeMoisture,
  computeVegetationPotential,
} from '@/engine/terrain/environment';
import { validateTerrainGrid } from '@/domain/terrain/validation';
import { TerrainType, type TerrainGrid } from '@/domain/terrain/types';
import type { BiomeGenerationProfile } from '@/domain/biomes';

/**
 * Deterministic terrain generation.
 *
 * Guarantees:
 * - identical inputs (biome definition version included) produce byte-identical
 *   planes on any device;
 * - no `Math.random`, clock, locale or platform-dependent work;
 * - output always passes `validateTerrainGrid` or generation throws.
 *
 * Version 2 introduced the biome generation profiles.
 */

export const TERRAIN_GENERATION_VERSION = 2;

export interface TerrainGenerationInput {
  seed: number;
  width: number;
  height: number;
  biomeId: string;
  waterCoveragePercent: number;
  vegetationDensityPercent: number;
  humidityPercent: number;
  temperatureCelsius: number;
}

export interface TerrainGenerationStats {
  waterCoveragePercent: number;
  waterCoverageTarget: number;
  averageElevation: number;
  substrateCounts: Record<number, number>;
  isolatedWaterRemoved: number;
}

export interface TerrainGenerationResult {
  grid: TerrainGrid;
  generationVersion: number;
  stats: TerrainGenerationStats;
}

export const MAX_WATER_COVERAGE_PERCENT = 65;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function normalized(value: number, extent: number): number {
  return extent <= 1 ? 0 : value / (extent - 1);
}

function islandFalloff(nx: number, ny: number): number {
  const dx = nx - 0.5;
  const dy = ny - 0.5;
  const radius = Math.sqrt(dx * dx + dy * dy) * 2;
  // A soft, coherent island edge; deterministic and cheap.
  return 1 - clamp01((radius - 0.48) / 0.62);
}

/**
 * Stage 02 — coherent elevation from the biome profile.
 * Island masks lower the outer ring; dunes add broad low-frequency ridges.
 */
function generateElevation(
  grid: TerrainGrid,
  seed: number,
  temperatureCelsius: number,
  profile: BiomeGenerationProfile,
): void {
  const reliefSeed = mixSeed(seed, 0x11);
  const detailSeed = mixSeed(seed, 0x12);
  const duneSeed = mixSeed(seed, 0x13);
  const coldFactor = temperatureCelsius < 4 ? 0.92 : 1;

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const nx = normalized(x, grid.width);
      const ny = normalized(y, grid.height);
      const relief = fbm2D(nx * 3.1, ny * 3.1, reliefSeed, 4);
      const detail = fbm2D(nx * 8.5, ny * 8.5, detailSeed, 2);
      const dx = nx - 0.5;
      const dy = ny - 0.5;
      const basin = 1 - Math.min(1, Math.sqrt(dx * dx + dy * dy) * 1.65);
      const dunes = fbm2D(nx * 2.4, ny * 2.4, duneSeed, 2);

      let height =
        (relief * 0.62 + basin * profile.basinWeight + detail * profile.detailWeight) *
        profile.reliefGain *
        coldFactor;
      height += dunes * profile.duneWeight * 0.28;
      if (profile.islandMask > 0) {
        height *= profile.islandMask > 0 ? 0.35 + islandFalloff(nx, ny) * 0.65 : 1;
      }
      grid.elevation[indexOf(grid, x, y)] = clampElevation(height * MAX_ELEVATION);
    }
  }
}

function slopeAt(grid: TerrainGrid, x: number, y: number): number {
  const center = elevationAt(grid, x, y);
  let steepest = 0;
  const neighbours: [number, number][] = [
    [x - 1, y],
    [x + 1, y],
    [x, y - 1],
    [x, y + 1],
  ];
  for (const [nx, ny] of neighbours) {
    if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height) {
      continue;
    }
    steepest = Math.max(steepest, Math.abs(center - elevationAt(grid, nx, ny)));
  }
  return steepest;
}

/** Stage 03 — substrate classification weighted by the biome profile. */
function classifyTerrain(
  grid: TerrainGrid,
  seed: number,
  profile: BiomeGenerationProfile,
): void {
  const rockSeed = mixSeed(seed, 0x21);
  const soilSeed = mixSeed(seed, 0x22);
  const sandSeed = mixSeed(seed, 0x23);
  const mudSeed = mixSeed(seed, 0x24);

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const nx = normalized(x, grid.width);
      const ny = normalized(y, grid.height);
      const elevation = elevationAt(grid, x, y);
      const slope = slopeAt(grid, x, y);
      const rockField = fbm2D(nx * 4.4, ny * 4.4, rockSeed, 2);
      const soilField = fbm2D(nx * 5.2, ny * 5.2, soilSeed, 2);
      const sandField = fbm2D(nx * 7.1, ny * 7.1, sandSeed, 2);
      const mudField = fbm2D(nx * 4.8, ny * 4.8, mudSeed, 2);

      let substrate: number = TerrainType.Grass;
      if (
        (elevation >= 6 && rockField > 0.42) ||
        (slope >= 2 && elevation >= 4) ||
        rockField > 0.82 - profile.rockBias * 0.3
      ) {
        substrate = TerrainType.Rock;
      } else if (profile.mudBias > 0 && elevation <= 2 && mudField > 0.9 - profile.mudBias * 0.45) {
        substrate = TerrainType.Mud;
      } else if (sandField > 0.8 - profile.sandBias * 0.55) {
        substrate = TerrainType.Sand;
      } else if (soilField > 0.74 - profile.soilBias * 0.3) {
        substrate = TerrainType.Soil;
      } else if (profile.vegetationFactor < 0.7 && soilField > 0.66) {
        substrate = TerrainType.Soil;
      }

      grid.substrate[indexOf(grid, x, y)] = substrate;
    }
  }
}

interface WaterPlacementResult {
  isolatedRemoved: number;
}

/**
 * Stage 04 — water placement. Tiles are ranked by elevation with deterministic
 * jitter. Desert profiles keep water in the lowest depressions (oases), and
 * wetlands keep shallow marsh water connected.
 */
function placeWater(
  grid: TerrainGrid,
  seed: number,
  coveragePercent: number,
  biomeId: string,
): WaterPlacementResult {
  const total = grid.width * grid.height;
  const target = Math.round(
    (Math.max(0, Math.min(MAX_WATER_COVERAGE_PERCENT, coveragePercent)) / 100) * total,
  );
  if (target <= 0) {
    return { isolatedRemoved: 0 };
  }

  const jitterSeed = mixSeed(seed, 0x31);
  const scores = Array.from({ length: total }, () => 0);
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const jitter = fbm2D(x * 0.9, y * 0.9, jitterSeed, 1);
      scores[indexOf(grid, x, y)] = elevationAt(grid, x, y) * 1000 + jitter * 900;
    }
  }

  const order = Array.from({ length: total }, (_, index) => index);
  order.sort((a, b) => {
    const diff = (scores[a] ?? 0) - (scores[b] ?? 0);
    return diff !== 0 ? diff : a - b;
  });

  const count = Math.min(target, total);
  const maxDepth = biomeId === 'wetland' ? 172 : 255;
  for (let rank = 0; rank < count; rank += 1) {
    const index = order[rank];
    if (index === undefined) {
      continue;
    }
    const t = count <= 1 ? 1 : 1 - rank / (count - 1);
    grid.water[index] = Math.round(MIN_WATER_LEVEL + t * (maxDepth - MIN_WATER_LEVEL));
  }

  let wetCount = count;
  let isolatedRemoved = 0;
  const minimumFraction = Math.max(
    0,
    Math.max(0, Math.min(MAX_WATER_COVERAGE_PERCENT, coveragePercent)) / 100 -
      WATER_COVERAGE_TOLERANCE / 100,
  );

  // Wetland deliberately keeps small pools; other biomes remove one-tile
  // puddles so water reads as ponds/oases.
  if (biomeId !== 'wetland') {
    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        if (waterAt(grid, x, y) <= 0) {
          continue;
        }
        let hasNeighbour = false;
        for (let dy = -1; dy <= 1 && !hasNeighbour; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) {
              continue;
            }
            if (waterAt(grid, x + dx, y + dy) > 0) {
              hasNeighbour = true;
              break;
            }
          }
        }
        if (hasNeighbour || (wetCount - 1) / total < minimumFraction) {
          continue;
        }
        grid.water[indexOf(grid, x, y)] = 0;
        wetCount -= 1;
        isolatedRemoved += 1;
      }
    }
  }

  return { isolatedRemoved };
}

/** Stage 05 — muddy shoreline ring around every body of water. */
function classifyShoreline(grid: TerrainGrid, profile: BiomeGenerationProfile): void {
  const updates: number[] = [];
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      if (waterAt(grid, x, y) > 0) {
        continue;
      }
      let touchesWater = false;
      for (let dy = -1; dy <= 1 && !touchesWater; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) {
            continue;
          }
          if (waterAt(grid, x + dx, y + dy) > 0) {
            touchesWater = true;
            break;
          }
        }
      }
      if (!touchesWater) {
        continue;
      }
      const substrate = substrateAt(grid, x, y);
      const target = profile.shorelineSubstrate;
      if (substrate === target) {
        continue;
      }
      const convertible =
        substrate === TerrainType.Soil ||
        substrate === TerrainType.Sand ||
        (substrate === TerrainType.Grass &&
          (profile.mudBias > 0 || target !== TerrainType.Mud));
      if (convertible) {
        updates.push(indexOf(grid, x, y));
      }
    }
  }
  for (const index of updates) {
    grid.substrate[index] = profile.shorelineSubstrate;
  }
}

/** Stages 06–08 — moisture, fertility, vegetation potential. */
function initializeEnvironment(
  grid: TerrainGrid,
  input: TerrainGenerationInput,
  profile: BiomeGenerationProfile,
): void {
  const context = {
    humidityPercent: input.humidityPercent,
    vegetationDensityPercent: input.vegetationDensityPercent,
  };

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = indexOf(grid, x, y);
      grid.moisture[index] = Math.round(
        computeMoisture(grid, x, y, context) * profile.moistureFactor,
      );
      if (waterAt(grid, x, y) > 0) {
        grid.moisture[index] = 255;
      }
    }
  }
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = indexOf(grid, x, y);
      grid.fertility[index] = Math.round(
        computeFertility(grid, x, y) * profile.fertilityFactor,
      );
    }
  }
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = indexOf(grid, x, y);
      grid.vegetation[index] = Math.round(
        computeVegetationPotential(grid, x, y, context) * profile.vegetationFactor,
      );
    }
  }
}

function summarize(
  grid: TerrainGrid,
  input: TerrainGenerationInput,
  isolatedRemoved: number,
): TerrainGenerationStats {
  let elevationSum = 0;
  for (let index = 0; index < grid.elevation.length; index += 1) {
    elevationSum += grid.elevation[index] ?? 0;
  }
  const total = grid.width * grid.height;
  const requested = Math.max(
    0,
    Math.min(MAX_WATER_COVERAGE_PERCENT, input.waterCoveragePercent),
  );

  return {
    waterCoveragePercent: clamp01(coverageFraction(grid)) * 100,
    waterCoverageTarget: requested,
    averageElevation: total === 0 ? 0 : elevationSum / total,
    substrateCounts: countSubstrate(grid),
    isolatedWaterRemoved: isolatedRemoved,
  };
}

/** Stage 01 entry point. Runs stages 02–10 and returns a validated world. */
export function generateTerrain(input: TerrainGenerationInput): TerrainGenerationResult {
  if (!Number.isFinite(input.width) || !Number.isFinite(input.height)) {
    throw new Error('World dimensions must be finite numbers.');
  }
  if (input.width <= 0 || input.height <= 0) {
    throw new Error('World dimensions must be positive.');
  }
  if (!Number.isFinite(input.seed)) {
    throw new Error('World seed must be a finite number.');
  }
  if (!isBiomeId(input.biomeId)) {
    throw new Error('A supported biome is required for generation.');
  }

  const biome = getBiome(input.biomeId);
  const profile = biome.environment.generation;
  const seed = mixSeed(input.seed >>> 0, 0x00);

  const grid = createTerrainGrid(input.width, input.height);
  generateElevation(grid, seed, input.temperatureCelsius, profile);
  classifyTerrain(grid, seed, profile);
  const placement = placeWater(
    grid,
    seed,
    input.waterCoveragePercent,
    input.biomeId,
  );
  classifyShoreline(grid, profile);
  initializeEnvironment(grid, input, profile);
  const validation = validateTerrainGrid(grid);
  if (!validation.ok) {
    throw new Error(`Generated terrain failed validation: ${validation.reason}`);
  }
  const stats = summarize(grid, input, placement.isolatedRemoved);
  if (Math.abs(stats.waterCoveragePercent - stats.waterCoverageTarget) > WATER_COVERAGE_TOLERANCE) {
    throw new Error('Generated water coverage fell outside the documented tolerance.');
  }

  return { grid, generationVersion: TERRAIN_GENERATION_VERSION, stats };
}
