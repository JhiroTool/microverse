import { describe, expect, it } from 'vitest';

import { makeMetrics } from '../helpers/analyticsFixtures';
import {
  MAX_EXPERIMENT_DAYS,
  canTransition,
  defaultExperimentNotes,
  emptyEventTotals,
  type ExperimentDraft,
  type ExperimentRecord,
  type ScenarioDefinition,
  type ScenarioRecord,
} from '@/domain/experiments/types';
import { validateExperimentDraft } from '@/domain/experiments/validation';
import { validateVariableValue } from '@/domain/experiments/variables';
import {
  buildTreatmentCommands,
  orderedInterventions,
  rebuildIntervention,
  validateInterventionCommand,
} from '@/domain/experiments/interventions';
import { buildComparisonRows } from '@/engine/experiments/comparison';

function scenario(
  id: string,
  category: 'control' | 'treatment',
  overrides: Partial<ScenarioDefinition> = {},
): ScenarioDefinition {
  return {
    id,
    name: id,
    description: '',
    category,
    variables: [],
    interventions: [],
    ...overrides,
  };
}

function draft(overrides: Partial<ExperimentDraft> = {}): ExperimentDraft {
  return {
    name: 'Humidity and growth',
    description: '',
    question: 'Does lower humidity reduce plant health?',
    hypothesis: 'Lower humidity stresses plants.',
    mode: 'controlled',
    sourceWorldId: 'world-1',
    baselineSnapshotId: null,
    plannedTicks: 7 * 144,
    measurementIntervalTicks: 36,
    outcomeMetrics: ['plantPopulation', 'plantHealth'],
    weatherPolicy: 'preserve',
    eventFrequency: 'baseline',
    scenarios: [scenario('control', 'control'), scenario('dry', 'treatment', {
      variables: [{ variableId: 'humidity_target', value: 0.3 }],
    })],
    ...overrides,
  };
}

function experiment(overrides: Partial<ExperimentRecord> = {}): ExperimentRecord {
  return {
    id: 'exp-1',
    schemaVersion: 1,
    name: 'Humidity and growth',
    description: '',
    question: 'Does lower humidity reduce plant health?',
    hypothesis: 'Lower humidity stresses plants.',
    mode: 'controlled',
    status: 'completed',
    sourceWorldId: 'world-1',
    baselineSnapshotId: 'snap-1',
    baselineDigest: 'digest',
    biomeId: 'temperate_forest',
    baselineTick: 0,
    simulationRulesVersion: 1,
    plannedTicks: 7 * 144,
    measurementIntervalTicks: 36,
    outcomeMetrics: ['plantPopulation', 'plantHealth'],
    weatherPolicy: 'preserve',
    eventFrequency: 'baseline',
    scenarios: [],
    notes: defaultExperimentNotes(),
    createdAt: 1,
    updatedAt: 2,
    completedAt: 2,
    parentExperimentId: null,
    ...overrides,
  };
}

function record(
  id: string,
  category: 'control' | 'treatment',
  values: { plants: number; health: number | null },
): ScenarioRecord {
  const metrics = makeMetrics({
    tick: 144,
    simulatedDay: 2,
    vegetation: { living: values.plants, averageHealthPct: values.health },
  });
  return {
    id,
    experimentId: 'exp-1',
    name: id,
    description: '',
    category,
    status: 'completed',
    variables: [],
    interventions: [],
    completedTicks: 144,
    targetTicks: 144,
    checkpointTick: 144,
    initialMetrics: makeMetrics({ tick: 0, simulatedDay: 1 }),
    postInterventionMetrics: metrics,
    finalMetrics: metrics,
    samples: [],
    eventTotals: emptyEventTotals(),
    error: null,
    preview: null,
    updatedAt: 1,
    finalState: null,
    checkpointState: null,
    runGeneration: 1,
  };
}

