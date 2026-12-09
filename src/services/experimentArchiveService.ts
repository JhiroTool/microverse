import { integrityDigest } from '@/domain/archives/types';
import type { ExperimentRecord, ScenarioDefinition } from '@/domain/experiments/types';
import { MAX_EXPERIMENT_DAYS, MAX_SCENARIOS } from '@/domain/experiments/types';
import { validateExperimentDraft } from '@/domain/experiments/validation';
import type { WorldConfig } from '@/domain/world/types';
import { WORLD_NAME_MAX_LENGTH } from '@/domain/world/constants';
import { getScenarios, getExperiment } from '@/database/repositories/experimentRepository';
import { readSnapshotState } from '@/database/repositories/snapshotRepository';
import { getWorld } from '@/database/repositories/worldsRepository';
import {
  captureWorldBaseline,
  decodeScenarioState,
  encodeBaselineState,
} from './experimentBaselineService';
import { createExperimentFromDraft, validateImportedExperiment } from './experimentService';
import {
  buildWorldArchive,
  importWorldArchive,
  serializeArchive,
} from './worldArchiveService';
import { shareJsonDocument } from './archiveFileService';

export const EXPERIMENT_ARCHIVE_FORMAT = 'microverse-experiment';
export const EXPERIMENT_ARCHIVE_VERSION = 1;
export const EXPERIMENT_ARCHIVE_MAX_CHARS = 48 * 1024 * 1024;

interface ExperimentArchiveBaseline {
  state: string;
  config: WorldConfig;
}

export interface ExperimentArchiveDocument {
  format: typeof EXPERIMENT_ARCHIVE_FORMAT;
  version: number;
  exportedAt: number;
  experiment: {
    name: string;
    description: string;
    question: string;
    hypothesis: string;
    mode: ExperimentRecord['mode'];
    plannedTicks: number;
    measurementIntervalTicks: number;
    outcomeMetrics: ExperimentRecord['outcomeMetrics'];
    weatherPolicy: ExperimentRecord['weatherPolicy'];
    eventFrequency: ExperimentRecord['eventFrequency'];
    scenarios: ScenarioDefinition[];
  };
  baseline: ExperimentArchiveBaseline;
  integrityDigest: string;
}

export class ExperimentArchiveError extends Error {
  readonly code: 'invalid' | 'unsupported' | 'too_large' | 'missing';
  constructor(code: ExperimentArchiveError['code'], message: string) {
    super(message);
    this.name = 'ExperimentArchiveError';
    this.code = code;
  }
}

function payloadOf(document: ExperimentArchiveDocument): string {
  return JSON.stringify({
    format: document.format,
    version: document.version,
    exportedAt: document.exportedAt,
    experiment: document.experiment,
    baseline: document.baseline,
  });
}

