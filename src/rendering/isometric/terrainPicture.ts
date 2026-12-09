import { PaintStyle, Skia, type SkPath, type SkPicture } from '@shopify/react-native-skia';

import { MAX_ELEVATION } from '@/domain/terrain/constants';
import { elevationAt, substrateAt, waterAt } from '@/domain/terrain/grid';
import { mixColor, shadeColor, sideColor, topColor, waterColor } from '@/domain/terrain/palette';
import type { TerrainGrid } from '@/domain/terrain/types';
import { getSpecies } from '@/domain/vegetation/species';
import type { VegetationEntity, VegetationState } from '@/domain/vegetation/types';
import { getOrganismSpecies } from '@/domain/organisms/species';
import type { OrganismEntity, OrganismState } from '@/domain/organisms/types';
import {
  ELEVATION_STEP,
  TILE_HALF_HEIGHT,
  TILE_HALF_WIDTH,
  diamondPoints,
  tileCenterWorld,
  worldContentBounds,
  type WorldPoint,
} from './projection';

/**
 * Terrain drawing.
 *
 * The whole world is baked into one Skia `Picture` in painter's order
 * (increasing x + y), which gives stable overlap and keeps React out of the
 * per-tile path: the canvas contains a single picture node plus small selection
 * overlays. Camera movement never rebuilds it.
 *
 * Each tile draws its top surface, the two visible side faces (only where a
 * neighbour is lower), and the water surface when wet. Sides are recorded
 * before tops because they only extend downwards.
 */

export interface TerrainDrawStats {
  tiles: number;
  drawCalls: number;
}

export interface TerrainPictureResult {
  picture: SkPicture;
  stats: TerrainDrawStats;
}

/**
 * Presentation-only art options. None of these values reach terrain planes,
 * classification or the simulation; changing quality only changes drawing.
 */
export interface TerrainArtOptions {
  detail: 'simple' | 'standard' | 'rich';
  contactShadows: boolean;
}

const DEFAULT_ART: TerrainArtOptions = { detail: 'standard', contactShadows: true };

/**
 * Coordinate-derived variation. It depends only on the tile position and
 * material, so a rebuilt picture always looks the same and no simulation RNG
 * stream is touched.
 */
function detailHash(x: number, y: number, salt: number): number {
  let value = (x * 73856093) ^ (y * 19349663) ^ (salt * 83492791);
  value = (value ^ (value >>> 13)) >>> 0;
  return value / 0xffffffff;
}

const FOUNDATION_TOP = '#6B5A42';
const FOUNDATION_MID = '#4A3E2E';
const FOUNDATION_BASE = '#2E2820';
const SHORE_TINT = '#B9D3D2';
const DEEP_TINT = '#1B3C4B';

/** Skia 2.x paths are immutable: one polygon becomes one path. */
function polygonPath(points: WorldPoint[]): SkPath {
  return Skia.Path.Polygon(points, true);
}

const DEAD_COLOR = '#7A6547';
const WITHERED_COLOR = '#8C7A56';
const ORGANISM_DEAD_COLOR = '#5E5547';

/**
 * Plants are procedural, stage-scaled silhouettes. Ground anchor is the tile
 * centre, so vegetation follows elevation, camera and zoom exactly like the
 * terrain it grows from. Dead plants stay visible (wilted) until decomposition
 * removes the record.
 */
