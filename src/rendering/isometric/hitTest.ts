import { MAX_ELEVATION } from '@/domain/terrain/constants';
import { elevationAt, inBounds } from '@/domain/terrain/grid';
import type { TerrainGrid } from '@/domain/terrain/types';

import {
  ELEVATION_STEP,
  isPointInTile,
  tileCenterWorld,
  worldToGridFractional,
  type WorldPoint,
} from './projection';

export interface TileCoordinate {
  x: number;
  y: number;
}

export interface PickResult extends TileCoordinate {
  elevation: number;
}

/**
 * Screen-to-tile hit testing.
 *
 * A raised tile is drawn above its ground position, so a single inverse
 * projection is ambiguous. We invert once per possible elevation level, then
 * test each candidate's actual diamond, and finally choose the front-most hit
 * (largest x + y) — the tile the user can actually see.
 */
export function pickTileAtWorldPoint(grid: TerrainGrid, point: WorldPoint): PickResult | null {
  let best: PickResult | null = null;
  let bestDepth = -Infinity;
  let bestDistance = Infinity;

  for (let assumedElevation = 0; assumedElevation <= MAX_ELEVATION; assumedElevation += 1) {
    const shifted = { x: point.x, y: point.y + assumedElevation * ELEVATION_STEP };
    const fractional = worldToGridFractional(shifted);
    const baseX = Math.round(fractional.x);
    const baseY = Math.round(fractional.y);

    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = baseX + dx;
        const y = baseY + dy;
        if (!inBounds(grid, x, y)) {
          continue;
        }
        const elevation = elevationAt(grid, x, y);
        if (!isPointInTile(point, x, y, elevation)) {
          continue;
        }

        const depth = x + y;
        const center = tileCenterWorld(x, y, elevation);
        const distance = Math.hypot(point.x - center.x, point.y - center.y);

        if (depth > bestDepth || (depth === bestDepth && distance < bestDistance)) {
          best = { x, y, elevation };
          bestDepth = depth;
          bestDistance = distance;
        }
      }
    }
  }

  return best;
}