/** Builds a portable definition plus its immutable baseline state. */
export async function buildExperimentArchive(
  experimentId: string,
): Promise<ExperimentArchiveDocument> {
  const experiment = await getExperiment(experimentId);
  if (!experiment) {
    throw new ExperimentArchiveError('missing', 'That experiment no longer exists.');
  }
  const snapshots = await readSnapshotState(experiment.baselineSnapshotId).catch(() => null);
  if (!snapshots) {
    throw new ExperimentArchiveError(
      'missing',
      'This experiment baseline is no longer available on this device.',
    );
  }
  const source = await getWorld(experiment.sourceWorldId).catch(() => null);
  const state = encodeBaselineState({
    grid: snapshots.grid,
    simulation: snapshots.simulation,
    vegetation: snapshots.vegetation,
    organisms: snapshots.organisms,
  });
  const config: WorldConfig = {
    name: (source?.name ?? 'Experiment baseline').slice(0, WORLD_NAME_MAX_LENGTH),
    biomeId: experiment.biomeId,
    seed: Number(snapshots.config.seed ?? source?.seed ?? 1),
    width: snapshots.grid.width,
    height: snapshots.grid.height,
    initialTemperature: Number(
      snapshots.config.initialTemperature ?? source?.initialTemperature ?? 18,
    ),
    initialHumidity: Number(snapshots.config.initialHumidity ?? source?.initialHumidity ?? 60),
    initialWaterCoverage: Number(
      snapshots.config.initialWaterCoverage ?? source?.initialWaterCoverage ?? 30,
    ),
    initialVegetationDensity: Number(
      snapshots.config.initialVegetationDensity ?? source?.initialVegetationDensity ?? 34,
    ),
    initialBiodiversity:
      snapshots.config.initialBiodiversity === 'low' ||
      snapshots.config.initialBiodiversity === 'balanced'
        ? snapshots.config.initialBiodiversity
        : 'none',
  };
  const scenarios = (await getScenarios(experimentId)).map((scenario) => ({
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
  }));
  const document: ExperimentArchiveDocument = {
    format: EXPERIMENT_ARCHIVE_FORMAT,
    version: EXPERIMENT_ARCHIVE_VERSION,
    exportedAt: Date.now(),
    experiment: {
      name: experiment.name,
      description: experiment.description,
      question: experiment.question,
      hypothesis: experiment.hypothesis,
      mode: experiment.mode,
      plannedTicks: experiment.plannedTicks,
      measurementIntervalTicks: experiment.measurementIntervalTicks,
      outcomeMetrics: experiment.outcomeMetrics,
      weatherPolicy: experiment.weatherPolicy,
      eventFrequency: experiment.eventFrequency,
      scenarios,
    },
    baseline: { state, config },
    integrityDigest: '',
  };
  const json = payloadOf(document);
  if (json.length > EXPERIMENT_ARCHIVE_MAX_CHARS) {
    throw new ExperimentArchiveError('too_large', 'This experiment is too large to export.');
  }
  return { ...document, integrityDigest: integrityDigest(json) };
}

export async function exportExperimentArchive(
  experimentId: string,
  fileName: string,
): Promise<string> {
  const document = await buildExperimentArchive(experimentId);
  return shareJsonDocument(
    JSON.stringify(document),
    fileName,
    'Save Microverse experiment',
  );
}

export interface ImportedExperimentPreview {
  name: string;
  question: string;
  scenarioCount: number;
  days: number;
}