function drawPlant(
  canvas: ReturnType<ReturnType<typeof Skia.PictureRecorder>['beginRecording']>,
  paint: ReturnType<typeof Skia.Paint>,
  entity: VegetationEntity,
  center: WorldPoint,
  shadows = true,
): number {
  const species = getSpecies(entity.speciesId);
  const stageScale =
    entity.stage === 'seed'
      ? 0.18
      : entity.stage === 'sprout'
        ? 0.34
        : entity.stage === 'juvenile'
          ? 0.62
          : entity.stage === 'aging'
            ? 0.9
            : 1;
  const accentTint = entity.dead
    ? DEAD_COLOR
    : mixColor(species.visual.accent, WITHERED_COLOR, Math.min(0.7, (1 - entity.health) * 0.6));
  const height =
    (species.category === 'tree' ? 26 : species.category === 'shrub' ? 14 : 8) * stageScale;
  const x = center.x;
  const base = center.y - 1;
  let calls = 0;

  if (shadows) {
    const shadow = Skia.Paint();
    shadow.setAntiAlias(true);
    shadow.setColor(Skia.Color('#1A241C'));
    shadow.setAlphaf(0.2);
    canvas.drawOval(
      Skia.XYWHRect(x - 6 * stageScale, base - 2, 12 * stageScale, 5 * stageScale),
      shadow,
    );
    calls += 1;
  }

  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : species.visual.color));

  if (entity.stage === 'seed') {
    canvas.drawCircle(x, base - 1, 1.5, paint);
    return calls + 1;
  }

  if (species.id === 'palm_tree') {
    paint.setStrokeWidth(2.2);
    paint.setColor(Skia.Color(mixColor(species.visual.color, '#5A4630', 0.35)));
    canvas.drawLine(x, base, x + 2 * stageScale, base - height, paint);
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : accentTint));
    for (let frond = -2; frond <= 2; frond += 1) {
      canvas.drawLine(
        x + 2 * stageScale,
        base - height,
        x + frond * 7 * stageScale,
        base - height + Math.abs(frond) * 2 - 4,
        paint,
      );
    }
    calls += 6;
  } else if (species.id === 'cactus') {
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : species.visual.color));
    canvas.drawRRect(
      Skia.RRectXY(
        Skia.XYWHRect(x - 3 * stageScale, base - height, 6 * stageScale, height),
        3 * stageScale,
        3 * stageScale,
      ),
      paint,
    );
    canvas.drawRRect(
      Skia.RRectXY(
        Skia.XYWHRect(x - 7 * stageScale, base - height * 0.65, 5 * stageScale, 3 * stageScale),
        2,
        2,
      ),
      paint,
    );
    paint.setColor(Skia.Color(accentTint));
    canvas.drawCircle(x, base - height - 2, 1.8 * stageScale, paint);
    calls += 3;
  } else if (species.id === 'succulent') {
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : species.visual.color));
    for (let petal = 0; petal < 6; petal += 1) {
      const angle = (petal / 6) * Math.PI * 2;
      canvas.drawOval(
        Skia.XYWHRect(
          x + Math.cos(angle) * 4 * stageScale - 2,
          base - 3 + Math.sin(angle) * 3 * stageScale - 1.5,
          5 * stageScale,
          3 * stageScale,
        ),
        paint,
      );
    }
    calls += 6;
  } else if (species.id === 'reed' || species.id === 'marsh_grass') {
    paint.setStrokeWidth(1.2);
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : accentTint));
    for (let blade = -2; blade <= 2; blade += 1) {
      canvas.drawLine(
        x + blade * 1.4 * stageScale,
        base,
        x + blade * 2.2 * stageScale,
        base - height * (1.15 - Math.abs(blade) * 0.1),
        paint,
      );
    }
    calls += 5;
  } else if (species.id === 'water_lily') {
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : species.visual.color));
    canvas.drawOval(Skia.XYWHRect(x - 6 * stageScale, base - 3, 12 * stageScale, 5), paint);
    paint.setColor(Skia.Color(accentTint));
    canvas.drawCircle(x + 2 * stageScale, base - 4, 2.4 * stageScale, paint);
    calls += 2;
  } else if (species.id === 'lichen' || species.id === 'arctic_moss') {
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : species.visual.color));
    canvas.drawOval(Skia.XYWHRect(x - 5 * stageScale, base - 4 * stageScale, 10 * stageScale, 4), paint);
    paint.setColor(Skia.Color(accentTint));
    canvas.drawOval(Skia.XYWHRect(x - 2, base - 5 * stageScale, 5 * stageScale, 3), paint);
    calls += 2;
  } else if (species.id === 'deciduous_tree') {
    paint.setColor(Skia.Color(mixColor(species.visual.color, '#4A3B2A', 0.35)));
    canvas.drawRect(Skia.XYWHRect(x - 1.2, base - height, 2.4, height), paint);
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : accentTint));
    canvas.drawCircle(x, base - height - 3, 7 * stageScale, paint);
    canvas.drawCircle(x - 5 * stageScale, base - height + 1, 5 * stageScale, paint);
    canvas.drawCircle(x + 5 * stageScale, base - height + 1, 5 * stageScale, paint);
    calls += 4;
  } else if (species.id === 'shrub') {
    canvas.drawOval(
      Skia.XYWHRect(x - 7 * stageScale, base - height, 14 * stageScale, height + 2),
      paint,
    );
    paint.setColor(Skia.Color(accentTint));
    canvas.drawCircle(x + 3 * stageScale, base - height + 2, 4 * stageScale, paint);
    calls += 2;
  } else if (species.id === 'fern') {
    paint.setStrokeWidth(1.4);
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : accentTint));
    for (let blade = -2; blade <= 2; blade += 1) {
      const tipX = x + blade * 3.2 * stageScale;
      const tipY = base - height * (1 - Math.abs(blade) * 0.12);
      const path = Skia.Path.Polygon(
        [
          { x: x, y: base },
          { x: x + blade * 1.1 * stageScale, y: base - height * 0.55 },
          { x: tipX, y: tipY },
          { x: x + blade * 0.4 * stageScale, y: base - height * 0.4 },
        ],
        true,
      );
      canvas.drawPath(path, paint);
    }
    calls += 5;
  } else if (species.id === 'wildflower') {
    paint.setStrokeWidth(1.2);
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : species.visual.color));
    canvas.drawLine(x, base, x, base - height, paint);
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : accentTint));
    canvas.drawCircle(x, base - height, 2.6 * stageScale + 0.8, paint);
    calls += 2;
  } else if (species.id === 'moss') {
    canvas.drawOval(
      Skia.XYWHRect(x - 6 * stageScale, base - 4 * stageScale, 12 * stageScale, 5 * stageScale),
      paint,
    );
    paint.setColor(Skia.Color(accentTint));
    canvas.drawOval(
      Skia.XYWHRect(x - 2 * stageScale, base - 5 * stageScale, 6 * stageScale, 4 * stageScale),
      paint,
    );
    calls += 2;
  } else if (species.id === 'aquatic_plant') {
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : species.visual.accent));
    canvas.drawOval(Skia.XYWHRect(x - 5, base - 2, 10, 4), paint);
    canvas.drawOval(Skia.XYWHRect(x - 1, base - 5, 7, 3.5), paint);
    calls += 2;
  } else {
    paint.setStrokeWidth(1.3);
    paint.setColor(Skia.Color(entity.dead ? DEAD_COLOR : accentTint));
    for (let blade = -1; blade <= 1; blade += 1) {
      canvas.drawLine(
        x + blade * 1.8 * stageScale,
        base,
        x + blade * 3.4 * stageScale,
        base - height * (1 - Math.abs(blade) * 0.22),
        paint,
      );
    }
    calls += 3;
  }

  return calls;
}

