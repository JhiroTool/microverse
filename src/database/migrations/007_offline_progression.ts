import type { Migration } from './migration';

/**
 * Phase 07: offline progression policy, checkpoints and catch-up sessions.
 *
 * The checkpoint lives on the world row so it is committed in the same
 * transaction as terrain, environment and biology. That prevents an advanced
 * ecosystem from being paired with an older accounted-through timestamp (which
 * would re-apply the same absence).
 */
export const migration007: Migration = {
  version: 7,
  name: 'offline_progression',
  async up(database): Promise<void> {
    await database.execAsync(`
      ALTER TABLE worlds ADD COLUMN offline_enabled INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN offline_rate TEXT NOT NULL DEFAULT 'natural';
      ALTER TABLE worlds ADD COLUMN offline_max_hours INTEGER NOT NULL DEFAULT 8;
      ALTER TABLE worlds ADD COLUMN offline_allow_manually_paused INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN progression_accounted_through INTEGER;
      ALTER TABLE worlds ADD COLUMN offline_remainder REAL NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN offline_last_summary TEXT;
      ALTER TABLE worlds ADD COLUMN manually_paused INTEGER NOT NULL DEFAULT 0;

      UPDATE worlds
      SET progression_accounted_through = updated_at
      WHERE progression_accounted_through IS NULL;

      CREATE TABLE IF NOT EXISTS progression_sessions (
        id                  TEXT PRIMARY KEY NOT NULL,
        world_id            TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        requested_ticks     INTEGER NOT NULL,
        completed_ticks     INTEGER NOT NULL DEFAULT 0,
        status              TEXT NOT NULL,
        accounted_through   INTEGER NOT NULL,
        created_at          INTEGER NOT NULL,
        updated_at          INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_progression_sessions_world
        ON progression_sessions (world_id, created_at DESC);
    `);

    await database.execAsync('UPDATE worlds SET schema_version = 7;');
  },
};
