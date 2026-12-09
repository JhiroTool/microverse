import type { WorldConfig } from '@/domain/world/types';
import type {
  ExperimentBaselineInfo,
} from './experimentBaselineService';
import {
  decodeScenarioState,
  encodeBaselineState,
  loadBaselineState,
} from './experimentBaselineService';
import {
  MAX_EXPERIMENTS,
  MAX_INTERVENTIONS_PER_SCENARIO,
  MAX_SCENARIOS,
  canTransition,
  defaultExperimentNotes,
  emptyEventTotals,
  isExperimentStatus,
  isScenarioCategory,
  isScenarioStatus,
  isWeatherPolicy,
  type ExperimentDraft,
  type ExperimentNotes,
  type ExperimentRecord,
  type ExperimentSample,
  type ExperimentStatus,
  type ScenarioDefinition,
  type ScenarioRecord,
  type ScenarioStatus,
} from '@/domain/experiments/types';
import { validateExperimentDraft } from '@/domain/experiments/validation';
import { validateInterventionCommand } from '@/domain/experiments/interventions';
import { validateVariableValue } from '@/domain/experiments/variables';
import { getSimulationRules } from '@/domain/simulation/rules';
import { SIMULATION_RULES_VERSION } from '@/domain/simulation/types';
import { executeScenario } from '@/engine/experiments/executor';
import type { ExperimentState } from '@/engine/experiments/state';
import {
  createExperiment,
  deleteExperiment as deleteExperimentRow,
  getExperiment,
  getScenarios,
  listExperiments,
  saveScenarioCheckpoint,
  saveScenarioResult,
  updateExperimentMetadata,
  updateExperimentStatus,
} from '@/database/repositories/experimentRepository';
import { readSnapshotState } from '@/database/repositories/snapshotRepository';
import { buildPreviewCells, serializePreview } from '@/engine/generation/preview';
import { buildWorldArchive, importWorldArchive, serializeArchive } from '@/services/worldArchiveService';
import { createLocalId } from '@/utils/random';

export interface ExperimentProgress {
  experimentId: string;
  status: ExperimentStatus;
  scenarioId: string | null;
  scenarioIndex: number;
  scenarioCount: number;
  completedTicks: number;
  targetTicks: number;
  totalCompletedTicks: number;
  totalPlannedTicks: number;
  message: string | null;
}

export interface ExperimentRunOptions {
  onProgress?: (progress: ExperimentProgress) => void;
}

interface ActiveRun {
  pause: boolean;
  cancel: boolean;
}

const activeRuns = new Map<string, ActiveRun>();

export class ExperimentError extends Error {
  readonly code: 'invalid' | 'missing' | 'busy' | 'limit' | 'unsupported';
  constructor(code: ExperimentError['code'], message: string) {
    super(message);
    this.name = 'ExperimentError';
    this.code = code;
  }
}

export function isExperimentActive(experimentId: string): boolean {
  return activeRuns.has(experimentId);
}

export function requestExperimentPause(experimentId: string): boolean {
  const run = activeRuns.get(experimentId);
  if (!run) {
    return false;
  }
  run.pause = true;
  return true;
}

export function requestExperimentCancel(experimentId: string): boolean {
  const run = activeRuns.get(experimentId);
  if (!run) {
    return false;
  }
  run.cancel = true;
  return true;
}

function progressOf(
  experiment: ExperimentRecord,
  scenarios: ScenarioRecord[],
  scenario: ScenarioRecord | null,
  status: ExperimentStatus,
  message: string | null,
): ExperimentProgress {
  const index = scenario ? scenarios.findIndex((entry) => entry.id === scenario.id) : -1;
  return {
    experimentId: experiment.id,
    status,
    scenarioId: scenario?.id ?? null,
    scenarioIndex: index < 0 ? 0 : index,
    scenarioCount: scenarios.length,
    completedTicks: scenario?.completedTicks ?? 0,
    targetTicks: scenario?.targetTicks ?? experiment.plannedTicks,
    totalCompletedTicks: scenarios.reduce((sum, entry) => sum + entry.completedTicks, 0),
    totalPlannedTicks: scenarios.length * experiment.plannedTicks,
    message,
  };
}

