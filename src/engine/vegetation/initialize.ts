import { getSpecies, SPECIES_LIST, type SpeciesDefinition } from '@/domain/vegetation/species';
import { getBiome, isBiomeId } from '@/domain/biomes';
import { biomassFor, stageForGrowth } from '@/domain/vegetation/lifecycle';
import {
  VEGETATION_RULES_VERSION,
  VEGETATION_SCHEMA_VERSION,
  createEmptyVegetation,
  refreshVegetationDerived,
  type VegetationEntity,
  type VegetationSpeciesId,
  type VegetationState,
} from '@/domain/vegetation/types';
import { assertValidVegetation } from '@/domain/vegetation/validation';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';

import { nextRandom, randomInt } from './rng';
import { rebuildShade } from './shade';

/**
 * Initial vegetation generation.
 *
 * Deterministic from the world seed (a documented derived stream) and the
 * saved vegetation-density setting. Compatible terrain and vegetation
 * potential constrain the population; zero density yields an initialized empty
 * world. Existing terrain is never modified.
 */

export interface InitialVegetationInput {
  grid: TerrainGrid;
  simulation: WorldSimulation;
  densityPercent: number;
  seed: number;
}

function compatibleSpeciesForTile(
  grid: TerrainGrid,
  index: number,
  allowed: ReadonlySet<string> | null,
): SpeciesDefinition[] {
  const substrate = grid.substrate[index] ?? 0;
  const water = grid.water[index] ?? 0;
  return SPECIES_LIST.filter((species) => {
    if (allowed && !allowed.has(species.id)) {
      return false;
    }
    if (!species.compatibleSubstrates.includes(substrate)) {
      return false;
    }
    return species.aquatic ? water >= species.minWaterDepth : water <= 40;
  });
}

function pickSpecies(
  state: VegetationState,
  candidates: readonly SpeciesDefinition[],
  index: number,
  grid: TerrainGrid,
): SpeciesDefinition | null {
  if (candidates.length === 0) {
    return null;
  }
  const water = grid.water[index] ?? 0;
  const moisture = grid.moisture[index] ?? 0;

  const weighted: SpeciesDefinition[] = [];
  for (const species of candidates) {
    let weight = 1;
    if (species.aquatic) {
      weight = water >= species.minWaterDepth ? 3 : 0;
    } else if (moisture >= species.preferredMoisture.min && moisture <= species.preferredMoisture.max) {
      weight = 3;
    } else if (moisture >= species.moistureRange.min) {
      weight = 1;
    } else {
      weight = 0.2;
    }
    if (species.id === 'deciduous_tree') {
      weight *= 0.6;
    }
    const repeats = Math.max(0, Math.round(weight));
    for (let count = 0; count < repeats; count += 1) {
      weighted.push(species);
    }
  }
  if (weighted.length === 0) {
    return null;
  }
  return weighted[randomInt(state, weighted.length)] ?? null;
}

function initialGrowth(state: VegetationState): number {
  const roll = nextRandom(state);
  if (roll < 0.15) {
    return 0.02;
  }
  if (roll < 0.4) {
    return 0.08 + nextRandom(state) * 0.15;
  }
  if (roll < 0.7) {
    return 0.3 + nextRandom(state) * 0.3;
  }
  return 0.75 + nextRandom(state) * 0.2;
}

export function createInitialVegetation(input: InitialVegetationInput): VegetationState {
  const { grid, simulation, densityPercent, seed } = input;
  const state = createEmptyVegetation(
    grid.width,
    grid.height,
    (seed ^ 0x9e3779b9) >>> 0,
  );
  state.initialized = true;
  state.schemaVersion = VEGETATION_SCHEMA_VERSION;
  state.rulesVersion = VEGETATION_RULES_VERSION;
  state.revision = 1;

  // Available nutrients start as a fraction of the stored fertility, which
  // keeps Phase 02/03 fertility meaning intact. This also applies to an
  // intentionally empty (zero-density) world.
  for (let index = 0; index < state.nutrients.length; index += 1) {
    state.nutrients[index] = Math.round((grid.fertility[index] ?? 0) * 0.8);
  }

  const biomeId = isBiomeId(simulation.biomeId ?? '')
    ? (simulation.biomeId as Parameters<typeof getBiome>[0])
    : 'temperate_forest';
  const allowed = new Set(getBiome(biomeId).environment.compatibleVegetation);
  const density = Math.max(0, Math.min(100, densityPercent));
  if (density <= 0) {
    refreshVegetationDerived(state);
    assertValidVegetation(state);
    return state;
  }

  // Candidate tiles: compatible, unoccupied, with some vegetation potential.
  const candidates: { x: number; y: number; index: number }[] = [];
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = y * grid.width + x;
      const potential = grid.vegetation[index] ?? 0;
      const species = compatibleSpeciesForTile(grid, index, allowed);
      // Sparse, dry biomes legitimately produce low potential values; the
      // density target (not this floor) controls how many are used.
      if (potential > 4 && species.length > 0) {
        candidates.push({ x, y, index });
      }
    }
  }

  const target = Math.min(
    candidates.length,
    Math.round((candidates.length * density) / 100 * 0.7),
  );

  // Deterministic partial Fisher–Yates: pick target tiles without a full sort.
  let created = 0;
  for (let cursor = 0; cursor < candidates.length && created < target; cursor += 1) {
    const pick = cursor + randomInt(state, candidates.length - cursor);
    const chosen = candidates[pick];
    const swap = candidates[cursor];
    if (!chosen || !swap) {
      continue;
    }
    candidates[pick] = swap;
    candidates[cursor] = chosen;

    const speciesCandidates = compatibleSpeciesForTile(grid, chosen.index, allowed);
    const species = pickSpecies(state, speciesCandidates, chosen.index, grid);
    if (!species) {
      continue;
    }
    const growth = initialGrowth(state);
    const ageTicks = Math.round(species.maxLifespanTicks * (0.05 + growth * 0.25));
    const stage = stageForGrowth(growth, ageTicks, species);
    const entity: VegetationEntity = {
      id: state.nextEntityId,
      speciesId: species.id as VegetationSpeciesId,
      x: chosen.x,
      y: chosen.y,
      birthTick: simulation.tick,
      ageTicks,
      stage,
      growth,
      health: 0.7 + nextRandom(state) * 0.3,
      biomass: biomassFor(species, growth),
      reproCooldownTicks: 0,
      stressTicks: 0,
      lastReproTick: null,
      pollinated: false,
      dead: false,
    };
    state.nextEntityId += 1;
    state.entities.push(entity);
    state.byTile.set(chosen.index, entity);
    created += 1;
  }

  refreshVegetationDerived(state);
  rebuildShade(state);
  assertValidVegetation(state);
  return state;
}

/** Used by tests and tools that need a plant with a specific stage. */
export function makeSeedEntity(
  state: VegetationState,
  speciesId: VegetationSpeciesId,
  x: number,
  y: number,
  tick: number,
): VegetationEntity {
  const species = getSpecies(speciesId);
  return {
    id: state.nextEntityId,
    speciesId,
    x,
    y,
    birthTick: tick,
    ageTicks: 0,
    stage: 'seed',
    growth: 0.02,
    health: 0.9,
    biomass: biomassFor(species, 0.02),
    reproCooldownTicks: 0,
    stressTicks: 0,
    lastReproTick: null,
    pollinated: false,
    dead: false,
  };
}
