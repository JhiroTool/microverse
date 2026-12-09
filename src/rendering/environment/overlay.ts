import { Skia, type SkPicture } from '@shopify/react-native-skia';

import { MAX_ELEVATION } from '@/domain/terrain/constants';
import { elevationAt, indexOf, planeAt, waterAt } from '@/domain/terrain/grid';
import { mixColor } from '@/domain/terrain/palette';
import type { TerrainGrid } from '@/domain/terrain/types';
import { getSpecies } from '@/domain/vegetation/species';
import { entityAtTile, type VegetationState } from '@/domain/vegetation/types';
import { getOrganismSpecies } from '@/domain/organisms/species';
import type {
  OrganismSpeciesId,
  OrganismState,
} from '@/domain/organisms/types';
import { isHabitatCompatible } from '@/engine/organisms/habitat';

import { diamondPoints, tileCenterWorld, worldContentBounds } from '../isometric/projection';

/**
 * Observation overlays.
 *
 * Each overlay is baked into its own Skia picture drawn above the terrain; the
 * terrain picture and the stored planes are never modified. Rebuilt only when
 * the overlay is active and its source values changed.
 */

export type TerrainOverlayId =
  | 'normal'
  | 'moisture'
  | 'elevation'
  | 'water'
  | 'vegetation'
  | 'health'
  | 'nutrients'
  | 'shade'
  | 'organisms'
  | 'habitat'
  | 'food'
  | 'organic'
  | 'population';

export const TERRAIN_OVERLAYS: readonly { id: TerrainOverlayId; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'moisture', label: 'Moisture' },
  { id: 'elevation', label: 'Elevation' },
  { id: 'water', label: 'Water' },
  { id: 'vegetation', label: 'Plants' },
  { id: 'health', label: 'Health' },
  { id: 'nutrients', label: 'Nutrients' },
  { id: 'shade', label: 'Shade' },
  { id: 'organisms', label: 'Organisms' },
  { id: 'habitat', label: 'Habitat' },
  { id: 'food', label: 'Food' },
  { id: 'organic', label: 'Organic matter' },
  { id: 'population', label: 'Population' },
];

const MOISTURE_DRY = '#B08A5E';
const MOISTURE_WET = '#2E6E8E';
const ELEVATION_LOW = '#2C4636';
const ELEVATION_HIGH = '#E6DCC0';
const WATER_SHALLOW = '#86BAC3';
const WATER_DEEP = '#1F4E63';
const HEALTH_LOW = '#B65A46';
const HEALTH_HIGH = '#6FA36A';
const NUTRIENT_LOW = '#8A6A45';
const NUTRIENT_HIGH = '#769158';
const HABITAT_OK = '#5F8F68';
const HABITAT_UNSUITABLE = '#8C5A4A';
const FOOD_NECTAR = '#D9B44A';
const FOOD_ORGANIC = '#8A6040';
const FOOD_AQUATIC = '#4E8FA3';
const POPULATION_LOW = '#6E8E6A';
const POPULATION_HIGH = '#C46B4A';

