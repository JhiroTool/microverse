import { describe, expect, it } from 'vitest';

import { generateTerrain } from '@/engine/generation/generateTerrain';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import { createSimulationBuffers, stepSimulation } from '@/engine/simulation/step';
import { stepVegetation } from '@/engine/vegetation/biology';
import { stepOrganisms } from '@/engine/organisms/step';
import { processCatchUp } from '@/engine/offline/catchUp';
import { hashTerrainGrid } from '@/domain/terrain/grid';
import { BIOLOGICAL_INTERVAL_TICKS } from '@/domain/vegetation/types';
import { TEMPERATE_FOREST_SIMULATION } from '@/domain/simulation/rules';
import type { OrganismState } from '@/domain/organisms/types';
import type { VegetationState } from '@/domain/vegetation/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';

const SIZE = 24;

function buildWorld() {
  const { grid } = generateTerrain({
    seed: 42,
    width: SIZE,
    height: SIZE,
    biomeId: 'temperate_forest',
    waterCoveragePercent: 18,
    vegetationDensityPercent: 34,
    humidityPercent: 62,
    temperatureCelsius: 16,
  });
  const simulation = createInitialSimulation({
    seed: 42,
    initialTemperature: 16,
    initialHumidity: 62,
    biomeId: 'temperate_forest',
  });
  let vegetation = createInitialVegetation({
    grid,
    simulation,
    densityPercent: 34,
    seed: 42,
  });
  const seeded = createInitialOrganisms({
    grid,
    vegetation,
    simulation,
    diversity: 'low',
    seed: 1234,
  });
  vegetation = seeded.vegetation;
  return { grid, simulation, vegetation, organisms: seeded.organisms };
}

function foreground(
  grid: TerrainGrid,
  simulation: WorldSimulation,
  vegetation: VegetationState,
  organisms: OrganismState,
  ticks: number,
): { grid: TerrainGrid; simulation: WorldSimulation; vegetation: VegetationState; organisms: OrganismState } {
  const buffers = createSimulationBuffers(grid.width, grid.height);
  let next = simulation;
  let plants = vegetation;
  let animals = organisms;
  for (let index = 0; index < ticks; index += 1) {
    next = stepSimulation({ simulation: next, grid, buffers, rules: TEMPERATE_FOREST_SIMULATION }).simulation;
    if (next.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
      plants = stepVegetation(plants, grid, next).state;
      if (animals.entities.length > 0) {
        const outcome = stepOrganisms(animals, plants, grid, next);
        animals = outcome.organisms;
        plants = outcome.vegetation;
      }
    }
  }
  return { grid, simulation: next, vegetation: plants, organisms: animals };
}

describe('offline catch-up processor', () => {
  it('matches foreground simulation for identical state and ticks', async () => {
    const offline = buildWorld();
    const online = buildWorld();
    const result = await processCatchUp({
      ...offline,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: TEMPERATE_FOREST_SIMULATION,
      requestedTicks: 72,
      batchSize: 8,
    });
    const expected = foreground(online.grid, online.simulation, online.vegetation, online.organisms, 72);

    expect(result.status).toBe('complete');
    expect(result.completedTicks).toBe(72);
    expect(result.simulation).toEqual(expected.simulation);
    expect(hashTerrainGrid(result.grid)).toBe(hashTerrainGrid(expected.grid));
    expect(result.vegetation.stats).toEqual(expected.vegetation.stats);
    expect(result.organisms.stats).toEqual(expected.organisms.stats);
    expect(JSON.stringify(result.vegetation.entities)).toBe(
      JSON.stringify(expected.vegetation.entities),
    );
    expect(JSON.stringify(result.organisms.entities)).toBe(
      JSON.stringify(expected.organisms.entities),
    );
  });

  it('produces equivalent outcomes with different batch sizes', async () => {
    const state = buildWorld();
    const small = await processCatchUp({
      ...state,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: TEMPERATE_FOREST_SIMULATION,
      requestedTicks: 48,
      batchSize: 8,
    });
    const large = await processCatchUp({
      ...state,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: TEMPERATE_FOREST_SIMULATION,
      requestedTicks: 48,
      batchSize: 32,
    });
    expect(large.simulation).toEqual(small.simulation);
    expect(hashTerrainGrid(large.grid)).toBe(hashTerrainGrid(small.grid));
    expect(JSON.stringify(large.organisms.entities)).toBe(
      JSON.stringify(small.organisms.entities),
    );
  });

  it('stops only at a batch boundary and resumes to the same result', async () => {
    const reference = buildWorld();
    const interrupted = buildWorld();
    let cancel = false;
    const first = await processCatchUp({
      ...interrupted,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: TEMPERATE_FOREST_SIMULATION,
      requestedTicks: 64,
      batchSize: 8,
      shouldCancel: () => cancel,
      onProgress: (progress) => {
        if (progress.completedTicks >= 32) {
          cancel = true;
        }
      },
    });
    expect(first.status).toBe('cancelled');
    expect(first.completedTicks).toBe(32);
    expect(first.remainingTicks).toBe(32);

    const resumed = await processCatchUp({
      grid: first.grid,
      simulation: first.simulation,
      vegetation: first.vegetation,
      organisms: first.organisms,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: TEMPERATE_FOREST_SIMULATION,
      requestedTicks: first.remainingTicks,
      batchSize: 8,
    });
    const expected = await processCatchUp({
      ...reference,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: TEMPERATE_FOREST_SIMULATION,
      requestedTicks: 64,
      batchSize: 8,
    });

    expect(resumed.simulation).toEqual(expected.simulation);
    expect(hashTerrainGrid(resumed.grid)).toBe(hashTerrainGrid(expected.grid));
    expect(JSON.stringify(resumed.organisms.entities)).toBe(
      JSON.stringify(expected.organisms.entities),
    );
  });

  it('reports actual completed work and no fabricated progress', async () => {
    const state = buildWorld();
    const points: number[] = [];
    const result = await processCatchUp({
      ...state,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: TEMPERATE_FOREST_SIMULATION,
      requestedTicks: 24,
      batchSize: 8,
      onProgress: (progress) => points.push(progress.completedTicks),
    });
    expect(result.completedTicks).toBe(24);
    expect(points).toEqual([8, 16, 24]);
    expect(result.summary.ticks).toBe(24);
  });
});
