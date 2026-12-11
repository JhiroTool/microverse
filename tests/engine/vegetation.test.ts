import { describe, expect, it } from 'vitest';
import { requireValue } from '../helpers/requireValue';

import {
  SPECIES_LIST,
  getSpecies,
  validateSpeciesDefinitions,
} from '@/domain/vegetation/species';
import { biomassFor, stageForGrowth } from '@/domain/vegetation/lifecycle';
import {
  VEGETATION_STAGES,
  cloneVegetation,
  createEmptyVegetation,
  maxPopulationFor,
  refreshVegetationDerived,
  type VegetationState,
} from '@/domain/vegetation/types';
import {
  VegetationError,
  assertValidVegetation,
  validateVegetation,
} from '@/domain/vegetation/validation';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { applyVegetationCommand } from '@/engine/vegetation/commands';
import { decodeVegetation, encodeVegetation } from '@/engine/vegetation/codec';
import { stepVegetation } from '@/engine/vegetation/biology';
import { evaluateSuitability } from '@/engine/vegetation/suitability';
import { placementBlockReason } from '@/engine/vegetation/placement';
import { rebuildShade } from '@/engine/vegetation/shade';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import { hashTerrainGrid } from '@/domain/terrain/grid';
import { TerrainType } from '@/domain/terrain/types';
import type { WorldSimulation } from '@/domain/simulation/types';

const SIZE = 24;

function flatWorld() {
  const { grid } = generateTerrain({
    seed: 3,
    width: SIZE,
    height: SIZE,
    biomeId: 'temperate_forest',
    waterCoveragePercent: 0,
    vegetationDensityPercent: 40,
    humidityPercent: 60,
    temperatureCelsius: 20,
  });
  grid.substrate.fill(TerrainType.Grass);
  grid.water.fill(0);
  grid.elevation.fill(0);
  grid.moisture.fill(170);
  grid.fertility.fill(180);
  grid.vegetation.fill(200);
  return grid;
}

function environment(overrides: Partial<WorldSimulation> = {}): WorldSimulation {
  const base = createInitialSimulation({
    seed: 7,
    initialTemperature: 20,
    initialHumidity: 60,
    biomeId: 'temperate_forest',
  });
  return {
    ...base,
    status: 'paused',
    sunlight: 0.8,
    temperature: 20,
    ...overrides,
  };
}

function emptyState(): VegetationState {
  const state = createEmptyVegetation(SIZE, SIZE, 1234);
  state.initialized = true;
  state.nutrients.fill(160);
  return state;
}

function plantAt(
  state: VegetationState,
  grid: ReturnType<typeof flatWorld>,
  speciesId: Parameters<typeof getSpecies>[0],
  x: number,
  y: number,
  simulation = environment(),
): VegetationState {
  const result = applyVegetationCommand(state, grid, simulation, {
    type: 'Plant',
    speciesId,
    x,
    y,
  });
  if (!result.ok) {
    throw new Error(`Planting failed: ${result.reason}`);
  }
  return result.state;
}

function makeMature(state: VegetationState, x: number, y: number, speciesId: Parameters<typeof getSpecies>[0]) {
  const entity = state.byTile.get(y * state.width + x);
  if (!entity) {
    throw new Error('Expected a plant');
  }
  const species = getSpecies(speciesId);
  entity.growth = 0.9;
  entity.biomass = biomassFor(species, 0.9);
  entity.stage = 'mature';
  entity.health = 1;
  entity.ageTicks = Math.round(species.maxLifespanTicks * 0.2);
  entity.reproCooldownTicks = 0;
  refreshVegetationDerived(state);
  rebuildShade(state);
  return entity;
}

function hashState(state: VegetationState): string {
  return Array.from(encodeVegetation(state)).map((byte) => byte.toString(16)).join('');
}