function drawOrganism(
  canvas: ReturnType<ReturnType<typeof Skia.PictureRecorder>['beginRecording']>,
  paint: ReturnType<typeof Skia.Paint>,
  entity: OrganismEntity,
  center: WorldPoint,
  simulationTick: number,
  shadows = true,
): number {
  const species = getOrganismSpecies(entity.speciesId);
  const scale = entity.dead ? 0.78 : entity.ageTicks < 24 ? 0.62 : 1;
  const x = center.x;
  const resting = entity.behavior === 'resting' || entity.behavior === 'idle';
  const base = center.y - 2 - (resting ? 0.4 : 0);
  const direction = entity.x - entity.prevX;
  const facing = direction < 0 ? -1 : 1;
  const gait = ((simulationTick + entity.id * 7) % 24) / 24;
  const step = Math.sin(gait * Math.PI * 2) * 0.7 * scale;
  const body = Skia.Color(entity.dead ? ORGANISM_DEAD_COLOR : species.visual.color);
  const accent = Skia.Color(entity.dead ? ORGANISM_DEAD_COLOR : species.visual.accent);
  let calls = 0;

  if (shadows) {
    const shadow = Skia.Paint();
    shadow.setAntiAlias(true);
    shadow.setColor(Skia.Color('#1A241C'));
    shadow.setAlphaf(0.18);
    canvas.drawOval(Skia.XYWHRect(x - 4 * scale, base - 1, 8 * scale, 2.6 * scale), shadow);
    calls += 1;
  }

  paint.setAntiAlias(true);
  paint.setStyle(PaintStyle.Fill);
  paint.setAlphaf(1);
  paint.setColor(body);

  switch (species.id) {
    case 'earthworm': {
      paint.setStrokeWidth(1.7 * scale);
      paint.setColor(body);
      paint.setStyle(PaintStyle.Stroke);
      canvas.drawLine(x - 4 * scale, base, x + 4 * scale, base - 0.6, paint);
      paint.setColor(accent);
      canvas.drawCircle(x + 4 * scale, base - 0.6, 1.1 * scale, paint);
      calls += 2;
      break;
    }
    case 'butterfly': {
      canvas.drawOval(
        Skia.XYWHRect(x - 4.8 * scale, base - 4.8 * scale, 4.6 * scale, 4.2 * scale),
        paint,
      );
      canvas.drawOval(
        Skia.XYWHRect(x + 0.2 * scale, base - 4.8 * scale, 4.6 * scale, 4.2 * scale),
        paint,
      );
      paint.setColor(accent);
      canvas.drawOval(
        Skia.XYWHRect(x - 2.4 * scale, base - 3.7 * scale, 2.1 * scale, 2.7 * scale),
        paint,
      );
      canvas.drawOval(
        Skia.XYWHRect(x + 0.3 * scale, base - 3.7 * scale, 2.1 * scale, 2.7 * scale),
        paint,
      );
      paint.setColor(body);
      paint.setStyle(PaintStyle.Stroke);
      paint.setStrokeWidth(0.9);
      canvas.drawLine(x, base - 4.4 * scale, x, base - 0.8 * scale, paint);
      calls += 5;
      break;
    }
    case 'bee': {
      canvas.drawOval(
        Skia.XYWHRect(x - 2.8 * scale, base - 4.1 * scale, 5.6 * scale, 3.3 * scale),
        paint,
      );
      paint.setColor(accent);
      for (let stripe = -1; stripe <= 1; stripe += 1) {
        canvas.drawRect(
          Skia.XYWHRect(x + stripe * 1.2 * scale - 0.4, base - 3.8 * scale, 0.8, 2.7 * scale),
          paint,
        );
      }
      paint.setColor(Skia.Color('#D8E4E8'));
      paint.setAlphaf(0.85);
      canvas.drawOval(
        Skia.XYWHRect(x - 1.6 * scale, base - 5.3 * scale, 3.2 * scale, 1.4 * scale),
        paint,
      );
      calls += 5;
      break;
    }
    case 'ant': {
      paint.setColor(body);
      canvas.drawCircle(x - 2.2 * scale, base - 1.2, 1.1 * scale, paint);
      canvas.drawCircle(x + 2.2 * scale, base - 1.2, 1.2 * scale, paint);
      paint.setStrokeWidth(0.7);
      canvas.drawLine(x - 3.4 * scale, base, x - 1.5 * scale, base - 0.6, paint);
      canvas.drawLine(x + 1.5 * scale, base - 0.6, x + 3.6 * scale, base, paint);
      calls += 4;
      break;
    }
    case 'snail': {
      paint.setColor(body);
      canvas.drawOval(
        Skia.XYWHRect(x - 5 * scale, base - 1.3 * scale, 7 * scale, 1.8 * scale),
        paint,
      );
      paint.setColor(accent);
      canvas.drawCircle(x + 1.8 * scale, base - 2.2 * scale, 2.9 * scale, paint);
      paint.setColor(Skia.Color('#2C241B'));
      canvas.drawCircle(x + 1.8 * scale, base - 2.3 * scale, 1.1 * scale, paint);
      calls += 3;
      break;
    }
    case 'fish': {
      paint.setColor(body);
      canvas.drawOval(
        Skia.XYWHRect(x - 3.8 * scale, base - 2.4 * scale, 7.2 * scale, 2.8 * scale),
        paint,
      );
      paint.setColor(accent);
      canvas.drawOval(
        Skia.XYWHRect(x + facing * 3.1 * scale - 1.6, base - 2.2 * scale, 3.2, 2.1 * scale),
        paint,
      );
      calls += 2;
      break;
    }
    case 'frog': {
      paint.setColor(body);
      canvas.drawOval(
        Skia.XYWHRect(x - 3.6 * scale, base - 3.1 * scale, 6.4 * scale, 3.2 * scale),
        paint,
      );
      paint.setColor(accent);
      canvas.drawCircle(x - 2.6 * scale + facing * 2.2, base - 3.3 * scale, 1.4 * scale, paint);
      canvas.drawLine(
        x - 3.2 * scale,
        base - 0.4,
        x - 5.1 * scale + step,
        base + 1.1 * scale,
        paint,
      );
      canvas.drawLine(
        x + 2.6 * scale,
        base - 0.4,
        x + 4.5 * scale + step,
        base + 1.1 * scale,
        paint,
      );
      calls += 3;
      break;
    }
    default: {
      // Shared fallback so every validated species is visible without a
      // bespoke sprite. Flying species get wings; others get a body and head.
      const size = species.visual.size * scale;
      if (species.habitat === 'flying') {
        canvas.drawOval(
          Skia.XYWHRect(x - size, base - size * 0.8, size * 0.9, size * 0.7),
          paint,
        );
        paint.setColor(accent);
        canvas.drawOval(
          Skia.XYWHRect(x + size * 0.2, base - size * 0.8, size * 0.9, size * 0.7),
          paint,
        );
        calls += 2;
      } else {
        canvas.drawOval(
          Skia.XYWHRect(x - size * 0.6, base - size * 0.5, size * 1.2, size * 0.7),
          paint,
        );
        paint.setColor(accent);
        canvas.drawCircle(x + size * 0.55, base - size * 0.45, size * 0.28, paint);
        calls += 2;
      }
      break;
    }
  }

  return calls;
}

