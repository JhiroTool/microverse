import type { Migration } from './migration';

/**
 * Phase 03: environmental simulation.
 *
 * Simulation state lives on the world row, next to the configuration and
 * terrain revisions. Scalar values get their own columns (useful for
 * diagnostics); the structured remainder — controls, RNG state, sunlight and
 * rain duration — is one small JSON document in `simulation_state`.
 *
 * `simulation_schema_version = 0` means "not initialized yet": Phase 02 worlds
 * keep their terrain untouched and are initialized when they are opened.
 */
export const migration003: Migration = {
  version: 3,
  name: 'environmental_simulation',
  async up(database): Promise<void> {
    await database.execAsync(`
      ALTER TABLE worlds ADD COLUMN simulation_schema_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN simulation_rules_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN simulation_tick INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN simulation_speed INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE worlds ADD COLUMN simulation_status TEXT NOT NULL DEFAULT 'paused';
      ALTER TABLE worlds ADD COLUMN simulation_temperature REAL NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN simulation_humidity REAL NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN simulation_rainfall REAL NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN simulation_weather TEXT NOT NULL DEFAULT 'clear';
      ALTER TABLE worlds ADD COLUMN simulation_state TEXT;
      ALTER TABLE worlds ADD COLUMN simulation_revision INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN simulation_saved_at INTEGER;
    `);

    await database.execAsync('UPDATE worlds SET schema_version = 3;');
  },
};