export async function createExperimentFromDraft(
  draft: ExperimentDraft,
  baseline: ExperimentBaselineInfo,
): Promise<ExperimentRecord> {
  const validation = validateExperimentDraft({
    ...draft,
    baselineSnapshotId: baseline.snapshotId,
    sourceWorldId: baseline.sourceWorldId,
  });
  if (!validation.ok) {
    throw new ExperimentError(
      'invalid',
      validation.issues[0]?.message ?? 'This experiment configuration is invalid.',
    );
  }
  const now = Date.now();
  const experimentId = createLocalId();
  const record: ExperimentRecord = {
    id: experimentId,
    schemaVersion: 1,
    name: draft.name.trim(),
    description: draft.description.trim(),
    question: draft.question.trim(),
    hypothesis: draft.hypothesis.trim(),
    mode: draft.mode,
    status: 'ready',
    sourceWorldId: baseline.sourceWorldId,
    baselineSnapshotId: baseline.snapshotId,
    baselineDigest: baseline.digest,
    biomeId: baseline.biomeId,
    baselineTick: baseline.tick,
    simulationRulesVersion: baseline.rulesVersion,
    plannedTicks: draft.plannedTicks,
    measurementIntervalTicks: draft.measurementIntervalTicks,
    outcomeMetrics: draft.outcomeMetrics,
    weatherPolicy: draft.weatherPolicy,
    eventFrequency: draft.eventFrequency,
    scenarios: draft.scenarios,
    notes: defaultExperimentNotes(),
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    parentExperimentId: null,
  };
  const scenarioRecords = draft.scenarios.map((scenario) => scenarioRecord(experimentId, scenario, draft.plannedTicks, now));
  await createExperiment(record, scenarioRecords);
  return record;
}

function scenarioRecord(
  experimentId: string,
  scenario: ScenarioDefinition,
  targetTicks: number,
  now: number,
): ScenarioRecord {
  return {
    id: scenario.id,
    experimentId,
    name: scenario.name,
    description: scenario.description,
    category: scenario.category,
    status: 'pending',
    variables: scenario.variables,
    interventions: scenario.interventions,
    completedTicks: 0,
    targetTicks,
    checkpointTick: 0,
    initialMetrics: null,
    postInterventionMetrics: null,
    finalMetrics: null,
    samples: [],
    eventTotals: emptyEventTotals(),
    error: null,
    preview: null,
    updatedAt: now,
    finalState: null,
    checkpointState: null,
    runGeneration: 0,
  };
}

export async function loadExperimentConfiguration(
  experimentId: string,
): Promise<{ experiment: ExperimentRecord; scenarios: ScenarioRecord[] }> {
  const experiment = await getExperiment(experimentId);
  if (!experiment) {
    throw new ExperimentError('missing', 'That experiment no longer exists.');
  }
  const scenarios = await getScenarios(experimentId);
  return { experiment, scenarios };
}

/**
 * Executes scenarios sequentially from the immutable baseline. The source
 * world and other scenarios are never touched.
 */
