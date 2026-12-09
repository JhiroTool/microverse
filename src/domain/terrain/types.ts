/**
 * Terrain vocabulary.
 *
 * `ShallowWater` and `DeepWater` are *surface* classifications derived from the
 * water plane. They are never written into the substrate plane, so removing
 * water always reveals the terrain that was underneath it.
 */

export const TerrainType = {
  Grass: 0,
  Soil: 1,
  Sand: 2,
  Rock: 3,
  Mud: 4,
  ShallowWater: 5,
  DeepWater: 6,
  Snow: 7,
  Ice: 8,
} as const;

export type TerrainTypeId = (typeof TerrainType)[keyof typeof TerrainType];

/** Terrain that can be stored as a base surface. Snow and ice are reserved. */
export const SUBSTRATE_TYPES = [
  TerrainType.Grass,
  TerrainType.Soil,
  TerrainType.Sand,
  TerrainType.Rock,
  TerrainType.Mud,
  TerrainType.Snow,
  TerrainType.Ice,
] as const;

export type SubstrateId = (typeof SUBSTRATE_TYPES)[number];

export const TERRAIN_LABELS: Record<TerrainTypeId, string> = {
  [TerrainType.Grass]: 'Grass',
  [TerrainType.Soil]: 'Soil',
  [TerrainType.Sand]: 'Sand',
  [TerrainType.Rock]: 'Rock',
  [TerrainType.Mud]: 'Mud',
  [TerrainType.ShallowWater]: 'Shallow water',
  [TerrainType.DeepWater]: 'Deep water',
  [TerrainType.Snow]: 'Snow',
  [TerrainType.Ice]: 'Ice',
};

/**
 * A world's terrain, stored as parallel planes for cache-friendly traversal.
 *
 * Units (all integers, all clamped):
 * - `substrate`   TerrainType, substrate values only
 * - `elevation`   0–7 quarter-steps of visual height
 * - `water`       0–255 water depth; 0 means dry
 * - `moisture`    0–255 normalized soil moisture
 * - `fertility`   0–255 normalized soil fertility
 * - `vegetation`  0–255 vegetation potential
 */
export interface TerrainGrid {
  readonly width: number;
  readonly height: number;
  substrate: Uint8Array;
  elevation: Uint8Array;
  water: Uint8Array;
  moisture: Uint8Array;
  fertility: Uint8Array;
  vegetation: Uint8Array;
}

export const TERRAIN_PLANE_KEYS = [
  'substrate',
  'elevation',
  'water',
  'moisture',
  'fertility',
  'vegetation',
] as const;

export type TerrainPlaneKey = (typeof TERRAIN_PLANE_KEYS)[number];

export function isTerrainTypeId(value: number): value is TerrainTypeId {
  return Number.isInteger(value) && value >= TerrainType.Grass && value <= TerrainType.Ice;
}

export function isSubstrateId(value: number): value is SubstrateId {
  return (SUBSTRATE_TYPES as readonly number[]).includes(value);
}