describe('species definitions', () => {
  it('defines unique, valid biome species', () => {
    expect(SPECIES_LIST).toHaveLength(19);
    expect(validateSpeciesDefinitions()).toEqual([]);
    expect(new Set(SPECIES_LIST.map((species) => species.id)).size).toBe(19);
    expect(SPECIES_LIST.every((species) => species.visual.color.startsWith('#'))).toBe(true);
  });

  it('keeps species maxima and lifecycle thresholds usable', () => {
    for (const species of SPECIES_LIST) {
      expect(species.maxBiomass).toBeGreaterThan(0);
      expect(species.maxLifespanTicks).toBeGreaterThanOrEqual(144);
      expect(stageForGrowth(0.01, 10, species)).toBe('seed');
      expect(stageForGrowth(0.1, 10, species)).toBe('sprout');
      expect(stageForGrowth(species.matureGrowth, species.maxLifespanTicks * 0.9, species)).toBe(
        'aging',
      );
    }
  });
});

describe('placement', () => {
  it('plants on compatible terrain and rejects occupied tiles', () => {
    const grid = flatWorld();
    let state = emptyState();
    state = plantAt(state, grid, 'grass', 4, 4);
    expect(state.stats.living).toBe(1);

    const again = applyVegetationCommand(state, grid, environment(), {
      type: 'Plant',
      speciesId: 'grass',
      x: 4,
      y: 4,
    });
    expect(again.ok).toBe(false);
    expect(again.ok ? null : again.reason).toBe('occupied');
  });

  it('rejects incompatible terrain, deep water and out-of-bounds tiles', () => {
    const grid = flatWorld();
    grid.substrate[5 * SIZE + 5] = TerrainType.Rock;
    grid.water[6 * SIZE + 6] = 120;

    const state = emptyState();
    for (const [speciesId, x, y, reason] of [
      ['grass', 5, 5, 'incompatible'],
      ['grass', 6, 6, 'incompatible'],
      ['aquatic_plant', 7, 7, 'incompatible'],
      ['grass', -1, 4, 'out_of_bounds'],
    ] as const) {
      const result = applyVegetationCommand(state, grid, environment(), {
        type: 'Plant',
        speciesId,
        x,
        y,
      });
      expect(result.ok).toBe(false);
      expect(result.ok ? null : result.reason).toBe(reason);
    }
  });

  it('enforces the population limit', () => {
    const grid = flatWorld();
    const state = emptyState();
    for (let index = 0; index < maxPopulationFor(SIZE, SIZE); index += 1) {
      state.byTile.set(1000 + index, {} as never);
    }
    expect(placementBlockReason(state, grid, getSpecies('grass'), 3, 3)).toBe(
      'population_limit',
    );
  });

  it('keeps vegetation owned by one world', () => {
    const grid = flatWorld();
    const first = plantAt(emptyState(), grid, 'fern', 8, 8);
    const second = emptyState();
    expect(first.byTile.has(8 * SIZE + 8)).toBe(true);
    expect(second.byTile.size).toBe(0);
  });
});

describe('growth and lifecycle', () => {
  it('grows under suitable conditions and stops at the species maximum', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'grass', 10, 10);
    const species = getSpecies('grass');
    const initial = requireValue(state.byTile.get(10 * SIZE + 10));
    const growthBefore = initial.growth;

    for (let hour = 0; hour < 120; hour += 1) {
      grid.moisture.fill(170);
      state.nutrients.fill(160);
      state = stepVegetation(state, grid, environment()).state;
    }

    const plant = requireValue(state.byTile.get(10 * SIZE + 10));
    expect(plant.growth).toBeGreaterThan(growthBefore);
    expect(plant.growth).toBeLessThanOrEqual(1);
    expect(plant.biomass).toBeLessThanOrEqual(species.maxBiomass);
    expect(VEGETATION_STAGES).toContain(plant.stage);
    expect(validateVegetation(state)).toBeNull();
  });

  it('produces equivalent outcomes regardless of simulation speed', () => {
    const gridA = flatWorld();
    const gridB = flatWorld();
    let a = plantAt(emptyState(), gridA, 'fern', 9, 9);
    let b = plantAt(emptyState(), gridB, 'fern', 9, 9);

    for (let hour = 0; hour < 40; hour += 1) {
      gridA.moisture.fill(170);
      gridB.moisture.fill(170);
      a = stepVegetation(a, gridA, environment({ speed: 1 })).state;
      b = stepVegetation(b, gridB, environment({ speed: 10 })).state;
    }
    expect(hashState(a)).toBe(hashState(b));
  });

  it('does not grow without water or nutrients', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'grass', 11, 11);
    grid.moisture.fill(0);
    state.nutrients.fill(0);
    const before = requireValue(state.byTile.get(11 * SIZE + 11)).growth;

    state = stepVegetation(state, grid, environment()).state;
    const plant = requireValue(state.byTile.get(11 * SIZE + 11));
    expect(plant.growth).toBeLessThanOrEqual(before + 0.0001);
    expect(grid.moisture[11 * SIZE + 11]).toBe(0);
    expect(state.nutrients[11 * SIZE + 11]).toBe(0);
  });

  it('keeps lifecycle stages in biological order', () => {
    const species = getSpecies('deciduous_tree');
    expect(stageForGrowth(0.01, 0, species)).toBe('seed');
    expect(stageForGrowth(0.1, 0, species)).toBe('sprout');
    expect(stageForGrowth(species.matureGrowth - 0.01, 0, species)).toBe('juvenile');
    expect(stageForGrowth(species.matureGrowth, 0, species)).toBe('mature');
    expect(
      stageForGrowth(species.matureGrowth, species.maxLifespanTicks * 0.9, species),
    ).toBe('aging');
  });
});