export function buildTerrainPicture(
  grid: TerrainGrid,
  vegetation: VegetationState | null = null,
  art: TerrainArtOptions = DEFAULT_ART,
): TerrainPictureResult {
  const bounds = worldContentBounds(grid.width, grid.height);
  const recorder = Skia.PictureRecorder();
  // Extra headroom keeps tall tree canopies from clipping at the back edge.
  const canvas = recorder.beginRecording(
    Skia.XYWHRect(bounds.minX - 8, bounds.minY - 40, bounds.width + 16, bounds.height + 56),
  );

  const paint = Skia.Paint();
  paint.setAntiAlias(true);

  let drawCalls = 0;

  const fill = (points: WorldPoint[], color: string): void => {
    paint.setColor(Skia.Color(color));
    canvas.drawPath(polygonPath(points), paint);
    drawCalls += 1;
  };

  const fillAlpha = (points: WorldPoint[], color: string, alpha: number): void => {
    paint.setColor(Skia.Color(color));
    paint.setAlphaf(alpha);
    canvas.drawPath(polygonPath(points), paint);
    paint.setAlphaf(1);
    drawCalls += 1;
  };

  // The diorama foundation gives the world a soil cross-section instead of
  // floating diamonds. It exists only on the two visible outer edges.
  const foundationDepth = ELEVATION_STEP * 5;
  const drawFoundation = (center: WorldPoint, side: 1 | -1): void => {
    const topHalfWidth = TILE_HALF_WIDTH;
    const outerX = side === 1 ? center.x + topHalfWidth : center.x - topHalfWidth;
    fill(
      [
        { x: outerX, y: center.y },
        { x: center.x, y: center.y + TILE_HALF_HEIGHT },
        { x: center.x, y: center.y + TILE_HALF_HEIGHT + foundationDepth },
        { x: outerX, y: center.y + foundationDepth },
      ],
      FOUNDATION_MID,
    );
    fill(
      [
        { x: outerX, y: center.y },
        { x: center.x, y: center.y + TILE_HALF_HEIGHT },
        { x: center.x, y: center.y + TILE_HALF_HEIGHT + foundationDepth * 0.28 },
        { x: outerX, y: center.y + foundationDepth * 0.28 },
      ],
      FOUNDATION_TOP,
    );
    fill(
      [
        { x: outerX, y: center.y + foundationDepth * 0.8 },
        { x: center.x, y: center.y + TILE_HALF_HEIGHT + foundationDepth * 0.8 },
        { x: center.x, y: center.y + TILE_HALF_HEIGHT + foundationDepth },
        { x: outerX, y: center.y + foundationDepth },
      ],
      FOUNDATION_BASE,
    );
  };

  const maxDepth = grid.width + grid.height - 2;

  for (let depth = 0; depth <= maxDepth; depth += 1) {
    const startX = Math.max(0, depth - (grid.height - 1));
    const endX = Math.min(grid.width - 1, depth);

    for (let x = startX; x <= endX; x += 1) {
      const y = depth - x;
      const elevation = elevationAt(grid, x, y);
      const center = tileCenterWorld(x, y, elevation);
      const substrate = substrateAt(grid, x, y);
      const baseColor = topColor(substrate, elevation, MAX_ELEVATION);

      // Sides: +x facet (screen right-down) and +y facet (screen left-down).
      if (x + 1 < grid.width) {
        const drop = elevation - elevationAt(grid, x + 1, y);
        if (drop > 0) {
          const height = drop * ELEVATION_STEP;
          fill(
            [
              { x: center.x + TILE_HALF_WIDTH, y: center.y },
              { x: center.x, y: center.y + TILE_HALF_HEIGHT },
              { x: center.x, y: center.y + TILE_HALF_HEIGHT + height },
              { x: center.x + TILE_HALF_WIDTH, y: center.y + height },
            ],
            shadeColor(sideColor(substrate, elevation, MAX_ELEVATION), 0.94),
          );
        }
      }

      if (y + 1 < grid.height) {
        const drop = elevation - elevationAt(grid, x, y + 1);
        if (drop > 0) {
          const height = drop * ELEVATION_STEP;
          fill(
            [
              { x: center.x - TILE_HALF_WIDTH, y: center.y },
              { x: center.x, y: center.y + TILE_HALF_HEIGHT },
              { x: center.x, y: center.y + TILE_HALF_HEIGHT + height },
              { x: center.x - TILE_HALF_WIDTH, y: center.y + height },
            ],
            sideColor(substrate, elevation, MAX_ELEVATION),
          );
          if (art.detail === 'rich' && drop >= 2) {
            paint.setColor(Skia.Color(shadeColor(sideColor(substrate, elevation, MAX_ELEVATION), 0.86)));
            paint.setStrokeWidth(0.8);
            paint.setStyle(PaintStyle.Stroke);
            canvas.drawLine(
              center.x - TILE_HALF_WIDTH,
              center.y + height * 0.55,
              center.x,
              center.y + TILE_HALF_HEIGHT + height * 0.55,
              paint,
            );
            paint.setStyle(PaintStyle.Fill);
            drawCalls += 1;
          }
        }
      }

      // Visible outer edges: right (+x) and front (+y) faces read as soil.
      if (x === grid.width - 1) {
        drawFoundation(center, 1);
      }
      if (y === grid.height - 1) {
        drawFoundation(center, -1);
      }

      fill(diamondPoints(center), baseColor);

      const water = waterAt(grid, x, y);
      if (water > 0) {
        fill(diamondPoints(center, 0.2), waterColor(water));
        if (art.detail !== 'simple') {
          const deep = Math.min(1, water / 255);
          const inner = diamondPoints(center, -TILE_HALF_WIDTH * 0.32 * (0.35 + deep * 0.65));
          fillAlpha(inner, DEEP_TINT, 0.1 + deep * 0.22);
          const foam = detailHash(x, y, 3);
          if (foam > 0.62) {
            fillAlpha(
              [
                { x: center.x - TILE_HALF_WIDTH * 0.4, y: center.y - 1 },
                { x: center.x, y: center.y - TILE_HALF_HEIGHT * 0.35 - 1 },
                { x: center.x + TILE_HALF_WIDTH * 0.4, y: center.y - 1 },
                { x: center.x, y: center.y + TILE_HALF_HEIGHT * 0.35 - 1 },
              ],
              SHORE_TINT,
              0.16,
            );
          }
        }
      } else if (art.detail !== 'simple' && elevation > 0) {
        // A restrained ground speckle keeps large flat areas from reading as
        // vector fills. Position and presence are coordinate-derived only.
        const speck = detailHash(x, y, 5);
        if (speck > 0.45) {
          paint.setColor(Skia.Color(shadeColor(baseColor, speck > 0.75 ? 1.08 : 0.93)));
          const offset = (speck - 0.5) * TILE_HALF_WIDTH * 0.7;
          canvas.drawOval(
            Skia.XYWHRect(center.x + offset - 1.2, center.y - 0.6, 2.4, 1.2),
            paint,
          );
          drawCalls += 1;
        }
      }

      // Plants draw after their tile and before nearer tiles, preserving the
      // painter's order that makes foreground vegetation overlap correctly.
      const entity = vegetation?.byTile.get(y * grid.width + x);
      if (entity) {
        drawCalls += drawPlant(canvas, paint, entity, center, art.contactShadows);
      }
    }
  }

  return {
    picture: recorder.finishRecordingAsPicture(),
    stats: { tiles: grid.width * grid.height, drawCalls },
  };
}