describe('experiment validation', () => {
  it('accepts a control with one treatment', () => {
    expect(validateExperimentDraft(draft()).ok).toBe(true);
  });

  it('requires exactly one control and at least one treatment', () => {
    const noTreatment = draft({
      scenarios: [scenario('control', 'control'), scenario('control-2', 'control')],
    });
    expect(validateExperimentDraft(noTreatment).ok).toBe(false);
    const twoControls = draft({
      scenarios: [scenario('control', 'control'), scenario('control-2', 'control')],
    });
    expect(validateExperimentDraft(twoControls).issues.some((issue) => issue.field === 'scenarios')).toBe(
      true,
    );
  });

  it('rejects treatments with no modified variable in controlled mode', () => {
    const result = validateExperimentDraft(
      draft({ scenarios: [scenario('control', 'control'), scenario('same', 'treatment')] }),
    );
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.message.includes('no modified variable'))).toBe(true);
  });

  it('bounds duration, interval and metric selection', () => {
    expect(validateExperimentDraft(draft({ plannedTicks: 143 })).ok).toBe(false);
    expect(validateExperimentDraft(draft({ plannedTicks: MAX_EXPERIMENT_DAYS * 144 + 1 })).ok).toBe(
      false,
    );
    expect(validateExperimentDraft(draft({ measurementIntervalTicks: 12 })).ok).toBe(false);
    expect(validateExperimentDraft(draft({ outcomeMetrics: [] })).ok).toBe(false);
  });

  it('rejects interventions outside the planned duration', () => {
    const withIntervention = draft({
      scenarios: [
        scenario('control', 'control'),
        scenario('dry', 'treatment', {
          variables: [{ variableId: 'humidity_target', value: 0.3 }],
          interventions: [
            rebuildIntervention('late', 7 * 144 + 1, {
              type: 'SetHumidityTarget',
              value: 0.2,
            }),
          ],
        }),
      ],
    });
    expect(validateExperimentDraft(withIntervention).ok).toBe(false);
  });
});

describe('experiment variables and interventions', () => {
  it('validates every exposed variable against its range', () => {
    expect(validateVariableValue({ variableId: 'humidity_target', value: 0.5 })).toBeNull();
    expect(validateVariableValue({ variableId: 'humidity_target', value: 4 })).not.toBeNull();
    expect(validateVariableValue({ variableId: 'sunlight_modifier', value: 1.2 })).toBeNull();
    expect(validateVariableValue({ variableId: 'seasons_enabled', value: 'yes' })).not.toBeNull();
    expect(
      validateVariableValue({ variableId: 'event_frequency', value: 'sometimes' }),
    ).not.toBeNull();
  });

  it('builds treatment commands in registry order, not insertion order', () => {
    const commands = buildTreatmentCommands(
      scenario('t', 'treatment', {
        variables: [
          { variableId: 'sunlight_modifier', value: 1.2 },
          { variableId: 'humidity_target', value: 0.3 },
        ],
      }),
    );
    expect(commands.map((command) => command.type)).toEqual([
      'SetHumidityTarget',
      'SetSunlightModifier',
    ]);
  });

  it('orders same-tick interventions by insertion position', () => {
    const ordered = orderedInterventions([
      rebuildIntervention('b', 36, { type: 'SetHumidityTarget', value: 0.4 }),
      rebuildIntervention('a', 36, { type: 'SetHumidityTarget', value: 0.2 }),
      rebuildIntervention('c', 12, { type: 'SetHumidityTarget', value: 0.1 }),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual(['c', 'b', 'a']);
  });

  it('allows only the experiment command subset', () => {
    expect(validateInterventionCommand({ type: 'SetHumidityTarget', value: 0.4 })).toBeNull();
    expect(validateInterventionCommand({ type: 'SetHumidityTarget', value: Number.NaN })).not.toBeNull();
    expect(
      validateInterventionCommand({ type: 'DeleteWorld' } as never),
    ).not.toBeNull();
  });

  it('describes lifecycle transitions and rejects direct completion of a draft', () => {
    expect(canTransition('running', 'completed')).toBe(true);
    expect(canTransition('completed', 'running')).toBe(false);
    expect(canTransition('draft', 'archived')).toBe(true);
    expect(canTransition('archived', 'ready')).toBe(false);
  });
});

describe('experiment comparison', () => {
  it('reports treatment differences against the control with safe percentages', () => {
    const scenarios = [
      record('control', 'control', { plants: 20, health: 80 }),
      record('dry', 'treatment', { plants: 15, health: 50 }),
    ];
    const rows = buildComparisonRows(experiment(), scenarios);
    const plants = rows.find((row) => row.metricId === 'plantPopulation');
    expect(plants?.values.map((value) => value.value)).toEqual([20, 15]);
    expect(plants?.controlDifference).toBe(-5);
    expect(plants?.percentageDifference).toBe(-25);
    const health = rows.find((row) => row.metricId === 'plantHealth');
    expect(health?.controlDifference).toBe(-30);
  });

  it('leaves percentages undefined when the control is zero', () => {
    const rows = buildComparisonRows(experiment({ outcomeMetrics: ['plantPopulation'] }), [
      record('control', 'control', { plants: 0, health: null }),
      record('dry', 'treatment', { plants: 5, health: 50 }),
    ]);
    expect(rows[0]?.controlDifference).toBe(5);
    expect(rows[0]?.percentageDifference).toBeNull();
  });
});
