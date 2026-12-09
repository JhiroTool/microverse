import type { MetricId, WorldMetrics } from '@/domain/analytics/types';
import type { BiomeId } from '@/domain/biomes';
import type { SimulationCommand } from '@/engine/simulation/commands';

/**
 * Phase 10 experiment vocabulary.
 *
 * An experiment is a reproducible comparison of branches from one immutable
 * snapshot. Scenario results are measurements of the production simulation;
 * they are not a second simulation engine.
 */

export const EXPERIMENT_SCHEMA_VERSION = 1;
export const MAX_SCENARIOS = 4;
export const MAX_TREATMENTS = 3;
export const MAX_INTERVENTIONS_PER_SCENARIO = 24;
export const MAX_EXPERIMENTS = 30;
export const MAX_EXPERIMENT_DAYS = 120;
export const MAX_EXPERIMENT_TICKS = MAX_EXPERIMENT_DAYS * 144;
export const MAX_SCENARIO_STATE_CHARS = 16 * 1024 * 1024;
export const MAX_REPLICATES = 5;

export type ExperimentMode = 'controlled' | 'exploratory';
export type ExperimentStatus =
  | 'draft'
  | 'ready'
  | 'running'
  | 'paused'
  | 'completed'
  | 'partially_completed'
  | 'cancelled'
  | 'failed'
  | 'archived';

export type ScenarioCategory = 'control' | 'treatment';
export type ScenarioStatus =
  | 'pending'
  | 'running'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'failed';

export type ExperimentWeatherPolicy =
  | 'preserve'
  | 'disable_autonomous'
  | 'fixed_clear';

export type ExperimentRandomnessPolicy = 'shared_baseline';

export type ExperimentVariableId =
  | 'baseline_temperature'
  | 'humidity_target'
  | 'rain_intensity'
  | 'sunlight_modifier'
  | 'autonomous_weather'
  | 'seasons_enabled'
  | 'event_frequency';

export interface ExperimentVariableValue {
  variableId: ExperimentVariableId;
  /** Numeric, boolean or enumerated variable value. */
  value: number | boolean | string;
}

export interface ExperimentVariableDefinition {
  id: ExperimentVariableId;
  label: string;
  description: string;
  unit: string;
  type: 'number' | 'boolean' | 'enum';
  min?: number;
  max?: number;
  step?: number;
  options?: readonly string[];
  /** The validated production command a treatment uses. */
  toCommand: (value: number | boolean | string) => SimulationCommand;
}

export interface ExperimentIntervention {
  id: string;
  tick: number;
  command: SimulationCommand;
  status: 'pending' | 'applied' | 'skipped' | 'failed';
  outcome: string | null;
}

export interface ScenarioDefinition {
  id: string;
  name: string;
  description: string;
  category: ScenarioCategory;
  variables: ExperimentVariableValue[];
  interventions: ExperimentIntervention[];
}

export interface ExperimentDraft {
  name: string;
  description: string;
  question: string;
  hypothesis: string;
  mode: ExperimentMode;
  sourceWorldId: string;
  baselineSnapshotId: string | null;
  plannedTicks: number;
  measurementIntervalTicks: number;
  outcomeMetrics: MetricId[];
  weatherPolicy: ExperimentWeatherPolicy;
  eventFrequency: 'disabled' | 'baseline';
  scenarios: ScenarioDefinition[];
}

export interface ExperimentRecord {
  id: string;
  schemaVersion: number;
  name: string;
  description: string;
  question: string;
  hypothesis: string;
  mode: ExperimentMode;
  status: ExperimentStatus;
  sourceWorldId: string;
  baselineSnapshotId: string;
  baselineDigest: string;
  biomeId: BiomeId;
  baselineTick: number;
  simulationRulesVersion: number;
  plannedTicks: number;
  measurementIntervalTicks: number;
  outcomeMetrics: MetricId[];
  weatherPolicy: ExperimentWeatherPolicy;
  eventFrequency: 'disabled' | 'baseline';
  scenarios: ScenarioDefinition[];
  notes: ExperimentNotes;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  parentExperimentId: string | null;
}

export interface ExperimentNotes {
  rationale: string;
  observations: string;
  interpretation: string;
  limitations: string;
  conclusion: string;
  followUp: string;
  hypothesisOutcome: 'untested' | 'supported' | 'not_supported' | 'mixed' | 'inconclusive';
}

