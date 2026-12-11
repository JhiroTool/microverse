import { describe, expect, it } from 'vitest';
import { requireValue } from '../helpers/requireValue';

import {
  ORGANISM_SPECIES_LIST,
  getOrganismSpecies,
  validateOrganismSpeciesDefinitions,
} from '@/domain/organisms/species';
import {
  ORGANISM_SCHEMA_VERSION,
  createEmptyOrganisms,
  organismCapacityFor,
  organismsAt,
  type OrganismState,
} from '@/domain/organisms/types';
import { validateOrganisms } from '@/domain/organisms/validation';
import { applyOrganismCommand } from '@/engine/organisms/commands';
import { decodeOrganisms, encodeOrganisms } from '@/engine/organisms/codec';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import { placementBlockReason } from '@/engine/organisms/habitat';
import { stepOrganisms } from '@/engine/organisms/step';
import { applyVegetationCommand } from '@/engine/vegetation/commands';
import {
  createEmptyVegetation,
  type VegetationState,
} from '@/domain/vegetation/types';
import { getSpecies as getPlantSpecies, producesNectar } from '@/domain/vegetation/species';
import { refreshVegetationDerived } from '@/domain/vegetation/types';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import type { WorldSimulation } from '@/domain/simulation/types';

const SIZE = 24;

function flatWorld() {
  const { grid } = generateTerrain({
    seed: 17,
    width: SIZE,
    height: SIZE,
    biomeId: 'temperate_forest',
    waterCoveragePercent: 0,
    vegetationDensityPercent: 40,
    humidityPercent: 60,
    temperatureCelsius: 20,
  });
  grid.substrate.fill(0);
  grid.water.fill(0);
  grid.elevation.fill(0);
  grid.moisture.fill(180);
  grid.fertility.fill(180);
  grid.vegetation.fill(200);
  return grid;
}

function simulation(overrides: Partial<WorldSimulation> = {}): WorldSimulation {
  const base = createInitialSimulation({
    seed: 21,
    initialTemperature: 20,
    initialHumidity: 60,
    biomeId: 'temperate_forest',
  });
  return { ...base, status: 'paused', sunlight: 0.8, temperature: 20, ...overrides };
}

function emptyOrganisms(): OrganismState {
  const state = createEmptyOrganisms(SIZE, SIZE, 4321);
  state.initialized = true;
  state.reproductionEnabled = false;
  return state;
}

function emptyVegetation(): VegetationState {
  const state = createEmptyVegetation(SIZE, SIZE, 99);
  state.initialized = true;
  state.nutrients.fill(160);
  state.reproductionEnabled = false;
  return state;
}

function introduce(
  state: OrganismState,
  vegetation: VegetationState,
  grid: ReturnType<typeof flatWorld>,
  speciesId: Parameters<typeof getOrganismSpecies>[0],
  x: number,
  y: number,
): OrganismState {
  const result = applyOrganismCommand(state, vegetation, grid, simulation(), {
    type: 'Introduce',
    speciesId,
    x,
    y,
  });
  if (!result.ok) {
    throw new Error(`Introduction failed: ${result.reason}`);
  }
  return result.state;
}

function stepHours(
  state: OrganismState,
  vegetation: VegetationState,
  grid: ReturnType<typeof flatWorld>,
  hours: number,
  overrides: Partial<WorldSimulation> = {},
): { organisms: OrganismState; vegetation: VegetationState } {
  let organisms = state;
  let plants = vegetation;
  let sim = simulation(overrides);
  for (let hour = 0; hour < hours; hour += 1) {
    sim = { ...sim, tick: sim.tick + 6 };
    const result = stepOrganisms(organisms, plants, grid, sim);
    organisms = result.organisms;
    plants = result.vegetation;
  }
  return { organisms, vegetation: plants };
}

function setNeeds(
  state: OrganismState,
  id: number,
  values: Partial<OrganismState['entities'][number]>,
): OrganismState {
  const entity = state.entities.find((candidate) => candidate.id === id);
  if (!entity) {
    throw new Error('Missing organism');
  }
  Object.assign(entity, values);
  return state;
}

