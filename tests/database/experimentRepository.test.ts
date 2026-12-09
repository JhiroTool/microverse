import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runMigrations } from '@/database/migrations';
import {
  createExperiment,
  deleteExperiment,
  ExperimentLoadError,
  getExperiment,
  getScenarios,
  listExperiments,
  saveScenarioCheckpoint,
  saveScenarioResult,
  updateExperimentMetadata,
  updateExperimentStatus,
} from '@/database/repositories/experimentRepository';
import {
  defaultExperimentNotes,
  emptyEventTotals,
  type ExperimentRecord,
  type ScenarioDefinition,
  type ScenarioRecord,
} from '@/domain/experiments/types';
import { createTestDatabase, type TestDatabase } from '../helpers/sqlite';
import { makeMetrics } from '../helpers/analyticsFixtures';

let database: TestDatabase;

vi.mock('@/database/client', () => ({
  getDatabase: async () => database,
}));

function definition(id: string, category: 'control' | 'treatment'): ScenarioDefinition {
  return {
    id,
    name: id,
    description: '',
    category,
    variables: category === 'treatment' ? [{ variableId: 'humidity_target', value: 0.3 }] : [],
    interventions: [],
  };
}

function experiment(): ExperimentRecord {
  return {
    id: 'exp-1',
    schemaVersion: 1,
    name: 'Persistence test',
    description: '',
    question: 'Does humidity change growth?',
    hypothesis: '',
    mode: 'controlled',
    status: 'ready',
    sourceWorldId: 'world-1',
    baselineSnapshotId: 'snap-1',
    baselineDigest: 'digest',
    biomeId: 'temperate_forest',
    baselineTick: 36,
    simulationRulesVersion: 1,
    plannedTicks: 288,
    measurementIntervalTicks: 36,
    outcomeMetrics: ['plantPopulation'],
    weatherPolicy: 'preserve',
    eventFrequency: 'baseline',
    scenarios: [definition('control', 'control'), definition('dry', 'treatment')],
    notes: defaultExperimentNotes(),
    createdAt: 10,
    updatedAt: 10,
    completedAt: null,
    parentExperimentId: null,
  };
}

function scenarioRow(id: string, category: 'control' | 'treatment'): ScenarioRecord {
  return {
    id,
    experimentId: 'exp-1',
    name: id,
    description: '',
    category,
    status: 'pending',
    variables: category === 'treatment' ? [{ variableId: 'humidity_target', value: 0.3 }] : [],
    interventions: [],
    completedTicks: 0,
    targetTicks: 288,
    checkpointTick: 0,
    initialMetrics: null,
    postInterventionMetrics: null,
    finalMetrics: null,
    samples: [],
    eventTotals: emptyEventTotals(),
    error: null,
    preview: null,
    updatedAt: 10,
    finalState: null,
    checkpointState: null,
    runGeneration: 0,
  };
}

beforeEach(async () => {
  database = createTestDatabase();
  await runMigrations(database as never);
});

describe('experiment repository', () => {
  it('creates and reads a configuration with its scenarios', async () => {
    await createExperiment(experiment(), [
      scenarioRow('control', 'control'),
      scenarioRow('dry', 'treatment'),
    ]);
    const stored = await getExperiment('exp-1');
    expect(stored?.name).toBe('Persistence test');
    expect(stored?.status).toBe('ready');
    expect(stored?.outcomeMetrics).toEqual(['plantPopulation']);
    expect(stored?.notes).toEqual(defaultExperimentNotes());
    expect(stored?.scenarios.map((entry) => entry.id)).toEqual(['control', 'dry']);
    const scenarios = await getScenarios('exp-1');
    expect(scenarios.map((entry) => entry.status)).toEqual(['pending', 'pending']);
    expect((await listExperiments()).length).toBe(1);
  });

  it('keeps checkpoints monotonic and rejects stale writes', async () => {
    await createExperiment(experiment(), [
      scenarioRow('control', 'control'),
      scenarioRow('dry', 'treatment'),
    ]);
    const checkpoint = {
      experimentId: 'exp-1',
      scenarioId: 'control',
      status: 'running' as const,
      interventions: [],
      checkpointState: '{}',
      samples: [],
      eventTotals: emptyEventTotals(),
    };
    await saveScenarioCheckpoint({ ...checkpoint, completedTicks: 96, updatedAt: 20 });
    await expect(
      saveScenarioCheckpoint({ ...checkpoint, completedTicks: 48, updatedAt: 21 }),
    ).rejects.toBeInstanceOf(ExperimentLoadError);
    await saveScenarioCheckpoint({ ...checkpoint, completedTicks: 144, updatedAt: 22 });
    const scenarios = await getScenarios('exp-1');
    expect(scenarios.find((entry) => entry.id === 'control')?.completedTicks).toBe(144);
  });

  it('saves results and immutable completed metadata', async () => {
    await createExperiment(experiment(), [
      scenarioRow('control', 'control'),
      scenarioRow('dry', 'treatment'),
    ]);
    const metrics = makeMetrics({ tick: 324, simulatedDay: 3 });
    await saveScenarioResult({
      experimentId: 'exp-1',
      scenarioId: 'control',
      status: 'completed',
      completedTicks: 288,
      interventions: [],
      initialMetrics: metrics,
      postInterventionMetrics: metrics,
      finalMetrics: metrics,
      samples: [{ tick: 324, metrics }],
      eventTotals: { ...emptyEventTotals(), organismBirths: 4 },
      error: null,
      preview: '[]',
      finalState: '{}',
      checkpointState: null,
      updatedAt: 30,
    });
    const control = (await getScenarios('exp-1')).find((entry) => entry.id === 'control');
    expect(control?.status).toBe('completed');
    expect(control?.finalMetrics?.vegetation.living).toBe(metrics.vegetation.living);
    expect(control?.eventTotals.organismBirths).toBe(4);

    await updateExperimentStatus('exp-1', 'completed', 40, 40);
    await expect(
      updateExperimentMetadata('exp-1', { hypothesis: 'late' }, 42),
    ).rejects.toBeInstanceOf(ExperimentLoadError);
    await updateExperimentMetadata(
      'exp-1',
      { notes: { ...defaultExperimentNotes(), observations: 'kept' } },
      43,
      true,
    );
    const stored = await getExperiment('exp-1');
    expect(stored?.status).toBe('completed');
    expect(stored?.notes.observations).toBe('kept');
  });

  it('deletes the experiment and its scenario rows', async () => {
    await createExperiment(experiment(), [
      scenarioRow('control', 'control'),
      scenarioRow('dry', 'treatment'),
    ]);
    expect(await deleteExperiment('exp-1')).toBe(true);
    expect(await getExperiment('exp-1')).toBeNull();
    expect(await getScenarios('exp-1')).toEqual([]);
  });
});
