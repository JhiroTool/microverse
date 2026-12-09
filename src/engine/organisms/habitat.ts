import { indexOf, planeAt, substrateAt, waterAt } from '@/domain/terrain/grid';
import {
  organismCapacityFor,
  speciesCapacityFor,
} from '@/domain/organisms/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { OrganismSpeciesDefinition } from '@/domain/organisms/species';
import type { OrganismState } from '@/domain/organisms/types';

/**
 * Habitat rules.
 *
 * Placement is intentionally separate from survival: a tile may accept an
 * organism now and still become unsuitable later through drought, flooding or
 * terrain editing.
 */

export type HabitatBlockReason =
  | 'out_of_bounds'
  | 'incompatible'
  | 'occupied'
  | 'population_limit'
  | 'species_limit';

export const HABITAT_BLOCK_MESSAGES: Record<HabitatBlockReason, string> = {
  out_of_bounds: 'That tile is outside this world.',
  incompatible: 'This organism cannot live on that terrain.',
  occupied: 'That tile is already fully occupied by organisms.',
  population_limit: 'This world has reached its supported organism limit.',
  species_limit: 'This species has reached its local capacity.',
};

export function isLandHabitat(
  species: OrganismSpeciesDefinition,
  grid: TerrainGrid,
  index: number,
): boolean {
  const substrate = grid.substrate[index] ?? 0;
  const water = grid.water[index] ?? 0;
  return species.compatibleSubstrates.includes(substrate) && water <= species.maxWaterDepth;
}

export function isWaterHabitat(
  species: OrganismSpeciesDefinition,
  grid: TerrainGrid,
  index: number,
): boolean {
  const water = grid.water[index] ?? 0;
  return water >= species.minWaterDepth;
}

/** Whether an organism can occupy this tile as its authoritative position. */
export function isHabitatCompatible(
  species: OrganismSpeciesDefinition,
  grid: TerrainGrid,
  x: number,
  y: number,
): boolean {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) {
    return false;
  }
  const index = y * grid.width + x;
  const water = grid.water[index] ?? 0;
  const moisture = grid.moisture[index] ?? 0;

  if (species.habitat === 'aquatic') {
    return isWaterHabitat(species, grid, index);
  }
  if (species.habitat === 'flying') {
    return isLandHabitat(species, grid, index);
  }
  if (species.habitat === 'amphibious') {
    return (
      (isLandHabitat(species, grid, index) && water <= 40) ||
      (water >= species.minWaterDepth && water <= species.maxWaterDepth)
    );
  }
  return (
    isLandHabitat(species, grid, index) &&
    water <= species.maxWaterDepth &&
    moisture >= species.moistureRange.min
  );
}

/** Flying organisms may cross any in-bounds tile; other habitats use occupancy rules. */
export function canMoveThrough(
  species: OrganismSpeciesDefinition,
  grid: TerrainGrid,
  fromX: number,
  fromY: number,
  x: number,
  y: number,
): boolean {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) {
    return false;
  }
  if (species.habitat === 'flying') {
    return true;
  }
  if (!isHabitatCompatible(species, grid, x, y)) {
    return false;
  }
  if (species.habitat === 'aquatic') {
    return true;
  }
  const fromElevation = grid.elevation[fromY * grid.width + fromX] ?? 0;
  const toElevation = grid.elevation[y * grid.width + x] ?? 0;
  return Math.abs(fromElevation - toElevation) <= 1;
}

export function placementBlockReason(
  state: OrganismState,
  grid: TerrainGrid,
  species: OrganismSpeciesDefinition,
  x: number,
  y: number,
): HabitatBlockReason | null {
  if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
    return 'out_of_bounds';
  }
  if (state.stats.living >= organismCapacityFor(state.width, state.height)) {
    return 'population_limit';
  }
  if (
    (state.stats.populationBySpecies[species.id] ?? 0) >=
    speciesCapacityFor(state.width, state.height)
  ) {
    return 'species_limit';
  }
  if (!isHabitatCompatible(species, grid, x, y)) {
    return 'incompatible';
  }
  const index = indexOf(grid, x, y);
  if ((state.byTile.get(index)?.length ?? 0) >= 3) {
    return 'occupied';
  }
  return null;
}