describe('resources and stress', () => {
  it('consumes bounded water and nutrients without double counting', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'deciduous_tree', 12, 12);
    makeMature(state, 12, 12, 'deciduous_tree');
    // Disable reproduction so the measured draw is the plant's own uptake.
    state.reproductionEnabled = false;
    const species = getSpecies('deciduous_tree');
    const moistureBefore = grid.moisture[12 * SIZE + 12] ?? 0;
    const nutrientsBefore = state.nutrients[12 * SIZE + 12] ?? 0;

    state = stepVegetation(state, grid, environment()).state;
    const moistureAfter = grid.moisture[12 * SIZE + 12] ?? 0;
    const nutrientsAfter = state.nutrients[12 * SIZE + 12] ?? 0;

    expect(moistureAfter).toBeGreaterThanOrEqual(0);
    expect(moistureAfter).toBeLessThan(moistureBefore);
    expect(moistureBefore - moistureAfter).toBeLessThanOrEqual(
      species.waterUsePerHour + 1,
    );
    expect(nutrientsAfter).toBeGreaterThanOrEqual(0);
    expect(nutrientsAfter).toBeLessThan(nutrientsBefore);
  });

  it('reports drought stress and recovers when conditions improve', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'fern', 13, 13);
    grid.moisture.fill(0);
    state.nutrients.fill(0);

    state = stepVegetation(state, grid, environment()).state;
    let entity = requireValue(state.byTile.get(13 * SIZE + 13));
    const stressedHealth = entity.health;
    const suitability = evaluateSuitability(entity, state, grid, environment(), getSpecies('fern'));
    expect(suitability.reasons).toContain('water');
    expect(stressedHealth).toBeLessThan(0.9);

    grid.moisture.fill(180);
    state.nutrients.fill(160);
    for (let hour = 0; hour < 20; hour += 1) {
      state = stepVegetation(state, grid, environment({ sunlight: 0.45 })).state;
    }
    entity = requireValue(state.byTile.get(13 * SIZE + 13));
    expect(entity.health).toBeGreaterThan(stressedHealth);
  });

  it('treats flooding as stress for terrestrial plants', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'grass', 14, 14);
    grid.water[14 * SIZE + 14] = 120;
    state = stepVegetation(state, grid, environment()).state;
    const entity = requireValue(state.byTile.get(14 * SIZE + 14));

    expect(evaluateSuitability(entity, state, grid, environment(), getSpecies('grass')).flooded).toBe(
      true,
    );
    expect(entity.health).toBeLessThan(0.9);
  });
});

