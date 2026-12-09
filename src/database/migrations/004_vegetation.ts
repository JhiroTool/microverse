import type { Migration } from './migration';

/**
 * Phase 04: living vegetation.
 *
 * Vegetation entities, nutrients, organic matter and the biological RNG are one
 * compact BLOB beside the world row, so terrain, environment and biology save
 * together. `vegetation_initialized = 0` marks a Phase 02/03 world that has not
 * been upgraded yet; opening it generates plants from its saved density.
 */
export const migration004: Migration = {
  version: 4,
  name: 'living_vegetation',
  async up(database): Promise<void> {
    await database.execAsync(`
      ALTER TABLE worlds ADD COLUMN vegetation_schema_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN vegetation_rules_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN vegetation_revision INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN vegetation_initialized INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN vegetation_population INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN vegetation_state BLOB;
    `);

    await database.execAsync('UPDATE worlds SET schema_version = 4;');
  },
};
