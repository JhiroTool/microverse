import { describe, expect, it } from 'vitest';

import { getBiome } from '@/domain/biomes';
import { getSimulationRules } from '@/domain/simulation/rules';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createInitialEnvironment } from '@/engine/environment/initialize';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import { rebuildIntervention } from '@/domain/experiments/interventions';
import {
  defaultExperimentNotes,
  type ExperimentRecord,
  type ScenarioDefinition,
} from '@/domain/experiments/types';
import { executeScenario } from '@/engine/experiments/executor';
import type { ExperimentState } from '@/engine/experiments/state';

const SIZE = 24;
const BIOME = 'temperate_forest' as const;

function baselineState(): ExperimentState {
  const profile = getBiome(BIOME).environment;
  const seed = 4242;
  const generated = generateTerrain({
    seed,
    width: SIZE,
    height: SIZE,
    biomeId: BIOME,
    waterCoveragePercent: profile.climate.defaultWaterCoveragePct,
    vegetationDensityPercent: profile.climate.defaultVegetationDensityPct,
    humidityPercent: profile.climate.defaultHumidityPct,
    temperatureCelsius: profile.climate.defaultTemperatureC,
  });
  const world = {
      id: 'world-1',
      name: 'World',
      biomeId: BIOME,
      seed,
      width: SIZE,
      height: SIZE,
      initialTemperature: profile.climate.defaultTemperatureC,
      initialHumidity: profile.climate.defaultHumidityPct,
      initialWaterCoverage: profile.climate.defaultWaterCoveragePct,
      initialVegetationDensity: profile.climate.defaultVegetationDensityPct,
      initialBiodiversity: 'balanced',
      lifecycleStatus: 'ready',
      schemaVersion: 7,
      generationVersion: 2,
      terrainRevision: 1,
      generatedAt: 1,
      previewRevision: 0,
      preview: null,
      createdAt: 1,
      updatedAt: 1,
      lastOpenedAt: null,
      simulationSchemaVersion: 1,
      simulation: null,
      simulationLoadState: 'none',
      progression: {
        enabled: false,
        rate: 'natural',
        maxHours: 25,
        allowWhilePaused: false,
        accountedThrough: null,
        remainder: 0,
        lastSummary: null,
        manuallyPaused: false,
      },
  };
  const base = createInitialSimulation(world, getSimulationRules(BIOME));
  const simulation = {
    ...base,
    biomeId: BIOME,
    environment: createInitialEnvironment({
      biomeId: BIOME,
      seed,
      tick: base.tick,
      grid: generated.grid,
    }),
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
    diversity: 'low',
    seed,
  });
  return {
    grid: generated.grid,
    simulation,
    vegetation: seeded.vegetation,
    organisms: seeded.organisms,
  };
}

function experiment(overrides: Partial<ExperimentRecord> = {}): ExperimentRecord {
  return {
    id: 'exp-1',
    schemaVersion: 1,
    name: 'Executor test',
    description: '',
    question: 'Does humidity change plant health?',
    hypothesis: '',
    mode: 'controlled',
    status: 'running',
    sourceWorldId: 'world-1',
    baselineSnapshotId: 'snap-1',
    baselineDigest: 'digest',
    biomeId: BIOME,
    baselineTick: 0,
    simulationRulesVersion: 1,
    plannedTicks: 72,
    measurementIntervalTicks: 36,
    outcomeMetrics: ['plantPopulation'],
    weatherPolicy: 'preserve',
    eventFrequency: 'baseline',
    scenarios: [],
    notes: defaultExperimentNotes(),
    createdAt: 1,
    updatedAt: 1,
    completedAt: null,
    parentExperimentId: null,
    ...overrides,
  };
}

function control(): ScenarioDefinition {
  return {
    id: 'control',
    name: 'Control',
    description: '',
    category: 'control',
    variables: [],
    interventions: [],
  };
}

function dry(baseTick = 0): ScenarioDefinition {
  return {
    id: 'dry',
    name: 'Dry',
    description: '',
    category: 'treatment',
    variables: [{ variableId: 'humidity_target', value: 0.2 }],
    interventions: [
      rebuildIntervention('late-change', baseTick + 36, {
        type: 'SetHumidityTarget',
        value: 0.1,
      }),
    ],
  };
}

function experimentAt(baseline: ExperimentState): ExperimentRecord {
  return experiment({ baselineTick: baseline.simulation.tick });
}