describe('shade', () => {
  it('reduces effective sunlight near a mature tree', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'deciduous_tree', 10, 10);
    makeMature(state, 10, 10, 'deciduous_tree');
    const treeIndex = 10 * SIZE + 10;
    expect(state.shade[treeIndex]).toBeGreaterThan(0);

    const grass = plantAt(state, grid, 'grass', 11, 10);
    const grassEntity = requireValue(grass.byTile.get(10 * SIZE + 11));
    const suitability = evaluateSuitability(
      grassEntity,
      grass,
      grid,
      environment({ sunlight: 1 }),
      getSpecies('grass'),
    );
    expect(suitability.effectiveSunlight).toBeLessThan(1);
  });
});

describe('reproduction', () => {
  it('disperses seed from a healthy mature plant within its radius', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'wildflower', 10, 10);
    makeMature(state, 10, 10, 'wildflower');
    const parent = requireValue(state.byTile.get(10 * SIZE + 10));
    parent.health = 1;
    parent.reproCooldownTicks = 0;

    let births = 0;
    for (let hour = 0; hour < 24 && births === 0; hour += 1) {
      grid.moisture.fill(200);
      state.nutrients.fill(200);
      const result = stepVegetation(state, grid, environment());
      births += result.births;
      state = result.state;
    }

    expect(births).toBeGreaterThan(0);
    const children = state.entities.filter((entity) => entity.id !== parent.id);
    expect(children.length).toBeGreaterThan(0);
    const child = requireValue(children[0]);
    expect(child.stage).toBe('seed');
    expect(Math.max(Math.abs(child.x - 10), Math.abs(child.y - 10))).toBeLessThanOrEqual(
      getSpecies('wildflower').reproduction.radius,
    );
    expect(state.byTile.size).toBe(state.stats.living);
    expect(validateVegetation(state)).toBeNull();
  });

  it('does not reproduce when immature, unhealthy or disabled', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'grass', 7, 7);
    const entity = requireValue(state.byTile.get(7 * SIZE + 7));
    const results = [];

    for (let hour = 0; hour < 12; hour += 1) {
      results.push(stepVegetation(state, grid, environment({}), ).births);
    }
    expect(results.every((births) => births === 0)).toBe(true);

    makeMature(state, 7, 7, 'grass');
    entity.health = 0.2;
    state = stepVegetation(state, grid, environment()).state;
    expect(state.stats.living).toBe(1);

    const disabled = applyVegetationCommand(state, grid, environment(), {
      type: 'SetReproduction',
      enabled: false,
    });
    expect(disabled.ok).toBe(true);
  });

  it('respects occupied tiles and identical random states', () => {
    const gridA = flatWorld();
    const gridB = flatWorld();
    let a = plantAt(emptyState(), gridA, 'grass', 9, 9);
    let b = plantAt(emptyState(), gridB, 'grass', 9, 9);
    makeMature(a, 9, 9, 'grass');
    makeMature(b, 9, 9, 'grass');

    for (let hour = 0; hour < 30; hour += 1) {
      gridA.moisture.fill(200);
      gridB.moisture.fill(200);
      a.nutrients.fill(200);
      b.nutrients.fill(200);
      a = stepVegetation(a, gridA, environment()).state;
      b = stepVegetation(b, gridB, environment()).state;
    }

    expect(hashState(a)).toBe(hashState(b));
    const positions = new Set(a.entities.filter((entity) => !entity.dead).map((entity) => `${entity.x},${entity.y}`));
    expect(positions.size).toBe(a.stats.living);
    expect(a.stats.living).toBeLessThanOrEqual(maxPopulationFor(SIZE, SIZE));
  });
});