export async function runExperiment(
  experimentId: string,
  options: ExperimentRunOptions = {},
): Promise<ExperimentRecord> {
  if (activeRuns.has(experimentId)) {
    throw new ExperimentError('busy', 'This experiment is already running.');
  }
  const control: ActiveRun = { pause: false, cancel: false };
  activeRuns.set(experimentId, control);
  try {
    const { experiment, scenarios } = await loadExperimentConfiguration(experimentId);
    if (experiment.status === 'completed' || experiment.status === 'archived') {
      throw new ExperimentError('invalid', 'Completed experiments are immutable.');
    }
    if (experiment.simulationRulesVersion !== SIMULATION_RULES_VERSION) {
      throw new ExperimentError(
        'unsupported',
        'This experiment was created with incompatible simulation rules.',
      );
    }
    await updateExperimentStatus(experimentId, 'running', Date.now());
    const { state: baseline } = await loadBaselineState(
      experiment.baselineSnapshotId,
      experiment.baselineDigest,
    );
    const rules = getSimulationRules(experiment.biomeId);
    let completedScenarios = 0;
    let attemptedScenarios = 0;
    let failedScenarios = 0;
    let paused = false;
    let cancelled = false;

    for (const scenario of scenarios) {
      if (scenario.status === 'completed') {
        completedScenarios += 1;
        continue;
      }
      if (control.cancel) {
        cancelled = true;
        break;
      }
      if (control.pause) {
        paused = true;
        break;
      }
      attemptedScenarios += 1;
      let startState: ExperimentState | undefined;
      if (scenario.checkpointState) {
        startState = decodeScenarioState(scenario.checkpointState, experiment.biomeId);
      }
      const scenarioSamples: ExperimentSample[] = [...scenario.samples];
      const scenarioOutcome = await executeScenario({
        experiment,
        scenario: {
          id: scenario.id,
          name: scenario.name,
          description: scenario.description,
          category: scenario.category,
          variables: scenario.variables,
          interventions: scenario.interventions,
        },
        baseline,
        rules,
        startState,
        startTick: startState?.simulation.tick,
        completedTicks: scenario.completedTicks,
        callbacks: {
          shouldPause: () => control.pause,
          shouldCancel: () => control.cancel,
          onSample: (sample) => {
            scenarioSamples.push(sample);
          },
          onProgress: (progress) => {
            options.onProgress?.({
              experimentId,
              status: 'running',
              scenarioId: scenario.id,
              scenarioIndex: scenarios.findIndex((entry) => entry.id === scenario.id),
              scenarioCount: scenarios.length,
              completedTicks: progress.completedTicks,
              targetTicks: experiment.plannedTicks,
              totalCompletedTicks:
                completedScenarios * experiment.plannedTicks + progress.completedTicks,
              totalPlannedTicks: scenarios.length * experiment.plannedTicks,
              message: null,
            });
          },
          onCheckpoint: async (state, completedTicks, interventions) => {
            const checkpoint = encodeBaselineState({
              grid: state.grid,
              simulation: { ...state.simulation, status: 'paused' },
              vegetation: state.vegetation,
              organisms: state.organisms,
            });
            await saveScenarioCheckpoint({
              experimentId,
              scenarioId: scenario.id,
              status: 'running',
              completedTicks,
              interventions,
              checkpointState: checkpoint,
              samples: scenarioSamples,
              eventTotals: scenario.eventTotals,
              updatedAt: Date.now(),
            });
          },
        },
      });

      const finalState =
        scenarioOutcome.state !== null
          ? encodeBaselineState({
              grid: scenarioOutcome.state.grid,
              simulation: { ...scenarioOutcome.state.simulation, status: 'paused' },
              vegetation: scenarioOutcome.state.vegetation,
              organisms: scenarioOutcome.state.organisms,
            })
          : null;
      const preview = scenarioOutcome.state
        ? serializePreview(buildPreviewCells(scenarioOutcome.state.grid))
        : null;
      let scenarioStatus: ScenarioStatus;
      if (scenarioOutcome.status === 'completed') {
        scenarioStatus = 'completed';
        completedScenarios += 1;
      } else if (scenarioOutcome.status === 'paused') {
        scenarioStatus = 'paused';
      } else if (scenarioOutcome.status === 'cancelled') {
        scenarioStatus = 'cancelled';
      } else {
        scenarioStatus = 'failed';
        failedScenarios += 1;
      }
      // A resumed run starts mid-checkpoint, so earlier samples and event totals
      // stay valid and are added to the new segment instead of replaced.
      const resumed = startState !== undefined;
      const previousTotals = scenario.eventTotals;
      const mergedTotals = resumed
        ? {
            organismBirths: previousTotals.organismBirths + scenarioOutcome.eventTotals.organismBirths,
            organismDeaths: previousTotals.organismDeaths + scenarioOutcome.eventTotals.organismDeaths,
            plantDeaths: previousTotals.plantDeaths + scenarioOutcome.eventTotals.plantDeaths,
            speciesExtinctions:
              previousTotals.speciesExtinctions + scenarioOutcome.eventTotals.speciesExtinctions,
            interventionsApplied:
              previousTotals.interventionsApplied + scenarioOutcome.eventTotals.interventionsApplied,
          }
        : scenarioOutcome.eventTotals;
      await saveScenarioResult({
        experimentId,
        scenarioId: scenario.id,
        status: scenarioStatus,
        completedTicks: scenarioOutcome.completedTicks,
        interventions: scenarioOutcome.interventions,
        initialMetrics: scenario.initialMetrics ?? scenarioOutcome.initialMetrics,
        postInterventionMetrics: scenario.postInterventionMetrics,
        finalMetrics: scenarioOutcome.finalMetrics,
        samples: dedupeSamples(scenarioSamples),
        eventTotals: mergedTotals,
        error: scenarioOutcome.error,
        preview,
        finalState,
        checkpointState:
          scenarioStatus === 'paused' || scenarioStatus === 'cancelled' || scenarioStatus === 'failed'
            ? finalState
            : null,
        updatedAt: Date.now(),
      });

      if (scenarioStatus === 'failed') {
        // Preserve completed scenarios but do not quietly continue a broken run.
        break;
      }
      if (scenarioStatus === 'paused') {
        paused = true;
        break;
      }
      if (scenarioStatus === 'cancelled') {
        cancelled = true;
        break;
      }
    }

    const { scenarios: latestScenarios } = await loadExperimentConfiguration(experimentId);
    const allCompleted =
      latestScenarios.length > 0 && latestScenarios.every((scenario) => scenario.status === 'completed');
    let nextStatus: ExperimentStatus;
    if (control.cancel) {
      nextStatus = 'cancelled';
    } else if (control.pause || paused) {
      nextStatus = 'paused';
    } else if (allCompleted) {
      nextStatus = 'completed';
    } else if (failedScenarios > 0) {
      nextStatus = completedScenarios > 0 ? 'partially_completed' : 'failed';
    } else if (cancelled) {
      nextStatus = 'cancelled';
    } else if (attemptedScenarios > 0 && completedScenarios < latestScenarios.length) {
      nextStatus = 'partially_completed';
    } else {
      nextStatus = 'ready';
    }
    const now = Date.now();
    if (!canTransition('running', nextStatus)) {
      nextStatus = 'paused';
    }
    await updateExperimentStatus(
      experimentId,
      nextStatus,
      now,
      nextStatus === 'completed' ? now : null,
    );
    const updated = await getExperiment(experimentId);
    if (!updated) {
      throw new ExperimentError('missing', 'That experiment no longer exists.');
    }
    options.onProgress?.(
      progressOf(
        updated,
        latestScenarios,
        latestScenarios[latestScenarios.length - 1] ?? null,
        nextStatus,
        null,
      ),
    );
    return updated;
  } finally {
    activeRuns.delete(experimentId);
  }
}

