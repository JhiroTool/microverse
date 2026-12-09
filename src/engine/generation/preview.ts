import { elevationAt, indexOf, planeAt, substrateAt, waterAt } from '@/domain/terrain/grid';
import { topColor, waterColor } from '@/domain/terrain/palette';
import { MAX_ELEVATION } from '@/domain/terrain/constants';
import { TerrainType, type TerrainGrid } from '@/domain/terrain/types';

/** Previews are 12 × 12 surface samples, stored as plain hex strings. */
export const PREVIEW_SIZE = 12;

/**
 * Reduced-resolution preview of the saved terrain.
 *
 * Phase 02 stores a colour mosaic rather than a bitmap: it is a few hundred
 * bytes in SQLite, needs no file lifecycle, and still reflects real terrain
 * (water included). A bitmap snapshot can replace this later without touching
 * the world schema.
 */
export function buildPreviewCells(grid: TerrainGrid, size = PREVIEW_SIZE): string[] {
  const cells: string[] = [];
  const blockW = grid.width / size;
  const blockH = grid.height / size;

  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const startX = Math.floor(column * blockW);
      const endX = Math.max(startX + 1, Math.floor((column + 1) * blockW));
      const startY = Math.floor(row * blockH);
      const endY = Math.max(startY + 1, Math.floor((row + 1) * blockH));

      let wetCount = 0;
      let depthSum = 0;
      let elevationSum = 0;
      let sampleCount = 0;
      const substrateCounts = new Map<number, number>();

      for (let y = startY; y < endY && y < grid.height; y += 1) {
        for (let x = startX; x < endX && x < grid.width; x += 1) {
          const water = waterAt(grid, x, y);
          elevationSum += elevationAt(grid, x, y);
          sampleCount += 1;
          if (water > 0) {
            wetCount += 1;
            depthSum += water;
          } else {
            const substrate = substrateAt(grid, x, y);
            substrateCounts.set(substrate, (substrateCounts.get(substrate) ?? 0) + 1);
          }
        }
      }

      if (sampleCount === 0) {
        cells.push(topColor(TerrainType.Grass, 0, MAX_ELEVATION));
        continue;
      }

      if (wetCount * 2 >= sampleCount) {
        cells.push(waterColor(Math.round(depthSum / wetCount)));
        continue;
      }

      let dominant: number = TerrainType.Grass;
      let dominantCount = -1;
      for (const [substrate, count] of substrateCounts) {
        if (count > dominantCount || (count === dominantCount && substrate < dominant)) {
          dominant = substrate;
          dominantCount = count;
        }
      }

      const averageElevation = Math.round(elevationSum / sampleCount);
      cells.push(topColor(dominant, averageElevation, MAX_ELEVATION));
    }
  }

  return cells;
}

const HEX = /^#[0-9a-f]{6}$/i;

export function serializePreview(cells: string[]): string {
  return JSON.stringify(cells);
}

/** Parses a stored preview, returning null when it is missing or malformed. */
export function parsePreview(raw: string | null, size = PREVIEW_SIZE): string[] | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== size * size) {
      return null;
    }
    const cells: string[] = [];
    for (const value of parsed) {
      if (typeof value !== 'string' || !HEX.test(value)) {
        return null;
      }
      cells.push(value.toLowerCase());
    }
    return cells;
  } catch {
    return null;
  }
}

export function previewOfTile(grid: TerrainGrid, x: number, y: number): string {
  const water = planeAt(grid.water, indexOf(grid, x, y));
  if (water > 0) {
    return waterColor(water);
  }
  return topColor(substrateAt(grid, x, y), elevationAt(grid, x, y), MAX_ELEVATION);
}
