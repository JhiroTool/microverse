import { MAX_ELEVATION } from '@/domain/terrain/constants';

/**
 * Isometric projection.
 *
 *   screenX = (x − y) · tileHalfWidth
 *   screenY = (x + y) · tileHalfHeight − elevation · elevationStep
 *
 * World units are "isometric pixels" at zoom 1. The camera applies translation
 * and scale separately, so this module stays free of viewport concerns.
 */

export const TILE_HALF_WIDTH = 20;
export const TILE_HALF_HEIGHT = 10;
export const ELEVATION_STEP = 6;
export const TILE_WIDTH = TILE_HALF_WIDTH * 2;
export const TILE_HEIGHT = TILE_HALF_HEIGHT * 2;

export interface WorldPoint {
  x: number;
  y: number;
}

export interface ContentBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export function tileCenterWorld(x: number, y: number, elevation = 0): WorldPoint {
  return {
    x: (x - y) * TILE_HALF_WIDTH,
    y: (x + y) * TILE_HALF_HEIGHT - elevation * ELEVATION_STEP,
  };
}

/** Full extent of a world's terrain, including raised tops and side faces. */
export function worldContentBounds(width: number, height: number): ContentBounds {
  const minX = -(height - 1) * TILE_HALF_WIDTH - TILE_HALF_WIDTH;
  const maxX = (width - 1) * TILE_HALF_WIDTH + TILE_HALF_WIDTH;
  const minY = -TILE_HALF_HEIGHT - MAX_ELEVATION * ELEVATION_STEP;
  const maxY = (width + height - 2) * TILE_HALF_HEIGHT + TILE_HALF_HEIGHT;

  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

/**
 * Diamond corners of a tile top, expanded slightly so antialiased neighbours do
 * not leave hairline seams.
 */
export function diamondPoints(center: WorldPoint, expansion = 0.5): WorldPoint[] {
  const halfWidth = TILE_HALF_WIDTH + expansion;
  const halfHeight = TILE_HALF_HEIGHT + expansion * 0.5;
  return [
    { x: center.x - halfWidth, y: center.y },
    { x: center.x, y: center.y - halfHeight },
    { x: center.x + halfWidth, y: center.y },
    { x: center.x, y: center.y + halfHeight },
  ];
}

/** Fractional grid coordinates from a world-space point on the elevation-0 plane. */
export function worldToGridFractional(point: WorldPoint): WorldPoint {
  const a = point.x / TILE_HALF_WIDTH;
  const b = point.y / TILE_HALF_HEIGHT;
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** Point-in-diamond test for a tile top at a given elevation. */
export function isPointInTile(
  point: WorldPoint,
  x: number,
  y: number,
  elevation: number,
): boolean {
  const center = tileCenterWorld(x, y, elevation);
  const dx = Math.abs(point.x - center.x);
  const dy = Math.abs(point.y - center.y);
  return dx / TILE_HALF_WIDTH + dy / TILE_HALF_HEIGHT <= 1;
}
