import { Skia, type SkPicture } from '@shopify/react-native-skia';

import type { EnvironmentState } from '@/domain/environment/types';
import { elevationAt } from '@/domain/terrain/grid';
import type { TerrainGrid } from '@/domain/terrain/types';

import { diamondPoints, tileCenterWorld, worldContentBounds } from '../isometric/projection';

/**
 * Snow and ice are environmental overlays, never replacement terrain. This
 * picture is rebound from the simulation environment; the underlying
 * substrate/water planes remain authoritative.
 */
export function buildSnowIcePicture(
  grid: TerrainGrid,
  environment: EnvironmentState | null | undefined,
): SkPicture | null {
  if (!environment) {
    return null;
  }
  const total = grid.width * grid.height;
  if (environment.snow.length !== total || environment.ice.length !== total) {
    return null;
  }
  const bounds = worldContentBounds(grid.width, grid.height);
  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(
    Skia.XYWHRect(bounds.minX - 8, bounds.minY - 8, bounds.width + 16, bounds.height + 16),
  );
  const snowPaint = Skia.Paint();
  snowPaint.setAntiAlias(true);
  const icePaint = Skia.Paint();
  icePaint.setAntiAlias(true);

  const maxDepth = grid.width + grid.height - 2;
  for (let depth = 0; depth <= maxDepth; depth += 1) {
    const startX = Math.max(0, depth - (grid.height - 1));
    const endX = Math.min(grid.width - 1, depth);
    for (let x = startX; x <= endX; x += 1) {
      const y = depth - x;
      const index = y * grid.width + x;
      const snow = environment.snow[index] ?? 0;
      const ice = environment.ice[index] ?? 0;
      if (snow <= 0 && ice <= 0) {
        continue;
      }
      const center = tileCenterWorld(x, y, elevationAt(grid, x, y));
      const path = Skia.Path.Polygon(diamondPoints(center, 1), true);
      if (snow > 0) {
        snowPaint.setColor(Skia.Color('#EEF3EF'));
        snowPaint.setAlphaf(Math.min(0.94, 0.25 + (snow / 255) * 0.7));
        canvas.drawPath(path, snowPaint);
      }
      if (ice > 0) {
        icePaint.setColor(Skia.Color('#9FC5CE'));
        icePaint.setAlphaf(Math.min(0.9, 0.24 + (ice / 255) * 0.62));
        canvas.drawPath(path, icePaint);
      }
    }
  }

  return recorder.finishRecordingAsPicture();
}
