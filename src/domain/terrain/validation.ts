import { MAX_ELEVATION, SUPPORTED_WORLD_SIZES, TERRAIN_SCHEMA_VERSION } from './constants';
import { isSubstrateId, type TerrainGrid } from './types';

export type TerrainValidation =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Final gate for any terrain that is about to be rendered or persisted.
 * It rejects rather than repairs: silently fixing data would hide corruption.
 */
export function validateTerrainGrid(grid: TerrainGrid): TerrainValidation {
  const { width, height } = grid;

  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return { ok: false, reason: 'Terrain dimensions must be whole numbers.' };
  }
  if (
    width < SUPPORTED_WORLD_SIZES[0] ||
    height < SUPPORTED_WORLD_SIZES[0] ||
    width > 512 ||
    height > 512
  ) {
    return { ok: false, reason: 'Terrain dimensions are outside the supported range.' };
  }
  if (width > 64 || height > 64) {
    return { ok: false, reason: 'Terrain dimensions exceed the Phase 02 limit.' };
  }

  const expected = width * height;
  const planes: [string, Uint8Array][] = [
    ['substrate', grid.substrate],
    ['elevation', grid.elevation],
    ['water', grid.water],
    ['moisture', grid.moisture],
    ['fertility', grid.fertility],
    ['vegetation', grid.vegetation],
  ];

  for (const [name, plane] of planes) {
    if (plane.length !== expected) {
      return { ok: false, reason: `Terrain plane "${name}" has the wrong length.` };
    }
  }

  for (let index = 0; index < expected; index += 1) {
    if (!isSubstrateId(grid.substrate[index] ?? -1)) {
      return { ok: false, reason: 'Terrain contains an unsupported substrate value.' };
    }
    if ((grid.elevation[index] ?? 0) > MAX_ELEVATION) {
      return { ok: false, reason: 'Terrain elevation exceeds the configured maximum.' };
    }
  }

  return { ok: true };
}

export function assertValidTerrain(grid: TerrainGrid): void {
  const result = validateTerrainGrid(grid);
  if (!result.ok) {
    throw new Error(result.reason);
  }
}

export { TERRAIN_SCHEMA_VERSION };
