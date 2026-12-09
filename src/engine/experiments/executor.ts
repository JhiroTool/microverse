import type { WorldMetrics } from '@/domain/analytics/types';
import type {
  ExperimentIntervention,
  ExperimentRecord,
  ExperimentSample,
  ExperimentEventTotals,
  ScenarioDefinition,
} from '@/domain/experiments/types';
import { emptyEventTotals } from '@/domain/experiments/types';
import { buildTreatmentCommands, orderedInterventions } from '@/domain/experiments/interventions';
import type { SimulationCommand } from '@/engine/simulation/commands';
import { applySimulationCommand } from '@/engine/simulation/commands';
import type { SimulationRules } from '@/domain/simulation/rules';
import type { SimulationBuffers } from '@/engine/simulation/step';
import { createSimulationBuffers } from '@/engine/simulation/step';
import { processCatchUp } from '@/engine/offline/catchUp';
import { computeWorldMetrics } from '@/engine/analytics/metrics';
import type { ExperimentState } from './state';
import { cloneExperimentState, encodeExperimentState } from './state';

export interface ScenarioExecutionCallbacks {
  shouldPause?: () => boolean;
  shouldCancel?: () => boolean;
  onProgress?: (progress: {
    scenarioId: string;
    completedTicks: number;
    targetTicks: number;
  }) => void;
  onSample?: (sample: ExperimentSample) => void;
  onCheckpoint?: (
    state: ExperimentState,
    completedTicks: number,
    interventions: ExperimentIntervention[],
  ) => Promise<void> | void;
}

export interface ScenarioExecutionResult {
  status: 'completed' | 'paused' | 'cancelled' | 'failed';
  state: ExperimentState | null;
  completedTicks: number;
  samples: ExperimentSample[];
  eventTotals: ExperimentEventTotals;
  interventions: ExperimentIntervention[];
  initialMetrics: WorldMetrics | null;
  postInterventionMetrics: WorldMetrics | null;
  finalMetrics: WorldMetrics | null;
  error: string | null;
}

function metricsFor(state: ExperimentState): WorldMetrics {
  return computeWorldMetrics(
    state.grid,
    state.simulation,
    state.vegetation,
    state.organisms,
  );
}

function countsFor(state: ExperimentState): ExperimentEventTotals {
  return {
    organismBirths: state.organisms.stats.births,
    organismDeaths: state.organisms.stats.deaths,
    plantDeaths: state.vegetation.stats.dead,
    speciesExtinctions: state.organisms.events.filter(
      (event) => event.type === 'species_extinct',
    ).length,
    interventionsApplied: 0,
  };
}

function delta(after: ExperimentEventTotals, before: ExperimentEventTotals): ExperimentEventTotals {
  return {
    organismBirths: Math.max(0, after.organismBirths - before.organismBirths),
    organismDeaths: Math.max(0, after.organismDeaths - before.organismDeaths),
    plantDeaths: Math.max(0, after.plantDeaths - before.plantDeaths),
    speciesExtinctions: Math.max(0, after.speciesExtinctions - before.speciesExtinctions),
    interventionsApplied: after.interventionsApplied,
  };
}

function applyCommand(
  state: ExperimentState,
  command: SimulationCommand,
  rules: SimulationRules,
): string | null {
  try {
    state.simulation = applySimulationCommand(state.simulation, command, rules);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'That experiment command is not valid.';
  }
}

function applySharedPolicies(
  state: ExperimentState,
  experiment: ExperimentRecord,
  rules: SimulationRules,
): string | null {
  if (experiment.weatherPolicy === 'disable_autonomous') {
    const issue = applyCommand(
      state,
      { type: 'SetAutonomousWeather', enabled: false },
      rules,
    );
    if (issue) {
      return issue;
    }
  } else if (experiment.weatherPolicy === 'fixed_clear') {
    for (const command of [
      { type: 'SetAutonomousWeather', enabled: false },
      { type: 'ClearWeatherOverride' },
      { type: 'StopRain' },
    ] satisfies SimulationCommand[]) {
      const issue = applyCommand(state, command, rules);
      if (issue) {
        return issue;
      }
    }
  }
  if (experiment.eventFrequency === 'disabled') {
    const issue = applyCommand(state, { type: 'SetEventFrequency', frequency: 'disabled' }, rules);
    if (issue) {
      return issue;
    }
  }
  return null;
}