describe('organism species', () => {
  it('defines valid biome organism species', () => {
    expect(ORGANISM_SPECIES_LIST).toHaveLength(15);
    expect(validateOrganismSpeciesDefinitions()).toEqual([]);
    expect(new Set(ORGANISM_SPECIES_LIST.map((species) => species.id)).size).toBe(15);
    expect(ORGANISM_SPECIES_LIST.every((species) => species.visual.color.startsWith('#'))).toBe(
      true,
    );
  });
});

describe('organism placement and habitat', () => {
  it('places compatible organisms and rejects terrestrial fish', () => {
    const grid = flatWorld();
    const plants = emptyVegetation();
    let state = emptyOrganisms();
    state = introduce(state, plants, grid, 'earthworm', 4, 4);
    expect(state.stats.living).toBe(1);

    const fish = applyOrganismCommand(state, plants, grid, simulation(), {
      type: 'Introduce',
      speciesId: 'fish',
      x: 5,
      y: 5,
    });
    expect(fish.ok).toBe(false);
    expect(fish.ok ? null : fish.reason).toBe('incompatible');

    grid.water[6 * SIZE + 6] = 120;
    const wetFish = applyOrganismCommand(state, plants, grid, simulation(), {
      type: 'Introduce',
      speciesId: 'fish',
      x: 6,
      y: 6,
    });
    expect(wetFish.ok).toBe(true);
  });

  it('respects tile occupancy, bounds and population limits', () => {
    const grid = flatWorld();
    const plants = emptyVegetation();
    let state = emptyOrganisms();
    for (let index = 0; index < 3; index += 1) {
      state = introduce(state, plants, grid, 'ant', 3, 3);
    }
    expect(organismsAt(state, 3, 3)).toHaveLength(3);
    const reason = placementBlockReason(
      state,
      grid,
      getOrganismSpecies('ant'),
      3,
      3,
    );
    expect(reason).toBe('occupied');

    const out = applyOrganismCommand(state, plants, grid, simulation(), {
      type: 'Introduce',
      speciesId: 'ant',
      x: -1,
      y: 2,
    });
    expect(out.ok).toBe(false);
    expect(out.ok ? null : out.reason).toBe('out_of_bounds');

    state.stats.living = organismCapacityFor(SIZE, SIZE);
    expect(
      placementBlockReason(state, grid, getOrganismSpecies('ant'), 10, 10),
    ).toBe('population_limit');
  });

  it('introduces a bounded group and reports the placed count', () => {
    const grid = flatWorld();
    const plants = emptyVegetation();
    const state = emptyOrganisms();
    const result = applyOrganismCommand(state, plants, grid, simulation(), {
      type: 'IntroduceGroup',
      speciesId: 'earthworm',
      x: 8,
      y: 8,
      count: 5,
    });
    expect(result.ok).toBe(true);
    expect(result.ok ? result.placed : 0).toBe(5);
    expect(result.state.stats.living).toBe(5);
  });
});

