import type { OrganismState } from '@/domain/organisms/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { VegetationState } from '@/domain/vegetation/types';
import type { RegionSelection } from '@/domain/editing/types';

/**
 * Region selection is presentation state, never saved as ecological state.
 * All calculations use a normalized inclusive rectangle clipped to the world.
 */

export interface NormalizedRegion {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface RegionStats {
  tiles: number;
  substrateCounts: Record<number, number>;
  elevationMin: number;
  elevationMax: number;
  averageMoisture: number;
  averageNutrients: number;
  waterTiles: number;
  waterCoverage: number;
  livingPlants: number;
  deadPlants: number;
  livingOrganisms: number;
  plantSpecies: number;
  organismSpecies: number;
}

export function normalizeRegion(
  region: RegionSelection,
  width: number,
  height: number,
): NormalizedRegion | null {
  const values = [region.start.x, region.start.y, region.end.x, region.end.y];
  if (!values.every((value) => Number.isInteger(value))) {
    return null;
  }
  const minX = Math.max(0, Math.min(region.start.x, region.end.x));
  const maxX = Math.min(width - 1, Math.max(region.start.x, region.end.x));
  const minY = Math.max(0, Math.min(region.start.y, region.end.y));
  const maxY = Math.min(height - 1, Math.max(region.start.y, region.end.y));
  if (minX > maxX || minY > maxY) {
    return null;
  }
  return { minX, minY, maxX, maxY };
}

export function regionTiles(
  region: RegionSelection,
  width: number,
  height: number,
): { x: number; y: number; index: number }[] {
  const normalized = normalizeRegion(region, width, height);
  if (!normalized) {
    return [];
  }
  const tiles: { x: number; y: number; index: number }[] = [];
  for (let y = normalized.minY; y <= normalized.maxY; y += 1) {
    for (let x = normalized.minX; x <= normalized.maxX; x += 1) {
      tiles.push({ x, y, index: y * width + x });
    }
  }
  return tiles;
}

export function singleTileRegion(x: number, y: number): RegionSelection {
  return { start: { x, y }, end: { x, y } };
}

export function regionStats(
  region: RegionSelection,
  grid: TerrainGrid,
  vegetation: VegetationState | null,
  organisms: OrganismState | null,
): RegionStats {
  const tiles = regionTiles(region, grid.width, grid.height);
  const substrateCounts: Record<number, number> = {};
  const plantSpecies = new Set<string>();
  const organismSpecies = new Set<string>();
  let elevationMin = Number.MAX_SAFE_INTEGER;
  let elevationMax = 0;
  let moistureTotal = 0;
  let nutrientTotal = 0;
  let waterTiles = 0;
  let livingPlants = 0;
  let deadPlants = 0;
  let livingOrganisms = 0;
  const deadPlantsByTile = new Map<number, number>();
  for (const entity of vegetation?.entities ?? []) {
    if (!entity.dead) {
      continue;
    }
    const index = entity.y * grid.width + entity.x;
    deadPlantsByTile.set(index, (deadPlantsByTile.get(index) ?? 0) + 1);
  }

  for (const tile of tiles) {
    const substrate = grid.substrate[tile.index] ?? 0;
    substrateCounts[substrate] = (substrateCounts[substrate] ?? 0) + 1;
    const elevation = grid.elevation[tile.index] ?? 0;
    elevationMin = Math.min(elevationMin, elevation);
    elevationMax = Math.max(elevationMax, elevation);
    moistureTotal += grid.moisture[tile.index] ?? 0;
    nutrientTotal += vegetation?.nutrients[tile.index] ?? 0;
    if ((grid.water[tile.index] ?? 0) > 0) {
      waterTiles += 1;
    }
    if (vegetation) {
      const plant = vegetation.byTile.get(tile.index);
      if (plant) {
        livingPlants += 1;
        plantSpecies.add(plant.speciesId);
      }
      deadPlants += deadPlantsByTile.get(tile.index) ?? 0;
    }
    for (const entity of organisms?.byTile.get(tile.index) ?? []) {
      livingOrganisms += 1;
      organismSpecies.add(entity.speciesId);
    }
  }

  return {
    tiles: tiles.length,
    substrateCounts,
    elevationMin: tiles.length === 0 ? 0 : elevationMin,
    elevationMax,
    averageMoisture: tiles.length === 0 ? 0 : moistureTotal / tiles.length,
    averageNutrients: tiles.length === 0 ? 0 : nutrientTotal / tiles.length,
    waterTiles,
    waterCoverage: tiles.length === 0 ? 0 : waterTiles / tiles.length,
    livingPlants,
    deadPlants,
    livingOrganisms,
    plantSpecies: plantSpecies.size,
    organismSpecies: organismSpecies.size,
  };
}
