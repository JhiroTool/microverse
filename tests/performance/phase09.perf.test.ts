import { describe, expect, it } from 'vitest';

import { BIOME_LIST, getBiome } from '@/domain/biomes';
import type { WorldSimulation } from '@/domain/simulation/types';
import { BIOLOGICAL_INTERVAL_TICKS } from '@/domain/vegetation/types';
import { createInitialEnvironment } from '@/engine/environment/initialize';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import { stepOrganisms } from '@/engine/organisms/step';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { getSimulationRules } from '@/domain/simulation/rules';
import { createSimulationBuffers, stepSimulation } from '@/engine/simulation/step';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { stepVegetation } from '@/engine/vegetation/biology';

const SIZE = 64;
const TICKS = 288;

describe('phase 09 workload measurements', () => {
  it('measures generation and environmental ticks across all biomes', () => {
    const measurements: Record<string, unknown> = {};
    for (const biome of BIOME_LIST) {
      const profile = getBiome(biome.id).environment;
      const generationStart = performance.now();
      const generated = generateTerrain({
        seed: 90210,
        width: SIZE,
        height: SIZE,
        biomeId: biome.id,
        waterCoveragePercent: profile.climate.defaultWaterCoveragePct,
        vegetationDensityPercent: profile.climate.defaultVegetationDensityPct,
        humidityPercent: profile.climate.defaultHumidityPct,
        temperatureCelsius: profile.climate.defaultTemperatureC,
      });
      const generationMs = performance.now() - generationStart;

      const base = createInitialSimulation({
        seed: 90210,
        initialTemperature: profile.climate.defaultTemperatureC,
        initialHumidity: profile.climate.defaultHumidityPct,
        biomeId: biome.id,
      });
      const simulation: WorldSimulation = {
        ...base,
        biomeId: biome.id,
        environment: createInitialEnvironment({
          biomeId: biome.id,
          seed: 90210,
          tick: 0,
          grid: generated.grid,
        }),
      };
      const vegetation = createInitialVegetation({
        grid: generated.grid,
        simulation,
        densityPercent: profile.climate.defaultVegetationDensityPct,
        seed: 90210,
      });
      const seeded = createInitialOrganisms({
        grid: generated.grid,
        vegetation,
        simulation,
        diversity: 'balanced',
        seed: 90210,
      });

      const buffers = createSimulationBuffers(SIZE, SIZE);
      let current = simulation;
      let plants = seeded.vegetation;
      let animals = seeded.organisms;
      const tickStart = performance.now();
      for (let tick = 0; tick < TICKS; tick += 1) {
        current = stepSimulation({
          simulation: current,
          grid: generated.grid,
          buffers,
          rules: getSimulationRules(biome.id),
        }).simulation;
        if (current.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
          plants = stepVegetation(plants, generated.grid, current).state;
          const ecological = stepOrganisms(animals, plants, generated.grid, current);
          animals = ecological.organisms;
          plants = ecological.vegetation;
        }
      }
      const simulationMs = performance.now() - tickStart;

      const environment = current.environment;
      expect(environment).toBeTruthy();
      expect(environment?.snow.length).toBe(SIZE * SIZE);
      expect(environment?.ice.length).toBe(SIZE * SIZE);
      expect(environment?.snow.every((value) => value >= 0 && value <= 255)).toBe(true);
      expect(environment?.ice.every((value) => value >= 0 && value <= 255)).toBe(true);
      expect(Number.isFinite(current.temperature)).toBe(true);
      expect(Number.isFinite(current.humidity)).toBe(true);

      measurements[biome.id] = {
        generationMs: Number(generationMs.toFixed(2)),
        substrates: generated.stats.substrateCounts,
        simulationMs: Number(simulationMs.toFixed(2)),
        msPerTick: Number((simulationMs / TICKS).toFixed(3)),
        plantsInitial: seeded.vegetation.stats.living,
        plants: plants.stats.living,
        organisms: animals.stats.living,
        snowTiles: environment?.snow.filter((value) => value > 0).length ?? 0,
        iceTiles: environment?.ice.filter((value) => value > 0).length ?? 0,
      };
    }
    console.info(JSON.stringify(measurements));
  }, 60_000);
});