describe('organism needs, feeding and resources', () => {
  it('consumes organic matter and returns bounded nutrients', () => {
    const grid = flatWorld();
    let plants = emptyVegetation();
    plants.organicMatter[7 * SIZE + 7] = 60;
    let state = introduce(emptyOrganisms(), plants, grid, 'earthworm', 7, 7);
    const id = requireValue(state.entities[0]).id;
    setNeeds(state, id, { hunger: 0.9, energy: 0.4 });

    const result = stepHours(state, plants, grid, 1);
    state = result.organisms;
    plants = result.vegetation;
    expect(requireValue(state.entities[0]).hunger).toBeLessThan(0.9);
    expect(plants.organicMatter[7 * SIZE + 7] ?? 0).toBeLessThan(60);
    expect(plants.nutrients[7 * SIZE + 7] ?? 0).toBeGreaterThanOrEqual(160);
    expect(plants.nutrients[7 * SIZE + 7] ?? 0).toBeLessThanOrEqual(255);
  });

  it('grazes compatible vegetation without double accounting', () => {
    const grid = flatWorld();
    let plants = emptyVegetation();
    const planted = applyVegetationCommand(plants, grid, simulation(), {
      type: 'Plant',
      speciesId: 'grass',
      x: 9,
      y: 9,
    });
    expect(planted.ok).toBe(true);
    if (!planted.ok) {
      return;
    }
    plants = planted.state;
    const plant = requireValue(plants.byTile.get(9 * SIZE + 9));
    plant.growth = 0.9;
    plant.biomass = getPlantSpecies('grass').maxBiomass * 0.9;
    plant.stage = 'mature';
    plant.health = 1;
    refreshVegetationDerived(plants);

    let state = introduce(emptyOrganisms(), plants, grid, 'snail', 9, 9);
    setNeeds(state, requireValue(state.entities[0]).id, { hunger: 0.9, energy: 0.5 });
    const before = plant.biomass;
    const result = stepHours(state, plants, grid, 1);
    state = result.organisms;
    const after = result.vegetation.byTile.get(9 * SIZE + 9)?.biomass ?? 0;
    expect(after).toBeLessThan(before);
    expect(requireValue(state.entities[0]).hunger).toBeLessThan(0.9);
    expect(validateOrganisms(state)).toBeNull();
  });

  it('lets pollinators drink nectar and mark a flower pollinated', () => {
    const grid = flatWorld();
    let plants = emptyVegetation();
    const planted = applyVegetationCommand(plants, grid, simulation(), {
      type: 'Plant',
      speciesId: 'wildflower',
      x: 11,
      y: 11,
    });
    expect(planted.ok).toBe(true);
    if (!planted.ok) {
      return;
    }
    plants = planted.state;
    const flower = requireValue(plants.byTile.get(11 * SIZE + 11));
    flower.growth = 0.9;
    flower.biomass = getPlantSpecies('wildflower').maxBiomass * 0.9;
    flower.stage = 'mature';
    refreshVegetationDerived(plants);

    let state = introduce(emptyOrganisms(), plants, grid, 'bee', 11, 11);
    state.nectar[11 * SIZE + 11] = 0;
    setNeeds(state, requireValue(state.entities[0]).id, { hunger: 0.9, energy: 0.4 });
    const result = stepHours(state, plants, grid, 1, { sunlight: 0.9 });
    expect(result.organisms.nectar[11 * SIZE + 11] ?? 0).toBeLessThan(8);
    expect(result.vegetation.byTile.get(11 * SIZE + 11)?.pollinated).toBe(true);
  });

  it('moves toward a distant resource deterministically', () => {
    const grid = flatWorld();
    const plants = emptyVegetation();
    plants.organicMatter[5 * SIZE + 5] = 100;
    let state = introduce(emptyOrganisms(), plants, grid, 'earthworm', 7, 5);
    setNeeds(state, requireValue(state.entities[0]).id, { hunger: 0.95, energy: 0.7 });
    const startX = requireValue(state.entities[0]).x;
    const result = stepHours(state, plants, grid, 8);
    expect(requireValue(result.organisms.entities[0]).x).not.toBe(startX);
    expect(Math.abs(requireValue(result.organisms.entities[0]).x - 5)).toBeLessThanOrEqual(1);
  });
});

