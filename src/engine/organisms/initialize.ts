import { getSpecies as getVegetationSpecies } from '@/domain/vegetation/species';
import { isReproductiveStage } from '@/domain/vegetation/lifecycle';
import type { VegetationState } from '@/domain/vegetation/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { getOrganismSpecies, ORGANISM_SPECIES_LIST } from '@/domain/organisms/species';
import { getBiome, isBiomeId } from '@/domain/biomes';
import {
  createEmptyOrganisms,
  type OrganismSpeciesId,
  type OrganismState,
} from '@/domain/organisms/types';
import { applyOrganismCommand } from '@/engine/organisms/commands';
import { placementBlockReason } from '@/engine/organisms/habitat';
import { nextRandom } from '@/engine/vegetation/rng';

/**
 * Optional starting biodiversity.
 *
 * Existing worlds are migrated without organisms. New worlds may opt into one of
 * these presets, and the same seed always places the same species on the same
 * compatible tiles. A species is never seeded without a food source it can use.
 */
export type InitialBiodiversity = 'none' | 'low' | 'balanced';

const PRESET_COUNTS: Record<Exclude<InitialBiodiversity, 'none'>, number> = {
  low: 2,
  balanced: 4,
};

export interface InitialOrganismsInput {
  grid: TerrainGrid;
  vegetation: VegetationState;
  simulation: WorldSimulation;
  diversity: InitialBiodiversity;
  seed: number;
}

export interface InitialOrganismsResult {
  organisms: OrganismState;
  vegetation: VegetationState;
}

function hasFood(
  speciesId: OrganismSpeciesId,
  grid: TerrainGrid,
  vegetation: VegetationState,
  organisms: OrganismState,
  x: number,
  y: number,
): boolean {
  const species = getOrganismSpecies(speciesId);
  const index = y * grid.width + x;
  const plant = vegetation.byTile.get(index);
  const livingPlant = plant && !plant.dead ? plant : null;

  if (
    species.foods.vegetation.length > 0 &&
    (!livingPlant ||
      !species.foods.vegetation.includes(livingPlant.speciesId) ||
      !getVegetationSpecies(livingPlant.speciesId))
  ) {
    return false;
  }
  if (species.foods.nectar) {
    if (!livingPlant || !isReproductiveStage(livingPlant.stage)) {
      return false;
    }
  }
  if (species.foods.organic && (vegetation.organicMatter[index] ?? 0) <= 0.1) {
    if (!livingPlant || !getVegetationSpecies(livingPlant.speciesId)) {
      return false;
    }
  }
  if (species.foods.aquaticFood && (organisms.aquaticFood[index] ?? 0) <= 0) {
    return false;
  }
  if (species.foods.prey.length > 0) {
    const prey = organisms.entities.some(
      (entity) =>
        !entity.dead &&
        entity.x === x &&
        entity.y === y &&
        species.foods.prey.includes(entity.speciesId),
    );
    if (!prey) {
      return false;
    }
  }
  return true;
}

export function createInitialOrganisms(
  input: InitialOrganismsInput,
): InitialOrganismsResult {
  let state = createEmptyOrganisms(
    input.grid.width,
    input.grid.height,
    input.seed,
  );
  let vegetation = input.vegetation;
  state.initialized = true;
  state.revision = 1;

  if (input.diversity === 'none') {
    return { organisms: state, vegetation };
  }

  const target = PRESET_COUNTS[input.diversity];
  const tileCount = input.grid.width * input.grid.height;

  const biomeId = isBiomeId(input.simulation.biomeId ?? '')
    ? (input.simulation.biomeId as Parameters<typeof getBiome>[0])
    : 'temperate_forest';
  const allowed = new Set(getBiome(biomeId).environment.compatibleOrganisms);
  for (const definition of ORGANISM_SPECIES_LIST.filter((species) => allowed.has(species.id))) {
    let placed = 0;
    const start = Math.floor(nextRandom(state) * tileCount);
    for (let offset = 0; offset < tileCount && placed < target; offset += 1) {
      const index = (start + offset) % tileCount;
      const x = index % input.grid.width;
      const y = Math.floor(index / input.grid.width);
      if (placementBlockReason(state, input.grid, definition, x, y) !== null) {
        continue;
      }
      if (!hasFood(definition.id, input.grid, vegetation, state, x, y)) {
        continue;
      }
      const result = applyOrganismCommand(
        state,
        vegetation,
        input.grid,
        input.simulation,
        { type: 'Introduce', speciesId: definition.id, x, y },
      );
      if (result.ok) {
        state = result.state;
        vegetation = result.vegetation;
        placed += 1;
      }
    }
  }

  return { organisms: state, vegetation };
}


