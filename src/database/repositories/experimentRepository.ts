import type { SQLiteBindValue } from 'expo-sqlite';

import { getDatabase } from '@/database/client';
import { toDatabaseError } from '@/database/errors';
import type { MetricId, WorldMetrics } from '@/domain/analytics/types';
import {
  EXPERIMENT_SCHEMA_VERSION,
  MAX_EXPERIMENTS,
  defaultExperimentNotes,
  emptyEventTotals,
  isExperimentMode,
  isExperimentStatus,
  isScenarioCategory,
  isScenarioStatus,
  isWeatherPolicy,
  type ExperimentEventTotals,
  type ExperimentIntervention,
  type ExperimentNotes,
  type ExperimentRecord,
  type ExperimentSample,
  type ExperimentStatus,
  type ExperimentVariableValue,
  type ScenarioDefinition,
  type ScenarioRecord,
  type ScenarioStatus,
} from '@/domain/experiments/types';

export const ExperimentRepositoryError = {
  read: 'Experiments could not be read from local storage.',
  write: 'This experiment could not be saved.',
  missing: 'That experiment no longer exists.',
  limit: `The laboratory is limited to ${MAX_EXPERIMENTS} saved experiments.`,
  stale: 'A newer experiment checkpoint has already been saved.',
} as const;

export class ExperimentLoadError extends Error {
  readonly kind: 'missing' | 'stale' | 'limit' | 'corrupt';
  constructor(kind: 'missing' | 'stale' | 'limit' | 'corrupt', message: string) {
    super(message);
    this.name = 'ExperimentLoadError';
    this.kind = kind;
  }
}

interface ExperimentRow {
  id: string;
  schema_version: number;
  name: string;
  description: string;
  question: string;
  hypothesis: string;
  mode: string;
  status: string;
  source_world_id: string;
  baseline_snapshot_id: string;
  baseline_digest: string;
  biome_id: string;
  baseline_tick: number;
  simulation_rules_version: number;
  planned_ticks: number;
  measurement_interval: number;
  outcome_metrics_json: string;
  weather_policy: string;
  event_frequency: string;
  notes_json: string;
  parent_experiment_id: string | null;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
}

interface ScenarioRow {
  experiment_id: string;
  id: string;
  name: string;
  description: string;
  category: string;
  status: string;
  variables_json: string;
  interventions_json: string;
  completed_ticks: number;
  target_ticks: number;
  checkpoint_tick: number;
  initial_metrics_json: string | null;
  post_metrics_json: string | null;
  final_metrics_json: string | null;
  samples_json: string;
  event_totals_json: string;
  error: string | null;
  preview: string | null;
  final_state: string | null;
  checkpoint_state: string | null;
  run_generation: number;
  updated_at: number;
}