function dedupeSamples(samples: ExperimentSample[]): ExperimentSample[] {
  const byTick = new Map<number, ExperimentSample>();
  for (const sample of samples) {
    byTick.set(sample.tick, sample);
  }
  return [...byTick.values()].sort((left, right) => left.tick - right.tick).slice(-500);
}

export async function cancelExperiment(experimentId: string): Promise<ExperimentRecord> {
  if (activeRuns.has(experimentId)) {
    requestExperimentCancel(experimentId);
    const current = await getExperiment(experimentId);
    if (!current) {
      throw new ExperimentError('missing', 'That experiment no longer exists.');
    }
    return current;
  }
  const { experiment } = await loadExperimentConfiguration(experimentId);
  if (experiment.status === 'completed') {
    throw new ExperimentError('invalid', 'Completed experiments cannot be cancelled.');
  }
  await updateExperimentStatus(experimentId, 'cancelled', Date.now());
  return { ...experiment, status: 'cancelled' };
}

export async function discardExperiment(experimentId: string): Promise<void> {
  if (activeRuns.has(experimentId)) {
    throw new ExperimentError('busy', 'Stop this experiment before discarding it.');
  }
  await deleteExperimentRow(experimentId);
}

export async function archiveExperiment(experimentId: string): Promise<void> {
  const experiment = await getExperiment(experimentId);
  if (!experiment) {
    throw new ExperimentError('missing', 'That experiment no longer exists.');
  }
  if (!canTransition(experiment.status, 'archived')) {
    throw new ExperimentError('invalid', 'Finish or cancel this experiment before archiving it.');
  }
  await updateExperimentStatus(experimentId, 'archived', Date.now());
}

