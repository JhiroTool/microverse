import type { SpeciesDefinition } from '@/domain/vegetation/species';
import { maxPopulationFor, type VegetationState } from '@/domain/vegetation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { TerrainType } from '@/domain/terrain/types';

/**
 * Placement eligibility.
 *
 * Separate from survival: a plant may be placed where it can survive initially
 * but later become stressed (for example, after flooding or drought). Placement
 * rejects out-of-bounds tiles, incompatible substrates, deep water for
 * terrestrial species, occupied tiles and the population limit.
 */

export type PlantBlockReason =
  | 'out_of_bounds'
  | 'occupied'
  | 'incompatible'
  | 'population_limit';

export const PLANT_BLOCK_MESSAGES: Record<PlantBlockReason, string> = {
  out_of_bounds: 'That tile is outside this world.',
  occupied: 'That tile already has a living plant.',
  incompatible: 'This species cannot be planted on that terrain.',
  population_limit: 'This world has reached its supported vegetation limit.',
};

const TERRESTRIAL_PLANTING_WATER_MAX = 60;

export function placementBlockReason(
  state: VegetationState,
  grid: TerrainGrid,
  species: SpeciesDefinition,
  x: number,
  y: number,
): PlantBlockReason | null {
  if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
    return 'out_of_bounds';
  }
  const index = y * state.width + x;
  if (state.byTile.has(index)) {
    return 'occupied';
  }
  if (state.byTile.size >= maxPopulationFor(state.width, state.height)) {
    return 'population_limit';
  }

  const substrate = grid.substrate[index] ?? TerrainType.Grass;
  if (!species.compatibleSubstrates.includes(substrate)) {
    return 'incompatible';
  }
  const water = grid.water[index] ?? 0;
  if (species.aquatic) {
    if (water < species.minWaterDepth) {
      return 'incompatible';
    }
  } else if (water > TERRESTRIAL_PLANTING_WATER_MAX) {
    return 'incompatible';
  }
  return null;
}
