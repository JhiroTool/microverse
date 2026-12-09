import type { Migration } from './migration';

/**
 * Migration 001 — the Phase 01 schema.
 *
 * Only data the application actually reads and writes today is created here:
 * application preferences and world configurations. Terrain, vegetation,
 * organism and environmental tables are deliberately absent until their
 * structures are finalized in later phases.
 */
export const migration001: Migration = {
  version: 1,
  name: 'initial_schema',
  async up(database) {
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key        TEXT PRIMARY KEY NOT NULL,
        value      TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS worlds (
        id                          TEXT PRIMARY KEY NOT NULL,
        name                        TEXT NOT NULL,
        biome_id                    TEXT NOT NULL,
        seed                        INTEGER NOT NULL,
        width                       INTEGER NOT NULL,
        height                      INTEGER NOT NULL,
        initial_temperature         INTEGER NOT NULL,
        initial_humidity            INTEGER NOT NULL,
        initial_water_coverage      INTEGER NOT NULL,
        initial_vegetation_density  INTEGER NOT NULL,
        lifecycle_status            TEXT NOT NULL DEFAULT 'configured',
        schema_version              INTEGER NOT NULL DEFAULT 1,
        created_at                  INTEGER NOT NULL,
        updated_at                  INTEGER NOT NULL,
        last_opened_at              INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_worlds_updated_at
        ON worlds (updated_at DESC);
    `);
  },
};