function parseJson<T>(text: string | null, fallback: T): T {
  if (!text) {
    return fallback;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function toExperiment(row: ExperimentRow, scenarios: ScenarioDefinition[]): ExperimentRecord {
  if (!isExperimentStatus(row.status) || !isExperimentMode(row.mode) || !isWeatherPolicy(row.weather_policy)) {
    throw new ExperimentLoadError('corrupt', 'This experiment has unsupported settings.');
  }
  const notes = parseJson<Partial<ExperimentNotes>>(row.notes_json, {});
  return {
    id: row.id,
    schemaVersion: row.schema_version,
    name: row.name,
    description: row.description,
    question: row.question,
    hypothesis: row.hypothesis,
    mode: row.mode,
    status: row.status,
    sourceWorldId: row.source_world_id,
    baselineSnapshotId: row.baseline_snapshot_id,
    baselineDigest: row.baseline_digest,
    biomeId: row.biome_id as ExperimentRecord['biomeId'],
    baselineTick: row.baseline_tick,
    simulationRulesVersion: row.simulation_rules_version,
    plannedTicks: row.planned_ticks,
    measurementIntervalTicks: row.measurement_interval,
    outcomeMetrics: parseJson<MetricId[]>(row.outcome_metrics_json, []),
    weatherPolicy: row.weather_policy,
    eventFrequency: row.event_frequency === 'disabled' ? 'disabled' : 'baseline',
    scenarios,
    notes: { ...defaultExperimentNotes(), ...notes },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    parentExperimentId: row.parent_experiment_id,
  };
}

function toScenario(row: ScenarioRow): ScenarioRecord {
  return {
    id: row.id,
    experimentId: row.experiment_id,
    name: row.name,
    description: row.description,
    category: isScenarioCategory(row.category) ? row.category : 'treatment',
    status: isScenarioStatus(row.status) ? row.status : 'pending',
    variables: parseJson<ExperimentVariableValue[]>(row.variables_json, []),
    interventions: parseJson<ExperimentIntervention[]>(row.interventions_json, []),
    completedTicks: row.completed_ticks,
    targetTicks: row.target_ticks,
    checkpointTick: row.checkpoint_tick,
    initialMetrics: parseJson<WorldMetrics | null>(row.initial_metrics_json, null),
    postInterventionMetrics: parseJson<WorldMetrics | null>(row.post_metrics_json, null),
    finalMetrics: parseJson<WorldMetrics | null>(row.final_metrics_json, null),
    samples: parseJson<ExperimentSample[]>(row.samples_json, []),
    eventTotals: parseJson<ExperimentEventTotals>(row.event_totals_json, emptyEventTotals()),
    error: row.error,
    preview: row.preview,
    updatedAt: row.updated_at,
    finalState: row.final_state,
    checkpointState: row.checkpoint_state,
    runGeneration: row.run_generation,
  };
}

function definitionFromRecord(record: ScenarioRecord): ScenarioDefinition {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    category: record.category,
    variables: record.variables,
    interventions: record.interventions,
  };
}

export async function countExperiments(includeArchived = false): Promise<number> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM experiments${includeArchived ? '' : " WHERE status != 'archived'"};`,
    );
    return row?.count ?? 0;
  } catch (error) {
    throw toDatabaseError(error, ExperimentRepositoryError.read);
  }
}

export async function listExperiments(includeArchived = false): Promise<ExperimentRecord[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<ExperimentRow>(
      `SELECT * FROM experiments${includeArchived ? '' : " WHERE status != 'archived'"}
       ORDER BY created_at DESC;`,
    );
    const result: ExperimentRecord[] = [];
    for (const row of rows) {
      const scenarios = await database.getAllAsync<ScenarioRow>(
        'SELECT * FROM experiment_scenarios WHERE experiment_id = ? ORDER BY rowid;',
        [row.id],
      );
      result.push(
        toExperiment(
          row,
          scenarios.map((scenario) => definitionFromRecord(toScenario(scenario))),
        ),
      );
    }
    return result;
  } catch (error) {
    throw toDatabaseError(error, ExperimentRepositoryError.read);
  }
}

export async function getExperiment(experimentId: string): Promise<ExperimentRecord | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<ExperimentRow>(
      'SELECT * FROM experiments WHERE id = ?;',
      [experimentId],
    );
    if (!row) {
      return null;
    }
    const scenarios = await database.getAllAsync<ScenarioRow>(
      'SELECT * FROM experiment_scenarios WHERE experiment_id = ? ORDER BY rowid;',
      [experimentId],
    );
    return toExperiment(
      row,
      scenarios.map((scenario) => definitionFromRecord(toScenario(scenario))),
    );
  } catch (error) {
    if (error instanceof ExperimentLoadError) {
      throw error;
    }
    throw toDatabaseError(error, ExperimentRepositoryError.read);
  }
}

export async function getScenarios(experimentId: string): Promise<ScenarioRecord[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<ScenarioRow>(
      'SELECT * FROM experiment_scenarios WHERE experiment_id = ? ORDER BY rowid;',
      [experimentId],
    );
    return rows.map(toScenario);
  } catch (error) {
    throw toDatabaseError(error, ExperimentRepositoryError.read);
  }
}

export async function getScenario(
  experimentId: string,
  scenarioId: string,
): Promise<ScenarioRecord | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<ScenarioRow>(
      'SELECT * FROM experiment_scenarios WHERE experiment_id = ? AND id = ?;',
      [experimentId, scenarioId],
    );
    return row ? toScenario(row) : null;
  } catch (error) {
    throw toDatabaseError(error, ExperimentRepositoryError.read);
  }
}

export async function createExperiment(
  experiment: ExperimentRecord,
  scenarios: ScenarioRecord[],
): Promise<void> {
  try {
    const database = await getDatabase();
    await database.withExclusiveTransactionAsync(async (transaction) => {
      const count = await transaction.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM experiments WHERE status != 'archived';`,
      );
      if ((count?.count ?? 0) >= MAX_EXPERIMENTS) {
        throw new ExperimentLoadError('limit', ExperimentRepositoryError.limit);
      }
      await transaction.runAsync(
        `INSERT INTO experiments (
          id, schema_version, name, description, question, hypothesis, mode, status,
          source_world_id, baseline_snapshot_id, baseline_digest, biome_id,
          baseline_tick, simulation_rules_version, planned_ticks,
          measurement_interval, outcome_metrics_json, weather_policy,
          event_frequency, notes_json, parent_experiment_id, created_at,
          updated_at, completed_at
        ) VALUES (${Array.from({ length: 24 }, () => '?').join(', ')});`,
        [
          experiment.id,
          EXPERIMENT_SCHEMA_VERSION,
          experiment.name,
          experiment.description,
          experiment.question,
          experiment.hypothesis,
          experiment.mode,
          experiment.status,
          experiment.sourceWorldId,
          experiment.baselineSnapshotId,
          experiment.baselineDigest,
          experiment.biomeId,
          experiment.baselineTick,
          experiment.simulationRulesVersion,
          experiment.plannedTicks,
          experiment.measurementIntervalTicks,
          JSON.stringify(experiment.outcomeMetrics),
          experiment.weatherPolicy,
          experiment.eventFrequency,
          JSON.stringify(experiment.notes),
          experiment.parentExperimentId,
          experiment.createdAt,
          experiment.updatedAt,
          experiment.completedAt,
        ],
      );
      for (const scenario of scenarios) {
        await transaction.runAsync(
          `INSERT INTO experiment_scenarios (
            experiment_id, id, name, description, category, status,
            variables_json, interventions_json, completed_ticks, target_ticks,
            checkpoint_tick, event_totals_json, samples_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            experiment.id,
            scenario.id,
            scenario.name,
            scenario.description,
            scenario.category,
            'pending',
            JSON.stringify(scenario.variables),
            JSON.stringify(scenario.interventions),
            0,
            scenario.targetTicks,
            0,
            JSON.stringify(emptyEventTotals()),
            '[]',
            experiment.updatedAt,
          ],
        );
      }
    });
  } catch (error) {
    if (error instanceof ExperimentLoadError) {
      throw error;
    }
    throw toDatabaseError(error, ExperimentRepositoryError.write);
  }
}

export async function updateExperimentStatus(
  experimentId: string,
  status: ExperimentStatus,
  updatedAt: number,
  completedAt: number | null = null,
): Promise<void> {
  try {
    const database = await getDatabase();
    const changes = await database.runAsync(
      'UPDATE experiments SET status = ?, updated_at = ?, completed_at = COALESCE(?, completed_at) WHERE id = ?;',
      [status, updatedAt, completedAt, experimentId],
    );
    if (changes.changes === 0) {
      throw new ExperimentLoadError('missing', ExperimentRepositoryError.missing);
    }
  } catch (error) {
    if (error instanceof ExperimentLoadError) {
      throw error;
    }
    throw toDatabaseError(error, ExperimentRepositoryError.write);
  }
}

export async function updateExperimentMetadata(
  experimentId: string,
  fields: {
    name?: string;
    description?: string;
    hypothesis?: string;
    notes?: ExperimentNotes;
  },
  updatedAt: number,
  allowCompleted = false,
): Promise<void> {
  try {
    const database = await getDatabase();
    const current = await database.getFirstAsync<{ status: string }>(
      'SELECT status FROM experiments WHERE id = ?;',
      [experimentId],
    );
    if (!current) {
      throw new ExperimentLoadError('missing', ExperimentRepositoryError.missing);
    }
    if (
      !allowCompleted &&
      (current.status === 'completed' || current.status === 'partially_completed')
    ) {
      throw new ExperimentLoadError('corrupt', 'Completed experiment configurations are immutable.');
    }
    const assignments: string[] = [];
    const values: SQLiteBindValue[] = [];
    if (fields.name !== undefined) {
      assignments.push('name = ?');
      values.push(fields.name);
    }
    if (fields.description !== undefined) {
      assignments.push('description = ?');
      values.push(fields.description);
    }
    if (fields.hypothesis !== undefined) {
      assignments.push('hypothesis = ?');
      values.push(fields.hypothesis);
    }
    if (fields.notes !== undefined) {
      assignments.push('notes_json = ?');
      values.push(JSON.stringify(fields.notes));
    }
    if (assignments.length === 0) {
      return;
    }
    assignments.push('updated_at = ?');
    values.push(updatedAt);
    values.push(experimentId);
    await database.runAsync(
      `UPDATE experiments SET ${assignments.join(', ')} WHERE id = ?;`,
      values,
    );
  } catch (error) {
    if (error instanceof ExperimentLoadError) {
      throw error;
    }
    throw toDatabaseError(error, ExperimentRepositoryError.write);
  }
}

export async function saveScenarioCheckpoint(input: {
  experimentId: string;
  scenarioId: string;
  status: ScenarioStatus;
  completedTicks: number;
  interventions: ExperimentIntervention[];
  checkpointState: string | null;
  samples: ExperimentSample[];
  eventTotals: ExperimentEventTotals;
  updatedAt: number;
}): Promise<void> {
  try {
    const database = await getDatabase();
    const changes = await database.runAsync(
      `UPDATE experiment_scenarios SET
         status = ?, completed_ticks = ?, checkpoint_tick = ?,
         interventions_json = ?, checkpoint_state = ?, samples_json = ?,
         event_totals_json = ?, run_generation = run_generation + 1, updated_at = ?
       WHERE experiment_id = ? AND id = ? AND completed_ticks <= ?;`,
      [
        input.status,
        input.completedTicks,
        input.completedTicks,
        JSON.stringify(input.interventions),
        input.checkpointState,
        JSON.stringify(input.samples),
        JSON.stringify(input.eventTotals),
        input.updatedAt,
        input.experimentId,
        input.scenarioId,
        input.completedTicks,
      ],
    );
    if (changes.changes === 0) {
      const exists = await database.getFirstAsync<{ id: string }>(
        'SELECT id FROM experiment_scenarios WHERE experiment_id = ? AND id = ?;',
        [input.experimentId, input.scenarioId],
      );
      if (!exists) {
        throw new ExperimentLoadError('missing', ExperimentRepositoryError.missing);
      }
      throw new ExperimentLoadError('stale', ExperimentRepositoryError.stale);
    }
  } catch (error) {
    if (error instanceof ExperimentLoadError) {
      throw error;
    }
    throw toDatabaseError(error, ExperimentRepositoryError.write);
  }
}

export async function saveScenarioResult(input: {
  experimentId: string;
  scenarioId: string;
  status: ScenarioStatus;
  completedTicks: number;
  interventions: ExperimentIntervention[];
  initialMetrics: WorldMetrics | null;
  postInterventionMetrics: WorldMetrics | null;
  finalMetrics: WorldMetrics | null;
  samples: ExperimentSample[];
  eventTotals: ExperimentEventTotals;
  error: string | null;
  preview: string | null;
  finalState: string | null;
  checkpointState: string | null;
  updatedAt: number;
}): Promise<void> {
  try {
    const database = await getDatabase();
    const changes = await database.runAsync(
      `UPDATE experiment_scenarios SET
         status = ?, completed_ticks = ?, checkpoint_tick = ?,
         interventions_json = ?, initial_metrics_json = ?, post_metrics_json = ?,
         final_metrics_json = ?, samples_json = ?, event_totals_json = ?,
         error = ?, preview = ?, final_state = ?, checkpoint_state = ?,
         run_generation = run_generation + 1, updated_at = ?
       WHERE experiment_id = ? AND id = ?;`,
      [
        input.status,
        input.completedTicks,
        input.completedTicks,
        JSON.stringify(input.interventions),
        input.initialMetrics ? JSON.stringify(input.initialMetrics) : null,
        input.postInterventionMetrics ? JSON.stringify(input.postInterventionMetrics) : null,
        input.finalMetrics ? JSON.stringify(input.finalMetrics) : null,
        JSON.stringify(input.samples),
        JSON.stringify(input.eventTotals),
        input.error,
        input.preview,
        input.finalState,
        input.checkpointState,
        input.updatedAt,
        input.experimentId,
        input.scenarioId,
      ],
    );
    if (changes.changes === 0) {
      throw new ExperimentLoadError('missing', ExperimentRepositoryError.missing);
    }
  } catch (error) {
    if (error instanceof ExperimentLoadError) {
      throw error;
    }
    throw toDatabaseError(error, ExperimentRepositoryError.write);
  }
}

export async function deleteExperiment(experimentId: string): Promise<boolean> {
  try {
    const database = await getDatabase();
    let deleted = false;
    await database.withExclusiveTransactionAsync(async (transaction) => {
      const experiment = await transaction.getFirstAsync<{ baseline_snapshot_id: string }>(
        'SELECT baseline_snapshot_id FROM experiments WHERE id = ?;',
        [experimentId],
      );
      if (!experiment) {
        return;
      }
      await transaction.runAsync('DELETE FROM experiment_scenarios WHERE experiment_id = ?;', [
        experimentId,
      ]);
      await transaction.runAsync('DELETE FROM experiments WHERE id = ?;', [experimentId]);
      const references = await transaction.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM experiments WHERE baseline_snapshot_id = ?;',
        [experiment.baseline_snapshot_id],
      );
      if ((references?.count ?? 0) === 0) {
        await transaction.runAsync(
          `DELETE FROM snapshot_terrain_chunks
           WHERE snapshot_id = ? AND EXISTS (
             SELECT 1 FROM world_snapshots
             WHERE id = ? AND snapshot_type = 'experiment'
           );`,
          [experiment.baseline_snapshot_id, experiment.baseline_snapshot_id],
        );
        await transaction.runAsync(
          `DELETE FROM world_snapshots WHERE id = ? AND snapshot_type = 'experiment';`,
          [experiment.baseline_snapshot_id],
        );
      }
      deleted = true;
    });
    return deleted;
  } catch (error) {
    throw toDatabaseError(error, ExperimentRepositoryError.write);
  }
}
