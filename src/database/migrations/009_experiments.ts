import type { Migration } from './migration';

/**
 * Phase 10: isolated experiment branches.
 *
 * Baseline payloads stay in world_snapshots (snapshot_type = 'experiment').
 * Only mutable scenario checkpoints and compact metric samples live here;
 * completed final states are retained by explicit user choice.
 */
export const migration009: Migration = {
  version: 9,
  name: 'experiment_laboratory',
  async up(database): Promise<void> {
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS experiments (
        id                        TEXT PRIMARY KEY NOT NULL,
        schema_version            INTEGER NOT NULL,
        name                      TEXT NOT NULL,
        description               TEXT NOT NULL DEFAULT '',
        question                  TEXT NOT NULL,
        hypothesis                TEXT NOT NULL DEFAULT '',
        mode                      TEXT NOT NULL,
        status                    TEXT NOT NULL,
        source_world_id           TEXT NOT NULL,
        baseline_snapshot_id      TEXT NOT NULL,
        baseline_digest           TEXT NOT NULL,
        biome_id                  TEXT NOT NULL,
        baseline_tick             INTEGER NOT NULL,
        simulation_rules_version  INTEGER NOT NULL,
        planned_ticks             INTEGER NOT NULL,
        measurement_interval      INTEGER NOT NULL,
        outcome_metrics_json      TEXT NOT NULL,
        weather_policy            TEXT NOT NULL,
        event_frequency           TEXT NOT NULL,
        notes_json                TEXT NOT NULL,
        parent_experiment_id      TEXT,
        created_at                INTEGER NOT NULL,
        updated_at                INTEGER NOT NULL,
        completed_at              INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_experiments_created
        ON experiments (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_experiments_status
        ON experiments (status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_experiments_baseline
        ON experiments (baseline_snapshot_id);

      CREATE TABLE IF NOT EXISTS experiment_scenarios (
        experiment_id        TEXT NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
        id                   TEXT NOT NULL,
        name                 TEXT NOT NULL,
        description          TEXT NOT NULL DEFAULT '',
        category             TEXT NOT NULL,
        status               TEXT NOT NULL,
        variables_json       TEXT NOT NULL,
        interventions_json   TEXT NOT NULL,
        completed_ticks      INTEGER NOT NULL DEFAULT 0,
        target_ticks         INTEGER NOT NULL,
        checkpoint_tick      INTEGER NOT NULL DEFAULT 0,
        initial_metrics_json TEXT,
        post_metrics_json    TEXT,
        final_metrics_json   TEXT,
        samples_json         TEXT NOT NULL DEFAULT '[]',
        event_totals_json    TEXT NOT NULL,
        error                TEXT,
        preview              TEXT,
        final_state          TEXT,
        checkpoint_state     TEXT,
        run_generation       INTEGER NOT NULL DEFAULT 0,
        updated_at           INTEGER NOT NULL,
        PRIMARY KEY (experiment_id, id)
      );

      CREATE INDEX IF NOT EXISTS idx_experiment_scenarios_experiment
        ON experiment_scenarios (experiment_id, category, id);
    `);
  },
};
