import {
  DEEP_WATER_LEVEL,
  MAX_ELEVATION,
  NORMALIZED_MAX,
  TERRAIN_CHUNK_SIZE,
} from './constants';
import {
  TerrainType,
  type SubstrateId,
  type TerrainGrid,
  type TerrainTypeId,
} from './types';

export function createTerrainGrid(width: number, height: number): TerrainGrid {
  const size = width * height;
  return {
    width,
    height,
    substrate: new Uint8Array(size).fill(TerrainType.Grass),
    elevation: new Uint8Array(size),
    water: new Uint8Array(size),
    moisture: new Uint8Array(size),
    fertility: new Uint8Array(size),
    vegetation: new Uint8Array(size),
  };
}

export function cloneTerrainGrid(grid: TerrainGrid): TerrainGrid {
  return {
    width: grid.width,
    height: grid.height,
    substrate: grid.substrate.slice(),
    elevation: grid.elevation.slice(),
    water: grid.water.slice(),
    moisture: grid.moisture.slice(),
    fertility: grid.fertility.slice(),
    vegetation: grid.vegetation.slice(),
  };
}

export function indexOf(grid: TerrainGrid, x: number, y: number): number {
  return y * grid.width + x;
}

export function inBounds(grid: TerrainGrid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height;
}

/** Reads a plane value, treating out-of-range indices as zero. */
export function planeAt(plane: Uint8Array, index: number): number {
  return plane[index] ?? 0;
}

export function substrateAt(grid: TerrainGrid, x: number, y: number): number {
  return inBounds(grid, x, y) ? planeAt(grid.substrate, indexOf(grid, x, y)) : -1;
}

export function elevationAt(grid: TerrainGrid, x: number, y: number): number {
  return inBounds(grid, x, y) ? planeAt(grid.elevation, indexOf(grid, x, y)) : 0;
}

export function waterAt(grid: TerrainGrid, x: number, y: number): number {
  return inBounds(grid, x, y) ? planeAt(grid.water, indexOf(grid, x, y)) : 0;
}

export function isWet(grid: TerrainGrid, x: number, y: number): boolean {
  return waterAt(grid, x, y) > 0;
}

export function isDeepWater(grid: TerrainGrid, x: number, y: number): boolean {
  return waterAt(grid, x, y) >= DEEP_WATER_LEVEL;
}

/**
 * Visible surface classification for a tile: water overrides the substrate, but
 * the substrate itself is never modified by adding water.
 */
export function surfaceTypeAt(grid: TerrainGrid, x: number, y: number): TerrainTypeId {
  const water = waterAt(grid, x, y);
  if (water <= 0) {
    return (substrateAt(grid, x, y) as TerrainTypeId) ?? TerrainType.Grass;
  }
  return water >= DEEP_WATER_LEVEL ? TerrainType.DeepWater : TerrainType.ShallowWater;
}

/** 0–1 fraction helpers used by inspection and tests. */
export function toFraction(value: number): number {
  return Math.max(0, Math.min(1, value / NORMALIZED_MAX));
}

export function waterFraction(grid: TerrainGrid, x: number, y: number): number {
  return toFraction(waterAt(grid, x, y));
}

export function coverageFraction(grid: TerrainGrid): number {
  const total = grid.width * grid.height;
  if (total === 0) {
    return 0;
  }
  let wet = 0;
  for (let index = 0; index < grid.water.length; index += 1) {
    if (planeAt(grid.water, index) > 0) {
      wet += 1;
    }
  }
  return wet / total;
}

export function countSubstrate(grid: TerrainGrid): Record<number, number> {
  const counts: Record<number, number> = {};
  for (let index = 0; index < grid.substrate.length; index += 1) {
    const value = planeAt(grid.substrate, index);
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

export function clampElevation(value: number): number {
  return Math.max(0, Math.min(MAX_ELEVATION, Math.round(value)));
}

export function clampLevel(value: number): number {
  return Math.max(0, Math.min(NORMALIZED_MAX, Math.round(value)));
}

/** Chunk helpers — chunk coordinates, not tile coordinates. */
export function chunkCountFor(width: number, height: number): { columns: number; rows: number } {
  return {
    columns: Math.ceil(width / TERRAIN_CHUNK_SIZE),
    rows: Math.ceil(height / TERRAIN_CHUNK_SIZE),
  };
}

export function chunkIndexOfTile(x: number, y: number, width: number): number {
  const { columns } = chunkCountFor(width, 1);
  return chunkIndexOf(x, y, columns);
}

export function chunkIndexOf(chunkX: number, chunkY: number, columns: number): number {
  return chunkY * columns + chunkX;
}

/** Stable FNV-1a hash over dimensions and planes; used by determinism tests. */
export function hashTerrainGrid(grid: TerrainGrid): string {
  let hash = 2166136261;
  const mix = (value: number): void => {
    hash ^= value & 0xff;
    hash = Math.imul(hash, 16777619) >>> 0;
  };
  mix(grid.width & 0xff);
  mix((grid.width >> 8) & 0xff);
  mix(grid.height & 0xff);
  mix((grid.height >> 8) & 0xff);
  const planes = [
    grid.substrate,
    grid.elevation,
    grid.water,
    grid.moisture,
    grid.fertility,
    grid.vegetation,
  ];
  for (const plane of planes) {
    for (let index = 0; index < plane.length; index += 1) {
      mix(plane[index] ?? 0);
    }
  }
  return hash.toString(16).padStart(8, '0');
}

export function describeSubstrate(substrate: number): string {
  switch (substrate as SubstrateId) {
    case TerrainType.Soil:
      return 'Soil';
    case TerrainType.Sand:
      return 'Sand';
    case TerrainType.Rock:
      return 'Rock';
    case TerrainType.Mud:
      return 'Mud';
    case TerrainType.Snow:
      return 'Snow';
    case TerrainType.Ice:
      return 'Ice';
    default:
      return 'Grass';
  }
}