describe('optional initial biodiversity', () => {
  it('leaves migrated worlds empty and seeds the same preset deterministically', () => {
    const grid = flatWorld();
    const plants = emptyVegetation();
    const flower = applyVegetationCommand(plants, grid, simulation(), {
      type: 'Plant',
      speciesId: 'wildflower',
      x: 5,
      y: 5,
    });
    expect(flower.ok).toBe(true);
    if (!flower.ok) {
      return;
    }
    flower.state.organicMatter.fill(30);
    flower.state.nutrients.fill(160);
    grid.water[5 * SIZE + 6] = 120;

    const none = createInitialOrganisms({
      grid,
      vegetation: flower.state,
      simulation: simulation(),
      diversity: 'none',
      seed: 77,
    });
    expect(none.organisms.entities).toHaveLength(0);
    expect(none.organisms.initialized).toBe(true);

    const first = createInitialOrganisms({
      grid,
      vegetation: flower.state,
      simulation: simulation(),
      diversity: 'low',
      seed: 77,
    });
    const second = createInitialOrganisms({
      grid,
      vegetation: flower.state,
      simulation: simulation(),
      diversity: 'low',
      seed: 77,
    });
    expect(encodeOrganisms(first.organisms)).toBe(encodeOrganisms(second.organisms));
    expect(first.organisms.stats.living).toBeGreaterThan(0);
    for (const entity of first.organisms.entities) {
      const definition = getOrganismSpecies(entity.speciesId);
      if (definition.foods.nectar && !definition.foods.organic && definition.foods.vegetation.length === 0) {
        const plant = requireValue(first.vegetation.byTile.get(entity.y * SIZE + entity.x));
        expect(plant.dead).toBe(false);
        expect(producesNectar(getPlantSpecies(plant.speciesId))).toBe(true);
      }
    }
  });

  it('never seeds a species into a world without a food source', () => {
    const grid = flatWorld();
    grid.vegetation.fill(0);
    grid.water.fill(0);
    const plants = emptyVegetation();
    plants.organicMatter.fill(0);
    const result = createInitialOrganisms({
      grid,
      vegetation: plants,
      simulation: simulation(),
      diversity: 'balanced',
      seed: 91,
    });
    expect(result.organisms.entities).toHaveLength(0);
  });
});

describe('long-duration ecological simulation', () => {
  it('keeps organisms, resources and populations bounded for many simulated days', () => {
    const grid = flatWorld();
    const plants = emptyVegetation();
    grid.water[8 * SIZE + 8] = 120;
    grid.water[9 * SIZE + 9] = 120;
    plants.organicMatter.fill(40);
    plants.nutrients.fill(180);
    const seeded = applyVegetationCommand(plants, grid, simulation(), {
      type: 'Plant',
      speciesId: 'grass',
      x: 5,
      y: 5,
    });
    expect(seeded.ok).toBe(true);
    if (!seeded.ok) {
      return;
    }

    let organisms = createInitialOrganisms({
      grid,
      vegetation: seeded.state,
      simulation: simulation(),
      diversity: 'balanced',
      seed: 123,
    }).organisms;
    let vegetation = seeded.state;
    let sim = simulation();
    const capacity = organismCapacityFor(SIZE, SIZE);

    for (let hour = 0; hour < 168; hour += 1) {
      sim = { ...sim, tick: sim.tick + 6 };
      const result = stepOrganisms(organisms, vegetation, grid, sim);
      organisms = result.organisms;
      vegetation = result.vegetation;
      expect(organisms.entities.length).toBeLessThanOrEqual(capacity);
      expect(organisms.events.length).toBeLessThanOrEqual(64);
      expect(organisms.stats.living).toBe(organisms.entities.filter((entity) => !entity.dead).length);
      for (const entity of organisms.entities) {
        expect(Number.isFinite(entity.health)).toBe(true);
        expect(Number.isFinite(entity.hunger)).toBe(true);
        expect(Number.isFinite(entity.energy)).toBe(true);
        expect(Number.isFinite(entity.hydration)).toBe(true);
        expect(entity.health).toBeGreaterThanOrEqual(0);
        expect(entity.health).toBeLessThanOrEqual(1);
        expect(entity.hunger).toBeGreaterThanOrEqual(0);
        expect(entity.hunger).toBeLessThanOrEqual(1);
        expect(entity.energy).toBeGreaterThanOrEqual(0);
        expect(entity.energy).toBeLessThanOrEqual(1);
        expect(entity.hydration).toBeGreaterThanOrEqual(0);
        expect(entity.hydration).toBeLessThanOrEqual(1);
      }
      for (const value of organisms.nectar) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(255);
      }
    }
    expect(() => validateOrganisms(organisms)).not.toThrow();
    expect(organisms.revision).toBeGreaterThan(0);
  }, 30_000);
});