/** Samples a representative legend colour for an overlay value. */
export function overlayColorAt(
  grid: TerrainGrid,
  overlay: TerrainOverlayId,
  x: number,
  y: number,
  vegetation: VegetationState | null = null,
  organisms: OrganismState | null = null,
  organismSpecies: OrganismSpeciesId | null = null,
): string | null {
  if (overlay === 'normal') {
    return null;
  }

  if (overlay === 'organisms' || overlay === 'population') {
    const tileOrganisms = organisms?.byTile.get(y * grid.width + x) ?? [];
    if (tileOrganisms.length === 0) {
      return null;
    }
    if (overlay === 'population') {
      return mixColor(POPULATION_LOW, POPULATION_HIGH, tileOrganisms.length / 3);
    }
    return getOrganismSpecies(tileOrganisms[0]?.speciesId ?? 'earthworm').visual.color;
  }

  if (overlay === 'habitat' && organismSpecies) {
    return isHabitatCompatible(getOrganismSpecies(organismSpecies), grid, x, y)
      ? HABITAT_OK
      : HABITAT_UNSUITABLE;
  }

  if (overlay === 'food') {
    if ((organisms?.nectar[y * grid.width + x] ?? 0) > 0) {
      return FOOD_NECTAR;
    }
    if ((organisms?.aquaticFood[y * grid.width + x] ?? 0) > 0) {
      return FOOD_AQUATIC;
    }
    const organic = vegetation?.organicMatter[y * grid.width + x] ?? 0;
    return organic > 0.1 ? FOOD_ORGANIC : null;
  }

  if (overlay === 'organic') {
    const organic = vegetation?.organicMatter[y * grid.width + x] ?? 0;
    return organic <= 0.1 ? null : mixColor(FOOD_ORGANIC, NUTRIENT_HIGH, Math.min(1, organic / 80));
  }
  if (overlay === 'vegetation') {
    const entity = vegetation ? entityAtTile(vegetation, x, y) : null;
    if (!entity) {
      return null;
    }
    return entity.dead ? '#7A6547' : getSpecies(entity.speciesId).visual.color;
  }
  if (overlay === 'health') {
    const entity = vegetation ? entityAtTile(vegetation, x, y) : null;
    if (!entity) {
      return null;
    }
    return entity.dead ? HEALTH_LOW : mixColor(HEALTH_LOW, HEALTH_HIGH, entity.health);
  }
  if (overlay === 'nutrients' || overlay === 'shade') {
    if (!vegetation) {
      return null;
    }
    const index = y * vegetation.width + x;
    if (overlay === 'nutrients') {
      return mixColor(NUTRIENT_LOW, NUTRIENT_HIGH, (vegetation.nutrients[index] ?? 0) / 255);
    }
    const shade = (vegetation.shade[index] ?? 0) / 255;
    return shade <= 0.01 ? null : mixColor('#E7DCA8', '#2C3B4E', shade);
  }
  if (overlay === 'moisture') {
    const moisture = planeAt(grid.moisture, indexOf(grid, x, y));
    return mixColor(MOISTURE_DRY, MOISTURE_WET, moisture / 255);
  }
  if (overlay === 'elevation') {
    const elevation = elevationAt(grid, x, y);
    return mixColor(ELEVATION_LOW, ELEVATION_HIGH, elevation / MAX_ELEVATION);
  }
  const water = waterAt(grid, x, y);
  return water > 0 ? mixColor(WATER_SHALLOW, WATER_DEEP, water / 255) : null;
}

export function buildOverlayPicture(
  grid: TerrainGrid,
  overlay: TerrainOverlayId,
  vegetation: VegetationState | null = null,
  organisms: OrganismState | null = null,
  organismSpecies: OrganismSpeciesId | null = null,
): SkPicture | null {
  if (overlay === 'normal') {
    return null;
  }

  const bounds = worldContentBounds(grid.width, grid.height);
  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(
    Skia.XYWHRect(bounds.minX - 8, bounds.minY - 8, bounds.width + 16, bounds.height + 16),
  );
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setAlphaf(0.62);

  const maxDepth = grid.width + grid.height - 2;
  for (let depth = 0; depth <= maxDepth; depth += 1) {
    const startX = Math.max(0, depth - (grid.height - 1));
    const endX = Math.min(grid.width - 1, depth);
    for (let x = startX; x <= endX; x += 1) {
      const y = depth - x;
      const color = overlayColorAt(
        grid,
        overlay,
        x,
        y,
        vegetation,
        organisms,
        organismSpecies,
      );
      if (!color) {
        continue;
      }
      paint.setColor(Skia.Color(color));
      const center = tileCenterWorld(x, y, elevationAt(grid, x, y));
      canvas.drawPath(Skia.Path.Polygon(diamondPoints(center, 1), true), paint);
    }
  }

  return recorder.finishRecordingAsPicture();
}