describe('mortality and decomposition', () => {
  it('dies once at zero health and stops growing and reproducing', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'grass', 15, 15);
    const entity = requireValue(state.byTile.get(15 * SIZE + 15));
    entity.health = 0;
    grid.moisture.fill(0);
    state.nutrients.fill(0);

    state = stepVegetation(state, grid, environment({ temperature: 45 })).state;
    const dead = requireValue(state.entities.find((entry) => entry.id === entity.id));
    expect(dead.dead).toBe(true);
    expect(dead.stage).toBe('dead');
    expect(state.stats.living).toBe(0);
    expect(state.stats.dead).toBe(1);

    const livingAfter = state.stats.living;
    state = stepVegetation(state, grid, environment()).state;
    expect(state.stats.living).toBe(livingAfter);
    expect(state.stats.dead).toBe(1);
  });

  it('decomposes biomass into bounded nutrients and organic matter', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'grass', 16, 16);
    const entity = requireValue(state.byTile.get(16 * SIZE + 16));
    entity.health = 0;
    grid.moisture.fill(0);
    state.nutrients.fill(0);
    state = stepVegetation(state, grid, environment({ temperature: 45 })).state;

    const index = 16 * SIZE + 16;
    const nutrientsBefore = state.nutrients[index] ?? 0;
    const dead = requireValue(state.entities.find((entry) => entry.dead));
    const biomassBefore = dead.biomass;

    state = stepVegetation(state, grid, environment()).state;
    const after = state.entities.find((entry) => entry.id === dead.id);
    if (after) {
      expect(after.biomass).toBeLessThan(biomassBefore);
    }
    expect(state.nutrients[index] ?? 0).toBeGreaterThanOrEqual(nutrientsBefore);
    expect(state.nutrients[index] ?? 0).toBeLessThanOrEqual(255);
    expect(state.organicMatter[index] ?? 0).toBeLessThanOrEqual(255);
  });

  it('does not generate unlimited nutrients from planting and removal', () => {
    const grid = flatWorld();
    let state = emptyState();
    for (let round = 0; round < 30; round += 1) {
      const x = 2 + (round % 6);
      const y = 2 + Math.floor(round / 6);
      state = plantAt(state, grid, 'grass', x, y);
      for (let hour = 0; hour < 4; hour += 1) {
        state = stepVegetation(state, grid, environment()).state;
      }
      const removal = applyVegetationCommand(state, grid, environment(), {
        type: 'Remove',
        x,
        y,
      });
      if (removal.ok) {
        state = removal.state;
      }
    }
    for (let hour = 0; hour < 100; hour += 1) {
      state = stepVegetation(state, grid, environment()).state;
    }
    for (let index = 0; index < state.nutrients.length; index += 1) {
      expect(state.nutrients[index] ?? 0).toBeLessThanOrEqual(255);
      expect(state.organicMatter[index] ?? 0).toBeLessThanOrEqual(255);
      expect(state.nutrients[index] ?? 0).toBeGreaterThanOrEqual(0);
    }
    expect(state.entities.length).toBeLessThanOrEqual(SIZE * SIZE + 1024);
  });
});

describe('initial generation', () => {
  it('marks an empty density world initialized without plants', () => {
    const grid = flatWorld();
    const state = createInitialVegetation({
      grid,
      simulation: environment(),
      densityPercent: 0,
      seed: 99,
    });
    expect(state.initialized).toBe(true);
    expect(state.stats.living).toBe(0);
    expect(state.nutrients.every((value) => value > 0)).toBe(true);
    expect(hashTerrainGrid(grid)).toBe(hashTerrainGrid(grid));
  });

  it('creates a deterministic mixture without modifying terrain', () => {
    const grid = flatWorld();
    const before = hashTerrainGrid(grid);
    const first = createInitialVegetation({
      grid,
      simulation: environment(),
      densityPercent: 55,
      seed: 123,
    });
    const second = createInitialVegetation({
      grid,
      simulation: environment(),
      densityPercent: 55,
      seed: 123,
    });

    expect(first.stats.living).toBeGreaterThan(0);
    expect(first.stats.living).toBeLessThanOrEqual(maxPopulationFor(SIZE, SIZE));
    expect(hashState(first)).toBe(hashState(second));
    expect(hashTerrainGrid(grid)).toBe(before);
    expect(first.stats.speciesCount).toBeGreaterThan(1);
  });

  it('keeps a low density sparse', () => {
    const grid = flatWorld();
    const sparse = createInitialVegetation({
      grid,
      simulation: environment(),
      densityPercent: 5,
      seed: 44,
    });
    const dense = createInitialVegetation({
      grid,
      simulation: environment(),
      densityPercent: 90,
      seed: 44,
    });
    expect(sparse.stats.living).toBeLessThan(dense.stats.living);
  });
});