async function run(scenario: ScenarioDefinition, baseline: ExperimentState) {
  return executeScenario({
    experiment: experimentAt(baseline),
    scenario,
    baseline,
    rules: getSimulationRules(BIOME),
  });
}

describe('experiment executor', () => {
  it('runs a scenario on the production engine and samples at intervals', async () => {
    const baseline = baselineState();
    const startTick = baseline.simulation.tick;
    const outcome = await run(control(), baseline);
    expect(outcome.status).toBe('completed');
    expect(outcome.completedTicks).toBe(72);
    expect(outcome.state?.simulation.tick).toBe(startTick + 72);
    expect(outcome.samples.map((sample) => sample.tick)).toEqual([
      startTick,
      startTick + 36,
      startTick + 72,
    ]);
    expect(outcome.finalMetrics).not.toBeNull();
    expect(outcome.initialMetrics?.tick).toBe(startTick);
  });

  it('never mutates the immutable baseline or the other branch', async () => {
    const baseline = baselineState();
    const before = JSON.stringify({
      simulation: baseline.simulation,
      organisms: baseline.organisms.stats,
    });
    const first = await run(dry(baseline.simulation.tick), baseline);
    const unchanged = JSON.stringify({
      simulation: baseline.simulation,
      organisms: baseline.organisms.stats,
    });
    expect(unchanged).toBe(before);
    const second = await run(dry(baseline.simulation.tick), baseline);
    expect(JSON.stringify(second.finalMetrics)).toBe(JSON.stringify(first.finalMetrics));
  });

  it('applies interventions only at their tick boundaries', async () => {
    const baseline = baselineState();
    const outcome = await run(dry(baseline.simulation.tick), baseline);
    expect(outcome.interventions[0]?.status).toBe('applied');
    expect(outcome.interventions[0]?.outcome).toBeNull();
    expect(outcome.eventTotals.interventionsApplied).toBe(1);
  });

  it('produces different final conditions for a humidity treatment', async () => {
    const baseline = baselineState();
    const controlled = await run(control(), baseline);
    const treated = await run(dry(baseline.simulation.tick), baseline);
    expect(treated.finalMetrics?.environmental.humidityPct).not.toBe(
      controlled.finalMetrics?.environmental.humidityPct,
    );
  });

  it('pauses before a tick and resumes from the returned state', async () => {
    const baseline = baselineState();
    let pause = true;
    const startTick = baseline.simulation.tick;
    const paused = await executeScenario({
      experiment: experimentAt(baseline),
      scenario: control(),
      baseline,
      rules: getSimulationRules(BIOME),
      callbacks: { shouldPause: () => pause },
    });
    expect(paused.status).toBe('paused');
    expect(paused.completedTicks).toBe(0);
    expect(paused.state).not.toBeNull();
    pause = false;
    const resumed = await executeScenario({
      experiment: experimentAt(baseline),
      scenario: control(),
      baseline,
      rules: getSimulationRules(BIOME),
      startState: paused.state ?? undefined,
      startTick: paused.state?.simulation.tick,
      completedTicks: paused.completedTicks,
    });
    expect(resumed.status).toBe('completed');
    expect(resumed.completedTicks).toBe(72);
    expect(resumed.state?.simulation.tick).toBe(startTick + 72);
  });

  it('cancels without committing a partial measurement as final', async () => {
    const baseline = baselineState();
    const startTick = baseline.simulation.tick;
    const outcome = await executeScenario({
      experiment: experimentAt(baseline),
      scenario: control(),
      baseline,
      rules: getSimulationRules(BIOME),
      callbacks: { shouldCancel: () => true },
    });
    expect(outcome.status).toBe('cancelled');
    expect(outcome.completedTicks).toBe(0);
    expect(outcome.state?.simulation.tick).toBe(startTick);
  });

  it('enforces the shared weather policy for every branch', async () => {
    const baseline = baselineState();
    const outcome = await executeScenario({
      experiment: experiment({
        baselineTick: baseline.simulation.tick,
        weatherPolicy: 'disable_autonomous',
        eventFrequency: 'disabled',
      }),
      scenario: control(),
      baseline,
      rules: getSimulationRules(BIOME),
    });
    expect(outcome.status).toBe('completed');
    expect(outcome.state?.simulation.environment?.autonomousWeather).toBe(false);
    expect(outcome.state?.simulation.environment?.eventFrequency).toBe('disabled');
  });
});