export async function renameExperiment(experimentId: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > 80) {
    throw new ExperimentError('invalid', 'Experiment names are limited to 80 characters.');
  }
  await updateExperimentMetadata(experimentId, { name: trimmed }, Date.now(), true);
}

export async function saveExperimentNotes(
  experimentId: string,
  notes: ExperimentNotes,
): Promise<void> {
  await updateExperimentMetadata(experimentId, { notes }, Date.now(), true);
}

export async function saveExperimentHypothesis(
  experimentId: string,
  hypothesis: string,
): Promise<void> {
  const experiment = await getExperiment(experimentId);
  if (!experiment) {
    throw new ExperimentError('missing', 'That experiment no longer exists.');
  }
  if (experiment.status === 'completed') {
    throw new ExperimentError('invalid', 'Completed experiment hypotheses are immutable.');
  }
  await updateExperimentMetadata(experimentId, { hypothesis }, Date.now(), false);
}

export async function duplicateExperimentConfiguration(
  experimentId: string,
): Promise<ExperimentRecord> {
  return copyExperiment(experimentId, 'revised');
}

export async function reproduceExperiment(experimentId: string): Promise<ExperimentRecord> {
  return copyExperiment(experimentId, 'reproduction');
}

async function copyExperiment(
  experimentId: string,
  kind: 'revised' | 'reproduction',
): Promise<ExperimentRecord> {
  const { experiment, scenarios } = await loadExperimentConfiguration(experimentId);
  const count = (await listExperiments(true)).length;
  if (count >= MAX_EXPERIMENTS) {
    throw new ExperimentError('limit', 'The laboratory experiment limit has been reached.');
  }
  const now = Date.now();
  const id = createLocalId();
  const record: ExperimentRecord = {
    ...experiment,
    id,
    name: `${experiment.name} (${kind})`.slice(0, 80),
    status: 'ready',
    scenarios: experiment.scenarios,
    notes: { ...defaultExperimentNotes() },
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    parentExperimentId: experiment.id,
  };
  const scenarioRecords = scenarios.map((scenario) => ({
    ...scenarioRecord(
      id,
      {
        id: scenario.id,
        name: scenario.name,
        description: scenario.description,
        category: scenario.category,
        variables: scenario.variables,
        interventions: scenario.interventions.map((intervention) => ({
          ...intervention,
          status: 'pending' as const,
          outcome: null,
        })),
      },
      experiment.plannedTicks,
      now,
    ),
    id: `${scenario.id}-${id.slice(-4)}`,
  }));
  // Keep scenario definitions aligned with the regenerated row identifiers.
  const definitions = scenarioRecords.map((recordScenario) => ({
    id: recordScenario.id,
    name: recordScenario.name,
    description: recordScenario.description,
    category: recordScenario.category,
    variables: recordScenario.variables,
    interventions: recordScenario.interventions,
  }));
  await createExperiment({ ...record, scenarios: definitions }, scenarioRecords);
  return { ...record, scenarios: definitions };
}

