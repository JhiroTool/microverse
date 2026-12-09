import type { Migration } from './migration';

/**
 * Migration 010: optional world goals (challenge mode).
 *
 * Every column is nullable or defaulted, so worlds created before this build
 * stay valid sandbox worlds.
 */
export const migration010: Migration = {
  version: 10,
  name: 'world_goals',
  async up(database): Promise<void> {
    await database.execAsync(`
      ALTER TABLE worlds ADD COLUMN goal_id TEXT;
      ALTER TABLE worlds ADD COLUMN goal_status TEXT NOT NULL DEFAULT 'active';
      ALTER TABLE worlds ADD COLUMN goal_started_tick INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN goal_stars INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN goal_completed_tick INTEGER;
    `);
  },
};