export type OrganismSuitabilityReason =
  | 'water'
  | 'flooding'
  | 'heat'
  | 'cold'
  | 'habitat'
  | 'depth';

export interface OrganismSuitability {
  moisture: number;
  temperature: number;
  habitat: number;
  limiting: number;
  reasons: OrganismSuitabilityReason[];
  flooded: boolean;
}

function rangeFactor(
  value: number,
  range: { min: number; max: number },
  preferred: { min: number; max: number },
): number {
  if (value < range.min || value > range.max) {
    return 0;
  }
  if (value >= preferred.min && value <= preferred.max) {
    return 1;
  }
  if (value < preferred.min) {
    const span = preferred.min - range.min;
    return span <= 0 ? 1 : Math.max(0, Math.min(1, (value - range.min) / span));
  }
  const span = range.max - preferred.max;
  return span <= 0 ? 1 : Math.max(0, Math.min(1, (range.max - value) / span));
}

export function evaluateOrganismHabitat(
  species: OrganismSpeciesDefinition,
  grid: TerrainGrid,
  x: number,
  y: number,
  temperature: number,
): OrganismSuitability {
  const index = y * grid.width + x;
  const water = planeAt(grid.water, index);
  const moisture = planeAt(grid.moisture, index);
  const reasons: OrganismSuitabilityReason[] = [];
  let moistureFactor: number;
  let flooded = false;

  if (species.habitat === 'aquatic') {
    moistureFactor = water >= species.minWaterDepth ? Math.min(1, water / 140) : 0;
    if (moistureFactor < 0.35) {
      reasons.push('depth');
    }
  } else if (species.habitat === 'amphibious') {
    const wetFactor =
      water >= species.minWaterDepth
        ? Math.max(0.55, Math.min(1, water / 100))
        : 0;
    const landFactor = rangeFactor(moisture, species.moistureRange, species.preferredMoisture);
    moistureFactor = Math.max(wetFactor, landFactor);
    if (water > species.maxWaterDepth) {
      flooded = true;
    }
  } else {
    moistureFactor = rangeFactor(moisture, species.moistureRange, species.preferredMoisture);
    if (species.habitat !== 'flying' && water > species.maxWaterDepth) {
      flooded = true;
    }
  }
  if (moistureFactor < 0.35) {
    reasons.push('water');
  }
  if (flooded) {
    reasons.push('flooding');
  }

  const temperatureFactor = rangeFactor(
    temperature,
    species.temperatureRange,
    {
      min: species.temperatureRange.min + 2,
      max: species.temperatureRange.max - 2,
    },
  );
  if (temperatureFactor < 0.35) {
    reasons.push(temperature < 0 || temperature < species.temperatureRange.min ? 'cold' : 'heat');
  }

  const habitatFactor = isHabitatCompatible(species, grid, x, y) ? 1 : 0;
  if (habitatFactor === 0) {
    reasons.push('habitat');
  }

  return {
    moisture: moistureFactor,
    temperature: temperatureFactor,
    habitat: habitatFactor,
    limiting: Math.min(moistureFactor, temperatureFactor, habitatFactor),
    reasons,
    flooded,
  };
}

export function isWaterTileNearby(
  grid: TerrainGrid,
  x: number,
  y: number,
  radius: number,
): boolean {
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const tx = x + dx;
      const ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) {
        continue;
      }
      if (waterAt(grid, tx, ty) > 0) {
        return true;
      }
    }
  }
  return false;
}

export function substrateAtPoint(grid: TerrainGrid, x: number, y: number): number {
  return substrateAt(grid, x, y);
}