/**
 * Runs one scenario from an immutable baseline with the production fixed-step
 * engine. Interventions are applied at exact simulation-tick boundaries; no
 * biological growth is multiplied or skipped.
 */
export async function executeScenario(input: {
  experiment: ExperimentRecord;
  scenario: ScenarioDefinition;
  baseline: ExperimentState;
  rules: SimulationRules;
  startState?: ExperimentState;
  startTick?: number;
  completedTicks?: number;
  callbacks?: ScenarioExecutionCallbacks;
}): Promise<ScenarioExecutionResult> {
  const { experiment, scenario, rules } = input;
  const state = cloneExperimentState(input.startState ?? input.baseline);
  const targetTick = experiment.baselineTick + experiment.plannedTicks;
  const startTick = input.startTick ?? state.simulation.tick;
  let completedTicks = Math.max(0, input.completedTicks ?? startTick - experiment.baselineTick);
  const samples: ExperimentSample[] = [];
  let initialMetrics: WorldMetrics | null = null;
  let postInterventionMetrics: WorldMetrics | null = null;
  const startingCounts = countsFor(state);
  const interventions: ExperimentIntervention[] = orderedInterventions(scenario.interventions).map((entry) => ({
    ...entry,
    status: entry.status === 'applied' ? 'applied' : 'pending',
  }));
  let interventionsApplied = 0;

  if (!input.startState) {
    initialMetrics = metricsFor(state);
    samples.push({ tick: state.simulation.tick, metrics: initialMetrics });
    const policyIssue = applySharedPolicies(state, experiment, rules);
    if (policyIssue) {
      return {
        status: 'failed',
        state,
        completedTicks,
        samples,
        eventTotals: emptyEventTotals(),
        interventions,
        initialMetrics,
        postInterventionMetrics: null,
        finalMetrics: null,
        error: policyIssue,
      };
    }
    for (const command of buildTreatmentCommands(scenario)) {
      const issue = applyCommand(state, command, rules);
      if (issue) {
        return {
          status: 'failed',
          state,
          completedTicks,
          samples,
          eventTotals: emptyEventTotals(),
          interventions,
          initialMetrics,
          postInterventionMetrics: null,
          finalMetrics: null,
          error: issue,
        };
      }
    }
  } else {
    initialMetrics = metricsFor(state);
    samples.push({ tick: state.simulation.tick, metrics: initialMetrics });
  }
  postInterventionMetrics = metricsFor(state);

  const buffers: SimulationBuffers = createSimulationBuffers(state.grid.width, state.grid.height);
  let lastSampleTick = -1;
  let nextInterventionIndex = 0;

  const callbacks = input.callbacks;
  try {
    while (state.simulation.tick < targetTick) {
      if (callbacks?.shouldCancel?.()) {
        return finish('cancelled', null);
      }
      if (callbacks?.shouldPause?.()) {
        return finish('paused', null);
      }

      // Apply every intervention whose tick has arrived, in stable order.
      let due = interventions[nextInterventionIndex];
      while (due !== undefined && due.tick <= state.simulation.tick) {
        const intervention = due;
        if (intervention.status === 'pending') {
          const issue = applyCommand(state, intervention.command, rules);
          intervention.status = issue ? 'failed' : 'applied';
          intervention.outcome = issue;
          if (!issue) {
            interventionsApplied += 1;
          }
        }
        nextInterventionIndex += 1;
        due = interventions[nextInterventionIndex];
      }

      const nextIntervention = interventions
        .slice(nextInterventionIndex)
        .find((intervention) => intervention.tick > state.simulation.tick);
      const stopTick = Math.min(
        targetTick,
        nextIntervention?.tick ?? targetTick,
      );
      const requested = stopTick - state.simulation.tick;
      if (requested > 0) {
        const segmentBase = completedTicks;
        const outcome = await processCatchUp({
          grid: state.grid,
          simulation: state.simulation,
          vegetation: state.vegetation,
          organisms: state.organisms,
          buffers,
          rules,
          requestedTicks: requested,
          batchSize: 48,
          shouldCancel: () => Boolean(callbacks?.shouldCancel?.() || callbacks?.shouldPause?.()),
          onProgress: (progress) => {
            callbacks?.onProgress?.({
              scenarioId: scenario.id,
              completedTicks: segmentBase + progress.completedTicks,
              targetTicks: experiment.plannedTicks,
            });
          },
          onSampleBoundary: ({ simulation, grid, vegetation, organisms }) => {
            if (simulation.tick % experiment.measurementIntervalTicks !== 0) {
              return;
            }
            if (simulation.tick === lastSampleTick) {
              return;
            }
            lastSampleTick = simulation.tick;
            const metrics = computeWorldMetrics(grid, simulation, vegetation, organisms);
            const sample = { tick: simulation.tick, metrics };
            samples.push(sample);
            callbacks?.onSample?.(sample);
          },
          onCheckpoint: async (checkpoint) => {
            completedTicks = Math.max(completedTicks, segmentBase + checkpoint.completedTicks);
            if (callbacks?.onCheckpoint) {
              await callbacks.onCheckpoint(
                {
                  grid: checkpoint.grid,
                  simulation: checkpoint.simulation,
                  vegetation: checkpoint.vegetation,
                  organisms: checkpoint.organisms,
                },
                segmentBase + checkpoint.completedTicks,
                interventions,
              );
            }
          },
        });

        state.grid = outcome.grid;
        state.simulation = outcome.simulation;
        state.vegetation = outcome.vegetation;
        state.organisms = outcome.organisms;
        completedTicks = Math.max(completedTicks, segmentBase + outcome.completedTicks);
        if (outcome.status === 'failed') {
          return finish('failed', outcome.error ?? 'The simulation produced invalid state.');
        }
        if (outcome.status === 'cancelled') {
          if (callbacks?.shouldCancel?.()) {
            return finish('cancelled', null);
          }
          return finish('paused', null);
        }
      }

      if (state.simulation.tick >= targetTick) {
        break;
      }
    }

    // Interventions exactly at the final tick still belong to this run.
    let remaining = interventions[nextInterventionIndex];
    while (remaining !== undefined) {
      const intervention = remaining;
      if (intervention.tick <= targetTick && intervention.status === 'pending') {
        const issue = applyCommand(state, intervention.command, rules);
        intervention.status = issue ? 'failed' : 'applied';
        intervention.outcome = issue;
        if (!issue) {
          interventionsApplied += 1;
        }
      }
      nextInterventionIndex += 1;
      remaining = interventions[nextInterventionIndex];
    }

    return finish('completed', null);
  } catch (error) {
    return finish(
      'failed',
      error instanceof Error ? error.message : 'The experiment could not complete.',
    );
  }

  function finish(
    status: ScenarioExecutionResult['status'],
    error: string | null,
  ): ScenarioExecutionResult {
    const finalMetrics = metricsFor(state);
    const eventTotals = {
      ...delta(countsFor(state), startingCounts),
      interventionsApplied,
    };
    if (samples.length === 0 || samples[samples.length - 1]?.tick !== state.simulation.tick) {
      samples.push({ tick: state.simulation.tick, metrics: finalMetrics });
    }
    if (status === 'completed') {
      completedTicks = experiment.plannedTicks;
    }
    return {
      status,
      state,
      completedTicks,
      samples,
      eventTotals,
      interventions,
      initialMetrics,
      postInterventionMetrics,
      finalMetrics,
      error,
    };
  }
}

/** Convenience for callers that only need the encoded checkpoint. */
export function encodeScenarioState(state: ExperimentState): string {
  return encodeExperimentState(state);
}
