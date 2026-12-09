import { describe, expect, it } from 'vitest';

import { TEMPERATE_FOREST_SIMULATION } from '@/domain/simulation/rules';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createSimulationBuffers, stepSimulation } from '@/engine/simulation/step';
import { validateSimulation } from '@/domain/simulation/validation';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { stepVegetation } from '@/engine/vegetation/biology';
import { validateVegetation } from '@/domain/vegetation/validation';
import { BIOLOGICAL_INTERVAL_TICKS, maxPopulationFor } from '@/domain/vegetation/types';
import { generateTerrain } from '@/engine/generation/generateTerrain';

/**
 * Integration across the actual environment and vegetation engines: one
 * biological update per simulated hour, using the environment produced by that
 * tick. Three simulated days at 24×24.
 */
describe('environment + vegetation integration', () => {
  it('runs three simulated days with stable water, nutrients and population', () => {
    const { grid } = generateTerrain({
      seed: 5150,
      width: 24,
      height: 24,
      biomeId: 'temperate_forest',
      waterCoveragePercent: 12,
      vegetationDensityPercent: 55,
      humidityPercent: 62,
      temperatureCelsius: 19,
    });

    let simulation = createInitialSimulation({
      seed: 5150,
      initialTemperature: 19,
      initialHumidity: 62,
      biomeId: 'temperate_forest',
    });
    simulation = { ...simulation, status: 'paused', speed: 1 };
    let vegetation = createInitialVegetation({
      grid,
      simulation,
      densityPercent: 55,
      seed: 5150,
    });
    const buffers = createSimulationBuffers(grid.width, grid.height);
    const ticks = 3 * 144;

    for (let tick = 0; tick < ticks; tick += 1) {
      const outcome = stepSimulation({
        simulation,
        grid,
        buffers,
        rules: TEMPERATE_FOREST_SIMULATION,
      });
      simulation = outcome.simulation;

      if (simulation.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
        vegetation = stepVegetation(vegetation, grid, simulation).state;
      }

      if (tick % 144 === 0) {
        expect(validateSimulation(simulation, TEMPERATE_FOREST_SIMULATION)).toBeNull();
        expect(validateVegetation(vegetation)).toBeNull();
        expect(vegetation.stats.living).toBeLessThanOrEqual(maxPopulationFor(24, 24));
      }
    }

    expect(validateSimulation(simulation, TEMPERATE_FOREST_SIMULATION)).toBeNull();
    expect(validateVegetation(vegetation)).toBeNull();
    expect(Number.isFinite(vegetation.stats.averageHealth)).toBe(true);
    expect(vegetation.stats.living).toBeGreaterThanOrEqual(0);
    for (let index = 0; index < grid.moisture.length; index += 1) {
      expect(grid.moisture[index] ?? 0).toBeGreaterThanOrEqual(0);
      expect(grid.water[index] ?? 0).toBeGreaterThanOrEqual(0);
      expect(vegetation.nutrients[index] ?? 0).toBeGreaterThanOrEqual(0);
      expect(vegetation.organicMatter[index] ?? 0).toBeGreaterThanOrEqual(0);
    }
  });
});
