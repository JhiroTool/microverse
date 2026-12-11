import { describe, expect, it } from 'vitest';

import { getBiome, type BiomeId } from '@/domain/biomes';
import { getOrganismSpecies } from '@/domain/organisms/species';
import type { OrganismState } from '@/domain/organisms/types';
import { BIOLOGICAL_INTERVAL_TICKS, type VegetationState } from '@/domain/vegetation/types';
import { TICKS_PER_DAY } from '@/domain/simulation/constants';
import { getSimulationRules } from '@/domain/simulation/rules';
import type { WorldSimulation } from '@/domain/simulation/types';
import { applySimulationCommand } from '@/engine/simulation/commands';
import { createInitialEnvironment } from '@/engine/environment/initialize';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import { stepOrganisms } from '@/engine/organisms/step';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createSimulationBuffers, stepSimulation } from '@/engine/simulation/step';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { stepVegetation } from '@/engine/vegetation/biology';

/**
 * Goal balance workload.
 *
 * Measures how a default world decays over 20 simulated days, with and without
 * water care, so the goal targets in `src/domain/challenges/goals.ts` are
 * chosen from evidence. The seeded cases also guard against an early return
 * to total extinction or monoculture in the cared-for temperate worlds.
 */
const DAYS = 20;
const CHECKPOINT_DAYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20];

function meanMoisture(grid: { moisture: Uint8Array }): number {
  let total = 0;
  for (const value of grid.moisture) {
    total += value;
  }
  return total / grid.moisture.length;
}

function counts(vegetation: VegetationState, organisms: OrganismState) {
  let predators = 0;
  let prey = 0;
  for (const entity of organisms.entities) {
    if (entity.dead) {
      continue;
    }
    if (getOrganismSpecies(entity.speciesId).role === 'predator') {
      predators += 1;
    } else {
      prey += 1;
    }
  }
  let healthy = 0;
  for (const plant of vegetation.entities) {
    if (!plant.dead && plant.health >= 0.7) {
      healthy += 1;
    }
  }
  return {
    plants: vegetation.stats.living,
    healthy,
    species: vegetation.stats.speciesCount,
    animals: organisms.stats.living,
    predators,
    prey,
  };
}

function run(size: number, seed: number, careFor = false, biomeId: BiomeId = 'temperate_forest') {
  const profile = getBiome(biomeId).environment;
  const generated = generateTerrain({
    seed,
    width: size,
    height: size,
    biomeId,
    waterCoveragePercent: profile.climate.defaultWaterCoveragePct,
    vegetationDensityPercent: profile.climate.defaultVegetationDensityPct,
    humidityPercent: profile.climate.defaultHumidityPct,
    temperatureCelsius: profile.climate.defaultTemperatureC,
  });
  const base = createInitialSimulation({
    seed,
    initialTemperature: profile.climate.defaultTemperatureC,
    initialHumidity: profile.climate.defaultHumidityPct,
    biomeId,
  });
  const simulation: WorldSimulation = {
    ...base,
    biomeId,
    environment: createInitialEnvironment({ biomeId, seed, tick: 0, grid: generated.grid }),
  };
  const vegetation = createInitialVegetation({
    grid: generated.grid,
    simulation,
    densityPercent: profile.climate.defaultVegetationDensityPct,
    seed,
  });
  const seeded = createInitialOrganisms({
    grid: generated.grid,
    vegetation,
    simulation,
    diversity: 'balanced',
    seed,
  });

  const buffers = createSimulationBuffers(size, size);
  const rules = getSimulationRules(biomeId);
  let current: WorldSimulation = simulation;
  let plants = seeded.vegetation;
  let animals = seeded.organisms;
  const timeline: Record<string, ReturnType<typeof counts>> = { start: counts(plants, animals) };

  const total = TICKS_PER_DAY * DAYS;
  for (let tick = 1; tick <= total; tick += 1) {
    if (careFor && current.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
      // A simple caretaker: turn rain on when the ground is dry, off when wet.
      const moisture = meanMoisture(generated.grid);
      if (!current.controls.rainActive && moisture < 90) {
        current = applySimulationCommand(
          current,
          { type: 'StartRain', intensity: 0.8, durationTicks: 36 },
          rules,
        );
      } else if (current.controls.rainActive && moisture > 180) {
        current = applySimulationCommand(current, { type: 'StopRain' }, rules);
      }
    }
    current = stepSimulation({ simulation: current, grid: generated.grid, buffers, rules }).simulation;
    if (current.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
      plants = stepVegetation(plants, generated.grid, current).state;
      const ecological = stepOrganisms(animals, plants, generated.grid, current);
      animals = ecological.organisms;
      plants = ecological.vegetation;
    }
    if (tick % TICKS_PER_DAY === 0) {
      const day = tick / TICKS_PER_DAY;
      if (CHECKPOINT_DAYS.includes(day)) {
        timeline[`day${day}`] = counts(plants, animals);
      }
    }
  }

  return timeline;
}

describe('goal balance workload', () => {
  it('measures temperate decay with and without water care', () => {
    const results = {
      small24: run(24, 424242),
      large64: run(64, 424242),
      small24Cared: run(24, 424242, true),
      large64Cared: run(64, 424242, true),
    };
    console.info(JSON.stringify(Object.fromEntries(Object.entries(results).map(([name, timeline]) => [
      name, { day3: timeline.day3, day7: timeline.day7, day15: timeline.day15, day20: timeline.day20 },
    ]))));
    expect(results.small24Cared.day7?.species).toBeGreaterThan(1);
    expect(results.large64Cared.day7?.species).toBeGreaterThan(1);
    expect(results.small24Cared.day20?.animals).toBeGreaterThan(0);
    expect(results.large64Cared.day20?.animals).toBeGreaterThan(0);
  }, 180_000);

  it('compares care across additional seeds and biomes', () => {
    const cases: [BiomeId, number][] = [
      ['temperate_forest', 1001],
      ['temperate_forest', 9001],
      ['wetland', 1001],
      ['tropical_island', 9001],
      ['desert', 1001],
      ['frozen_tundra', 9001],
    ];
    const results = cases.map(([biome, seed]) => {
      const timeline = run(24, seed, true, biome);
      return { biome, seed, day7: timeline.day7, day20: timeline.day20 };
    });
    console.info(JSON.stringify(results));
    expect(results.every(({ day7, day20 }) => day7 && day20)).toBe(true);
  }, 180_000);
});
