import { Skia, type SkPicture } from '@shopify/react-native-skia';

import { elevationAt, waterAt } from '@/domain/terrain/grid';
import type { TerrainGrid } from '@/domain/terrain/types';

import { diamondPoints, tileCenterWorld, worldContentBounds } from '../isometric/projection';

/**
 * Water-surface shimmer.
 *
 * A separate picture of water tops only. The canvas moves it by a pixel or two
 * to suggest surface movement. It never reads or writes water quantities, and
 * the terrain picture underneath stays authoritative.
 */
export function buildWaterShimmerPicture(grid: TerrainGrid): SkPicture | null {
  const bounds = worldContentBounds(grid.width, grid.height);
  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(
    Skia.XYWHRect(bounds.minX - 8, bounds.minY - 8, bounds.width + 16, bounds.height + 16),
  );
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  let wet = 0;

  const maxDepth = grid.width + grid.height - 2;
  for (let depth = 0; depth <= maxDepth; depth += 1) {
    const startX = Math.max(0, depth - (grid.height - 1));
    const endX = Math.min(grid.width - 1, depth);
    for (let x = startX; x <= endX; x += 1) {
      const y = depth - x;
      const water = waterAt(grid, x, y);
      if (water <= 0) {
        continue;
      }
      wet += 1;
      const center = tileCenterWorld(x, y, elevationAt(grid, x, y));
      paint.setColor(Skia.Color('#CFE6E4'));
      paint.setAlphaf(Math.min(0.18, 0.04 + (water / 255) * 0.1));
      canvas.drawPath(Skia.Path.Polygon(diamondPoints(center, 0.4), true), paint);
    }
  }

  return wet > 0 ? recorder.finishRecordingAsPicture() : null;
}
