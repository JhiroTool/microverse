import type { Migration } from './migration';

/**
 * Phase 06: restoration points.
 *
 * A snapshot has its own immutable copy of terrain chunks plus the complete
 * simulation, vegetation and organism documents. Active-world edits can never
 * mutate a snapshot row.
 */
export const migration006: Migration = {
  version: 6,
  name: 'world_snapshots',
  async up(database): Promise<void> {
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS world_snapshots (
        id                          TEXT PRIMARY KEY NOT NULL,
        world_id                    TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        name                        TEXT NOT NULL,
        description                 TEXT NOT NULL DEFAULT '',
        snapshot_type               TEXT NOT NULL DEFAULT 'manual',
        created_at                  INTEGER NOT NULL,
        simulated_tick              INTEGER NOT NULL,
        snapshot_schema_version     INTEGER NOT NULL,
        simulation_rules_version    INTEGER NOT NULL,
        config_json                 TEXT NOT NULL,
        generation_version          INTEGER NOT NULL DEFAULT 0,
        terrain_revision            INTEGER NOT NULL DEFAULT 0,
        preview                     TEXT,
        preview_revision            INTEGER NOT NULL DEFAULT 0,
        world_schema_version        INTEGER NOT NULL DEFAULT 6,
        simulation_schema_version   INTEGER NOT NULL,
        simulation_tick             INTEGER NOT NULL,
        simulation_speed            INTEGER NOT NULL,
        simulation_status           TEXT NOT NULL,
        simulation_temperature      REAL NOT NULL,
        simulation_humidity         REAL NOT NULL,
        simulation_rainfall         REAL NOT NULL,
        simulation_weather          TEXT NOT NULL,
        simulation_state            TEXT,
        simulation_revision         INTEGER NOT NULL,
        simulation_saved_at         INTEGER,
        vegetation_schema_version   INTEGER NOT NULL,
        vegetation_rules_version    INTEGER NOT NULL,
        vegetation_revision         INTEGER NOT NULL,
        vegetation_initialized      INTEGER NOT NULL,
        vegetation_population       INTEGER NOT NULL,
        vegetation_state            BLOB,
        organism_schema_version     INTEGER NOT NULL,
        organism_rules_version      INTEGER NOT NULL,
        organism_revision           INTEGER NOT NULL,
        organism_initialized        INTEGER NOT NULL,
        organism_population         INTEGER NOT NULL,
        organism_state              TEXT,
        byte_size                   INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_world_snapshots_world
        ON world_snapshots (world_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS snapshot_terrain_chunks (
        snapshot_id   TEXT NOT NULL REFERENCES world_snapshots(id) ON DELETE CASCADE,
        chunk_index   INTEGER NOT NULL,
        chunk_x       INTEGER NOT NULL,
        chunk_y       INTEGER NOT NULL,
        chunk_width   INTEGER NOT NULL,
        chunk_height  INTEGER NOT NULL,
        terrain_revision INTEGER NOT NULL,
        data          BLOB NOT NULL,
        PRIMARY KEY (snapshot_id, chunk_index)
      );
    `);

    await database.execAsync('UPDATE worlds SET schema_version = 6;');
  },
};