export async function convertScenarioToWorld(
  experimentId: string,
  scenarioId: string,
): Promise<{ worldId: string }> {
  const { experiment, scenarios } = await loadExperimentConfiguration(experimentId);
  const scenario = scenarios.find((entry) => entry.id === scenarioId);
  if (!scenario || !scenario.finalState) {
    throw new ExperimentError(
      'invalid',
      'This scenario has no retained final state to convert.',
    );
  }
  const state = decodeScenarioState(scenario.finalState, experiment.biomeId);
  const source = await readSnapshotState(experiment.baselineSnapshotId);
  const config: WorldConfig = {
    name: `${experiment.name} — ${scenario.name}`.slice(0, 60),
    biomeId: experiment.biomeId,
    seed: Number(source.config.seed ?? 1),
    width: state.grid.width,
    height: state.grid.height,
    initialTemperature: Number(source.config.initialTemperature ?? 18),
    initialHumidity: Number(source.config.initialHumidity ?? 60),
    initialWaterCoverage: Number(source.config.initialWaterCoverage ?? 30),
    initialVegetationDensity: Number(source.config.initialVegetationDensity ?? 34),
    initialBiodiversity:
      source.config.initialBiodiversity === 'low' || source.config.initialBiodiversity === 'balanced'
        ? source.config.initialBiodiversity
        : 'none',
  };
  const archive = buildWorldArchive(
    config,
    state.grid,
    { ...state.simulation, biomeId: experiment.biomeId, status: 'paused' },
    state.vegetation,
    state.organisms,
    {
      generationVersion: Math.max(1, source.metadata.terrainRevision),
      terrainRevision: source.metadata.terrainRevision,
      preview: source.metadata.preview,
      previewRevision: source.metadata.previewRevision,
      generatedAt: null,
    },
    'snapshot',
  );
  const world = await importWorldArchive(serializeArchive(archive));
  return { worldId: world.id };
}

export async function ensureExperimentResumable(experimentId: string): Promise<{
  experiment: ExperimentRecord;
  scenarios: ScenarioRecord[];
  resumable: boolean;
}> {
  const { experiment, scenarios } = await loadExperimentConfiguration(experimentId);
  const resumable =
    (experiment.status === 'paused' ||
      experiment.status === 'partially_completed' ||
      experiment.status === 'cancelled' ||
      experiment.status === 'ready') &&
    scenarios.some((scenario) => scenario.status !== 'completed');
  return { experiment, scenarios, resumable };
}

/** Best-effort validation of an untrusted imported configuration. */
export function validateImportedExperiment(record: unknown): string | null {
  if (typeof record !== 'object' || record === null) {
    return 'The archive has no experiment configuration.';
  }
  const candidate = record as Partial<ExperimentRecord>;
  if (!candidate.id || !candidate.name || !candidate.question) {
    return 'The archive experiment is incomplete.';
  }
  if (!isExperimentStatus(candidate.status) || !isWeatherPolicy(candidate.weatherPolicy)) {
    return 'The archive experiment uses unsupported settings.';
  }
  if (
    !Number.isInteger(candidate.plannedTicks) ||
    (candidate.plannedTicks ?? 0) <= 0 ||
    (candidate.plannedTicks ?? 0) > 144 * 120
  ) {
    return 'The archive has an unsupported experiment duration.';
  }
  if (!Array.isArray(candidate.scenarios) || candidate.scenarios.length > MAX_SCENARIOS) {
    return 'The archive has an unsupported number of scenarios.';
  }
  for (const scenario of candidate.scenarios) {
    if (!scenario || !scenario.id || !isScenarioCategory(scenario.category)) {
      return 'The archive contains an invalid scenario.';
    }
    if (!Array.isArray(scenario.variables) || !Array.isArray(scenario.interventions)) {
      return 'The archive contains invalid scenario settings.';
    }
    if (scenario.interventions.length > MAX_INTERVENTIONS_PER_SCENARIO) {
      return 'The archive contains too many interventions.';
    }
    for (const variable of scenario.variables) {
      const issue = validateVariableValue(variable);
      if (issue) {
        return issue;
      }
    }
    for (const intervention of scenario.interventions) {
      const issue = validateInterventionCommand(intervention.command);
      if (issue) {
        return issue;
      }
    }
  }
  return null;
}

export function scenarioStatusIsTerminal(status: ScenarioStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

export function scenarioStatusIsCompatible(status: unknown): status is ScenarioStatus {
  return isScenarioStatus(status);
}