function parseDocument(text: string): ExperimentArchiveDocument {
  if (text.length > EXPERIMENT_ARCHIVE_MAX_CHARS) {
    throw new ExperimentArchiveError('too_large', 'This file is too large to import safely.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ExperimentArchiveError('invalid', 'This file is not a Microverse experiment.');
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new ExperimentArchiveError('invalid', 'This file has no experiment payload.');
  }
  const candidate = parsed as Partial<ExperimentArchiveDocument>;
  if (candidate.format !== EXPERIMENT_ARCHIVE_FORMAT) {
    throw new ExperimentArchiveError('invalid', 'This file is not a Microverse experiment.');
  }
  if (candidate.version !== EXPERIMENT_ARCHIVE_VERSION) {
    throw new ExperimentArchiveError(
      'unsupported',
      'This experiment was exported by an unsupported app version.',
    );
  }
  if (typeof candidate.integrityDigest !== 'string') {
    throw new ExperimentArchiveError('invalid', 'This experiment has no integrity digest.');
  }
  const document = candidate as ExperimentArchiveDocument;
  if (integrityDigest(payloadOf(document)) !== document.integrityDigest) {
    throw new ExperimentArchiveError(
      'invalid',
      'This experiment file is damaged and cannot be trusted.',
    );
  }
  if (!document.baseline || typeof document.baseline.state !== 'string') {
    throw new ExperimentArchiveError('invalid', 'This experiment has no baseline state.');
  }
  return document;
}

function validateInlineDocument(document: ExperimentArchiveDocument): void {
  const experiment = document.experiment as unknown as Record<string, unknown> | undefined;
  if (!experiment) {
    throw new ExperimentArchiveError('invalid', 'This experiment has no configuration.');
  }
  const record = {
    id: 'imported',
    name: experiment.name,
    question: experiment.question,
    status: 'ready',
    weatherPolicy: experiment.weatherPolicy,
    plannedTicks: experiment.plannedTicks,
    scenarios: experiment.scenarios,
  };
  const issue = validateImportedExperiment(record);
  if (issue) {
    throw new ExperimentArchiveError('invalid', issue);
  }
  if (
    typeof experiment.plannedTicks !== 'number' ||
    experiment.plannedTicks < 144 ||
    experiment.plannedTicks > MAX_EXPERIMENT_DAYS * 144
  ) {
    throw new ExperimentArchiveError('invalid', 'This experiment has an unsupported duration.');
  }
  if (
    !Array.isArray(experiment.scenarios) ||
    experiment.scenarios.length === 0 ||
    experiment.scenarios.length > MAX_SCENARIOS
  ) {
    throw new ExperimentArchiveError('invalid', 'This experiment has an unsupported scenario set.');
  }
}

export function inspectExperimentArchive(text: string): ImportedExperimentPreview {
  const document = parseDocument(text);
  validateInlineDocument(document);
  return {
    name: String(document.experiment.name).slice(0, 80),
    question: String(document.experiment.question).slice(0, 200),
    scenarioCount: document.experiment.scenarios.length,
    days: Math.round(document.experiment.plannedTicks / 144),
  };
}

/**
 * Imports an experiment definition and restores its baseline as a new
 * independent world. Results are never trusted from the file: the definition
 * is imported as ready-to-run and measurements are recomputed locally.
 */
export async function importExperimentArchive(text: string): Promise<{
  experimentId: string;
  worldId: string;
  name: string;
}> {
  const document = parseDocument(text);
  validateInlineDocument(document);
  const config = document.baseline.config;
  if (!config || typeof config !== 'object' || typeof config.biomeId !== 'string') {
    throw new ExperimentArchiveError('invalid', 'This experiment has no baseline configuration.');
  }
  const state = decodeScenarioState(
    document.baseline.state,
    config.biomeId as Parameters<typeof decodeScenarioState>[1],
  );
  if (
    state.grid.width !== config.width ||
    state.grid.height !== config.height
  ) {
    throw new ExperimentArchiveError(
      'invalid',
      'This experiment baseline does not match its recorded dimensions.',
    );
  }
  let world;
  try {
    const archive = buildWorldArchive(
      {
        ...config,
        name: `Baseline — ${document.experiment.name}`.slice(0, WORLD_NAME_MAX_LENGTH),
      },
      state.grid,
      { ...state.simulation, status: 'paused' },
      state.vegetation,
      state.organisms,
      {
        generationVersion: 1,
        terrainRevision: 1,
        preview: null,
        previewRevision: 0,
        generatedAt: null,
      },
      'snapshot',
    );
    world = await importWorldArchive(serializeArchive(archive));
  } catch (error) {
    throw new ExperimentArchiveError(
      'invalid',
      error instanceof Error ? error.message : 'The experiment baseline could not be restored.',
    );
  }
  const baseline = await captureWorldBaseline(world);
  const draft = {
    name: document.experiment.name,
    description: document.experiment.description ?? '',
    question: document.experiment.question,
    hypothesis: document.experiment.hypothesis ?? '',
    mode: document.experiment.mode,
    sourceWorldId: world.id,
    baselineSnapshotId: baseline.snapshotId,
    plannedTicks: document.experiment.plannedTicks,
    measurementIntervalTicks: document.experiment.measurementIntervalTicks,
    outcomeMetrics: document.experiment.outcomeMetrics,
    weatherPolicy: document.experiment.weatherPolicy,
    eventFrequency: document.experiment.eventFrequency,
    scenarios: document.experiment.scenarios,
  };
  const validation = validateExperimentDraft(draft);
  if (!validation.ok) {
    throw new ExperimentArchiveError(
      'invalid',
      validation.issues[0]?.message ?? 'This experiment configuration is invalid.',
    );
  }
  const experiment = await createExperimentFromDraft(draft, baseline);
  return { experimentId: experiment.id, worldId: world.id, name: experiment.name };
}