export interface ExperimentSample {
  tick: number;
  metrics: WorldMetrics;
}

export interface ExperimentEventTotals {
  organismBirths: number;
  organismDeaths: number;
  plantDeaths: number;
  speciesExtinctions: number;
  interventionsApplied: number;
}

export interface ScenarioRecord {
  id: string;
  experimentId: string;
  name: string;
  description: string;
  category: ScenarioCategory;
  status: ScenarioStatus;
  variables: ExperimentVariableValue[];
  interventions: ExperimentIntervention[];
  completedTicks: number;
  targetTicks: number;
  checkpointTick: number;
  initialMetrics: WorldMetrics | null;
  postInterventionMetrics: WorldMetrics | null;
  finalMetrics: WorldMetrics | null;
  samples: ExperimentSample[];
  eventTotals: ExperimentEventTotals;
  error: string | null;
  preview: string | null;
  updatedAt: number;
  /** Full bounded state retained for the reader and independent-world action. */
  finalState: string | null;
  /** Full bounded state used to resume an interrupted execution. */
  checkpointState: string | null;
  runGeneration: number;
}

export interface StoredExperimentState {
  grid: { width: number; height: number; substrate: string; elevation: string; water: string; moisture: string; fertility: string; vegetation: string };
  simulation: unknown;
  vegetationBytes: string;
  organismsDocument: string;
}

export interface ExperimentComparisonRow {
  metricId: MetricId;
  label: string;
  unit: string;
  values: { scenarioId: string; scenarioName: string; value: number | null }[];
  controlDifference: number | null;
  percentageDifference: number | null;
}

export interface ExperimentConfiguration {
  experiment: ExperimentRecord;
  scenarios: ScenarioRecord[];
}

export const EXPERIMENT_STATUS_LABELS: Record<ExperimentStatus, string> = {
  draft: 'Draft',
  ready: 'Ready',
  running: 'Running',
  paused: 'Paused',
  completed: 'Completed',
  partially_completed: 'Partially completed',
  cancelled: 'Cancelled',
  failed: 'Failed',
  archived: 'Archived',
};

export const SCENARIO_STATUS_LABELS: Record<ScenarioStatus, string> = {
  pending: 'Pending',
  running: 'Running',
  paused: 'Paused',
  completed: 'Completed',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

export const EXPERIMENT_STATUS_TRANSITIONS: Record<ExperimentStatus, readonly ExperimentStatus[]> = {
  draft: ['ready', 'archived'],
  ready: ['running', 'draft', 'archived'],
  running: ['paused', 'completed', 'partially_completed', 'cancelled', 'failed'],
  paused: ['running', 'cancelled', 'partially_completed', 'failed'],
  completed: ['archived'],
  partially_completed: ['running', 'archived'],
  cancelled: ['archived', 'ready'],
  failed: ['ready', 'archived'],
  archived: [],
};

export function canTransition(from: ExperimentStatus, to: ExperimentStatus): boolean {
  return EXPERIMENT_STATUS_TRANSITIONS[from].includes(to);
}

export function isExperimentStatus(value: unknown): value is ExperimentStatus {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(EXPERIMENT_STATUS_LABELS, value);
}

export function isScenarioStatus(value: unknown): value is ScenarioStatus {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SCENARIO_STATUS_LABELS, value);
}

export function isScenarioCategory(value: unknown): value is ScenarioCategory {
  return value === 'control' || value === 'treatment';
}

export function isExperimentMode(value: unknown): value is ExperimentMode {
  return value === 'controlled' || value === 'exploratory';
}

export function isWeatherPolicy(value: unknown): value is ExperimentWeatherPolicy {
  return value === 'preserve' || value === 'disable_autonomous' || value === 'fixed_clear';
}

export function defaultExperimentNotes(): ExperimentNotes {
  return {
    rationale: '',
    observations: '',
    interpretation: '',
    limitations: '',
    conclusion: '',
    followUp: '',
    hypothesisOutcome: 'untested',
  };
}

export function emptyEventTotals(): ExperimentEventTotals {
  return {
    organismBirths: 0,
    organismDeaths: 0,
    plantDeaths: 0,
    speciesExtinctions: 0,
    interventionsApplied: 0,
  };
}
