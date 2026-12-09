import { describe, expect, it } from 'vitest';

import { BIOLOGICAL_INTERVAL_TICKS } from '@/domain/vegetation/types';
import { hashTerrainGrid } from '@/domain/terrain/grid';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { VegetationState } from '@/domain/vegetation/types';
import type { OrganismState } from '@/domain/organisms/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import { createSamplingSession } from '@/engine/analytics/sampling';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import { stepOrganisms } from '@/engine/organisms/step';
import { TEMPERATE_FOREST_SIMULATION } from '@/domain/simulation/rules';
import { processCatchUp } from '@/engine/offline/catchUp';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createSimulationBuffers, stepSimulation } from '@/engine/simulation/step';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { stepVegetation } from '@/engine/vegetation/biology';

const SIZE = 24;

function buildWorld() {
  const { grid } = generateTerrain({
    seed: 808,
    width: SIZE,
    height: SIZE,
    biomeId: 'temperate_forest',
    waterCoveragePercent: 15,
    vegetationDensityPercent: 40,
    humidityPercent: 60,
    temperatureCelsius: 18,
  });
  const simulation = createInitialSimulation({
    seed: 808,
    initialTemperature: 18,
    initialHumidity: 60,
    biomeId: 'temperate_forest',
  });
  let vegetation = createInitialVegetation({
    grid,
    simulation,
    densityPercent: 40,
    seed: 808,
  });
  const seeded = createInitialOrganisms({
    grid,
    vegetation,
    simulation,
    diversity: 'low',
    seed: 909,
  });
  vegetation = seeded.vegetation;
  return { grid, simulation, vegetation, organisms: seeded.organisms };
}

interface RunResult {
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
  sampleTicks: number[];
}

function run(ticks: number, observe: boolean): RunResult {
  const state = buildWorld();
  let simulation = state.simulation;
  let vegetation = state.vegetation;
  let organisms = state.organisms;
  const buffers = createSimulationBuffers(SIZE, SIZE);
  const sampler = observe ? createSamplingSession({ lastTick: -1 }) : null;
  const sampleTicks: number[] = [];

  for (let index = 0; index < ticks; index += 1) {
    simulation = stepSimulation({
      simulation,
      grid: state.grid,
      buffers,
      rules: TEMPERATE_FOREST_SIMULATION,
    }).simulation;
    if (simulation.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
      const biological = stepVegetation(vegetation, state.grid, simulation);
      vegetation = biological.state;
      if (organisms.entities.length > 0) {
        const ecological = stepOrganisms(organisms, vegetation, state.grid, simulation);
        organisms = ecological.organisms;
        vegetation = ecological.vegetation;
      }
    }
    if (sampler && simulation.tick % 36 === 0) {
      const sample = sampler.capture(state.grid, simulation, vegetation, organisms);
      if (sample) {
        sampleTicks.push(sample.tick);
      }
    }
  }

  return { grid: state.grid, simulation, vegetation, organisms, sampleTicks };
}

describe('foreground and offline sampling equivalence', () => {
  it('records the same complete-state observations at the same simulated boundaries', async () => {
    const offlineState = buildWorld();
    const offlineSampler = createSamplingSession({ lastTick: offlineState.simulation.tick });
    const offlineDrafts: unknown[] = [];
    await processCatchUp({
      ...offlineState,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: TEMPERATE_FOREST_SIMULATION,
      requestedTicks: 72,
      batchSize: 12,
      onSampleBoundary: ({ grid, simulation, vegetation, organisms }) => {
        const draft = offlineSampler.capture(grid, simulation, vegetation, organisms);
        if (draft) {
          offlineDrafts.push(draft);
        }
      },
    });

    const foregroundState = buildWorld();
    const foregroundSampler = createSamplingSession({
      lastTick: foregroundState.simulation.tick,
    });
    const foregroundDrafts: unknown[] = [];
    let simulation = foregroundState.simulation;
    let vegetation = foregroundState.vegetation;
    let organisms = foregroundState.organisms;
    const buffers = createSimulationBuffers(SIZE, SIZE);
    for (let index = 0; index < 72; index += 1) {
      simulation = stepSimulation({
        simulation,
        grid: foregroundState.grid,
        buffers,
        rules: TEMPERATE_FOREST_SIMULATION,
      }).simulation;
      if (simulation.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
        const biological = stepVegetation(vegetation, foregroundState.grid, simulation);
        vegetation = biological.state;
        if (organisms.entities.length > 0) {
          const ecological = stepOrganisms(organisms, vegetation, foregroundState.grid, simulation);
          organisms = ecological.organisms;
          vegetation = ecological.vegetation;
        }
      }
      if (simulation.tick % 36 === 0) {
        const draft = foregroundSampler.capture(
          foregroundState.grid,
          simulation,
          vegetation,
          organisms,
        );
        if (draft) {
          foregroundDrafts.push(draft);
        }
      }
    }

    expect(offlineDrafts).toHaveLength(2);
    expect(offlineDrafts).toEqual(foregroundDrafts);
  });
});

describe('analytics determinism isolation', () => {
  it('produces identical ecological outcomes with and without observation sampling', () => {
    const without = run(72, false);
    const withAnalytics = run(72, true);

    expect(withAnalytics.sampleTicks).toEqual([72, 108]);
    expect(withAnalytics.simulation).toEqual(without.simulation);
    expect(hashTerrainGrid(withAnalytics.grid)).toBe(hashTerrainGrid(without.grid));
    expect(JSON.stringify(withAnalytics.vegetation.entities)).toBe(
      JSON.stringify(without.vegetation.entities),
    );
    expect(JSON.stringify(withAnalytics.organisms.entities)).toBe(
      JSON.stringify(without.organisms.entities),
    );
    expect(withAnalytics.vegetation.rngState).toBe(without.vegetation.rngState);
    expect(withAnalytics.organisms.rngState).toBe(without.organisms.rngState);
    expect(withAnalytics.vegetation.stats).toEqual(without.vegetation.stats);
    expect(withAnalytics.organisms.stats).toEqual(without.organisms.stats);
  });

  it('does not duplicate sample boundaries when the same completed tick is observed again', () => {
    const state = buildWorld();
    const sampler = createSamplingSession({ lastTick: -1 });
    const first = sampler.capture(state.grid, state.simulation, state.vegetation, state.organisms);
    const duplicate = sampler.capture(state.grid, state.simulation, state.vegetation, state.organisms);
    expect(first?.tick).toBe(36);
    expect(duplicate).toBeNull();
  });
});
