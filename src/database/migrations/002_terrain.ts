import type { SQLiteDatabase } from 'expo-sqlite';

import type { Migration } from './migration';

/**
 * Phase 02: generated terrain.
 *
 * Worlds keep their configuration columns untouched; generation state is added
 * alongside it. `terrain_chunks` stores 16 × 16 chunks of packed planes so a
 * large world is a couple of dozen rows, not thousands of tile rows.
 *
 * Existing Phase 01 rows are preserved: the new columns have defaults, and the
 * legacy `initialized` status (unused in Phase 01) maps to `ready`.
 */
export const migration002: Migration = {
  version: 2,
  name: 'generated_terrain',
  async up(database: SQLiteDatabase): Promise<void> {
    await database.execAsync(`
      ALTER TABLE worlds ADD COLUMN generation_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN terrain_revision INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN generated_at INTEGER;
      ALTER TABLE worlds ADD COLUMN preview_revision INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN preview TEXT;
    `);

    await database.execAsync(`
      UPDATE worlds SET lifecycle_status = 'ready' WHERE lifecycle_status = 'initialized';
      UPDATE worlds SET schema_version = 2;
    `);

    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS terrain_chunks (
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        chunk_x INTEGER NOT NULL,
        chunk_y INTEGER NOT NULL,
        chunk_width INTEGER NOT NULL,
        chunk_height INTEGER NOT NULL,
        terrain_revision INTEGER NOT NULL,
        data BLOB NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (world_id, chunk_index)
      );
      CREATE INDEX IF NOT EXISTS idx_terrain_chunks_world ON terrain_chunks(world_id);
    `);
  },
};