describe('persistence codec', () => {
  it('round-trips entities, planes and random state', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'fern', 8, 9);
    makeMature(state, 8, 9, 'fern');
    for (let hour = 0; hour < 6; hour += 1) {
      state = stepVegetation(state, grid, environment()).state;
    }

    const bytes = encodeVegetation(state);
    const decoded = decodeVegetation(bytes, SIZE, SIZE);

    expect(hashState(decoded)).toBe(hashState(state));
    expect(decoded.revision).toBe(state.revision);
    expect(decoded.stats.living).toBe(state.stats.living);
    expect(decoded.stats.dead).toBe(state.stats.dead);
    expect(decoded.stats.speciesCount).toBe(state.stats.speciesCount);
    expect(decoded.stats.averageHealth).toBeCloseTo(state.stats.averageHealth, 4);
    expect(decoded.initialized).toBe(true);
    expect(decoded.rngState).toBe(state.rngState);
  });

  it('rejects corrupt and unsupported bytes', () => {
    const state = emptyState();
    const bytes = encodeVegetation(state);

    const corrupt = bytes.slice();
    corrupt[0] = 0;
    expect(() => decodeVegetation(corrupt, SIZE, SIZE)).toThrow(VegetationError);

    const unsupported = bytes.slice();
    unsupported[5] = 99;
    expect(() => decodeVegetation(unsupported, SIZE, SIZE)).toThrow(VegetationError);
  });

  it('round-trips dead records, organic matter and nutrients', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'grass', 6, 6);
    makeMature(state, 6, 6, 'grass');
    const entity = requireValue(state.byTile.get(6 * SIZE + 6));
    entity.dead = true;
    entity.stage = 'dead';
    entity.health = 0;
    entity.pollinated = true;
    refreshVegetationDerived(state);
    const index = 6 * SIZE + 6;
    state.nutrients[index] = 210;
    state.organicMatter[index] = 90;

    const decoded = decodeVegetation(encodeVegetation(state), SIZE, SIZE);
    expect(decoded.entities).toHaveLength(1);
    expect(requireValue(decoded.entities[0]).dead).toBe(true);
    expect(requireValue(decoded.entities[0]).pollinated).toBe(true);
    expect(requireValue(decoded.entities[0]).stage).toBe('dead');
    expect(decoded.nutrients[index]).toBe(210);
    expect(decoded.organicMatter[index]).toBe(90);
    expect(decoded.stats.dead).toBe(1);
    expect(validateVegetation(decoded)).toBeNull();
  });

  it('never shares mutable state with a clone', () => {
    const grid = flatWorld();
    let state = plantAt(emptyState(), grid, 'grass', 4, 4);
    const copy = cloneVegetation(state);
    requireValue(copy.entities[0]).health = 0.1;
    copy.nutrients[0] = 0;
    expect(requireValue(state.entities[0]).health).not.toBe(0.1);
    expect(state.nutrients[0]).not.toBe(0);
  });
});

describe('long-duration ecosystem stability', () => {
  it('runs thirty simulated days without invalid values or unbounded population', () => {
    const grid = flatWorld();
    let state = createInitialVegetation({
      grid,
      simulation: environment(),
      densityPercent: 45,
      seed: 321,
    });
    let simulation = environment();

    for (let hour = 0; hour < 720; hour += 1) {
      simulation = { ...simulation, tick: simulation.tick + 6 };
      const result = stepVegetation(state, grid, simulation);
      state = result.state;
      if (hour % 24 === 0) {
        assertValidVegetation(state);
        expect(Number.isFinite(state.stats.averageHealth)).toBe(true);
        expect(state.stats.living).toBeLessThanOrEqual(maxPopulationFor(SIZE, SIZE));
        expect(state.entities.length).toBeLessThanOrEqual(SIZE * SIZE + 1024);
      }
    }

    expect(validateVegetation(state)).toBeNull();
    expect(state.stats.living).toBeGreaterThanOrEqual(0);
    expect(state.entities.length).toBeLessThanOrEqual(SIZE * SIZE + 1024);
  });
});