/**
 * Organisms are a separate, small picture. Terrain and vegetation are not
 * re-baked when an organism moves, eats or reproduces.
 */
export function buildOrganismPicture(
  grid: TerrainGrid,
  organisms: OrganismState | null,
  simulationTick = 0,
  options: { contactShadows?: boolean } = {},
): TerrainPictureResult {
  const bounds = worldContentBounds(grid.width, grid.height);
  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(
    Skia.XYWHRect(bounds.minX - 8, bounds.minY - 40, bounds.width + 16, bounds.height + 56),
  );
  const paint = Skia.Paint();
  let drawCalls = 0;

  // Painter's order by authoritative tile depth; dead carcasses stay until
  // the biology step removes them. Flying species draw last within a tile.
  const entities = organisms
    ? [...organisms.entities].sort(
        (left, right) =>
          left.x + left.y - (right.x + right.y) ||
          Number(left.dead) - Number(right.dead) ||
          Number(getOrganismSpecies(left.speciesId).habitat === 'flying') -
            Number(getOrganismSpecies(right.speciesId).habitat === 'flying') ||
          left.id - right.id,
      )
    : [];

  for (const entity of entities) {
    const current = tileCenterWorld(
      entity.x,
      entity.y,
      elevationAt(grid, entity.x, entity.y),
    );
    // Movement is authored at biological intervals; rendering interpolates the
    // six simulated ticks between the previous and current authoritative tiles.
    let center = current;
    if (
      (entity.x !== entity.prevX || entity.y !== entity.prevY) &&
      simulationTick > entity.lastMoveTick
    ) {
      const previous = tileCenterWorld(
        entity.prevX,
        entity.prevY,
        elevationAt(grid, entity.prevX, entity.prevY),
      );
      const progress = Math.min(1, (simulationTick - entity.lastMoveTick) / 6);
      center = {
        x: previous.x + (current.x - previous.x) * progress,
        y: previous.y + (current.y - previous.y) * progress,
      };
    }
    drawCalls += drawOrganism(
      canvas,
      paint,
      entity,
      center,
      simulationTick,
      options.contactShadows ?? true,
    );
  }

  return {
    picture: recorder.finishRecordingAsPicture(),
    stats: { tiles: entities.length, drawCalls },
  };
}

/** Outline of one tile top, used for selection feedback. */
export function buildTileOutlinePath(grid: TerrainGrid, x: number, y: number): SkPath {
  const center = tileCenterWorld(x, y, elevationAt(grid, x, y));
  return polygonPath(diamondPoints(center, 1));
}

/** Filled footprint of the brush, clipped to the world. */
export function buildBrushPath(
  grid: TerrainGrid,
  centerX: number,
  centerY: number,
  offsets: readonly (readonly [number, number])[],
): SkPath {
  const builder = Skia.PathBuilder.Make();
  for (const [dx, dy] of offsets) {
    const x = centerX + dx;
    const y = centerY + dy;
    if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) {
      continue;
    }
    const center = tileCenterWorld(x, y, elevationAt(grid, x, y));
    const points = diamondPoints(center, 1);
    const first = points[0];
    if (!first) {
      continue;
    }
    builder.moveTo(first.x, first.y);
    for (let index = 1; index < points.length; index += 1) {
      const point = points[index];
      if (point) {
        builder.lineTo(point.x, point.y);
      }
    }
    builder.close();
  }
  return builder.build();
}