describe('predation and mortality', () => {
  it('lets a hungry frog capture compatible prey and records it once', () => {
    const grid = flatWorld();
    const plants = emptyVegetation();
    let state = introduce(emptyOrganisms(), plants, grid, 'frog', 6, 6);
    state = introduce(state, plants, grid, 'ant', 6, 6);
    const frogId = requireValue(state.entities.find((entity) => entity.speciesId === 'frog')).id;
    setNeeds(state, frogId, { hunger: 0.95, energy: 0.8 });

    let captured = false;
    let current = state;
    for (let hour = 0; hour < 30 && !captured; hour += 1) {
      const result = stepHours(current, plants, grid, 1);
      current = result.organisms;
      captured = current.entities.some(
        (entity) => entity.speciesId === 'ant' && entity.dead && entity.deathCause === 'predation',
      );
    }
    expect(captured).toBe(true);
    expect(current.events.filter((event) => event.type === 'predation')).toHaveLength(1);
  });

  it('dies exactly once at zero health and cannot act afterwards', () => {
    const grid = flatWorld();
    const plants = emptyVegetation();
    let state = introduce(emptyOrganisms(), plants, grid, 'earthworm', 12, 12);
    const id = requireValue(state.entities[0]).id;
    setNeeds(state, id, { health: 0.001, hunger: 1, hydration: 0, energy: 0.1 });
    const result = stepHours(state, plants, grid, 1);
    state = result.organisms;
    const dead = requireValue(state.entities.find((entity) => entity.id === id));
    expect(dead.dead).toBe(true);
    expect(state.stats.living).toBe(0);
    expect(state.stats.dead).toBe(1);
    expect(state.stats.deaths).toBe(1);

    const after = stepHours(state, plants, grid, 1).organisms;
    expect(after.stats.dead).toBeLessThanOrEqual(1);
    expect(after.stats.deaths).toBe(1);
  });
});

describe('organism persistence and determinism', () => {
  it('round-trips needs, targets, resources and events', () => {
    const grid = flatWorld();
    const plants = emptyVegetation();
    let state = introduce(emptyOrganisms(), plants, grid, 'earthworm', 3, 3);
    state.nectar[3 * SIZE + 3] = 42;
    state.aquaticFood[3 * SIZE + 3] = 12;
    const bytes = encodeOrganisms(state);
    const decoded = decodeOrganisms(bytes, SIZE, SIZE);
    expect(decoded).not.toBeNull();
    expect(requireValue(requireValue(decoded).entities[0]).speciesId).toBe('earthworm');
    expect(requireValue(decoded).nectar[3 * SIZE + 3]).toBe(42);
    expect(requireValue(decoded).aquaticFood[3 * SIZE + 3]).toBe(12);
    expect(requireValue(decoded).stats.living).toBe(1);
    expect(requireValue(decoded).schemaVersion).toBe(ORGANISM_SCHEMA_VERSION);
  });

  it('rejects unsupported and corrupt organism documents', () => {
    const state = emptyOrganisms();
    const text = encodeOrganisms(state);
    expect(decodeOrganisms(null, SIZE, SIZE)).toBeNull();
    expect(() => decodeOrganisms('{', SIZE, SIZE)).toThrow();
    const unsupported = JSON.parse(text) as Record<string, unknown>;
    unsupported.version = 99;
    expect(() => decodeOrganisms(JSON.stringify(unsupported), SIZE, SIZE)).toThrow();
  });

  it('produces equivalent outcomes for identical states', () => {
    const gridA = flatWorld();
    const gridB = flatWorld();
    const plantsA = emptyVegetation();
    const plantsB = emptyVegetation();
    plantsA.organicMatter.fill(80);
    plantsB.organicMatter.fill(80);
    let a = introduce(emptyOrganisms(), plantsA, gridA, 'earthworm', 7, 7);
    let b = introduce(emptyOrganisms(), plantsB, gridB, 'earthworm', 7, 7);
    setNeeds(a, requireValue(a.entities[0]).id, { hunger: 0.8 });
    setNeeds(b, requireValue(b.entities[0]).id, { hunger: 0.8 });

    const resultA = stepHours(a, plantsA, gridA, 12);
    const resultB = stepHours(b, plantsB, gridB, 12);
    expect(encodeOrganisms(resultA.organisms)).toBe(encodeOrganisms(resultB.organisms));
  });
});
