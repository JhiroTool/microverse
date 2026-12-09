import type { Migration } from './migration';

/**
 * Phase 05: autonomous organisms.
 *
 * Organism state is one bounded JSON document beside the world row, so it is
 * written in the same transaction as terrain, environment and vegetation. A
 * Phase 04 world has `organism_initialized = 0` and is upgraded to an empty,
 * explicitly initialized organism collection when it is opened.
 */
export const migration005: Migration = {
  version: 5,
  name: 'autonomous_organisms',
  async up(database): Promise<void> {
    await database.execAsync(`
      ALTER TABLE worlds ADD COLUMN initial_biodiversity TEXT NOT NULL DEFAULT 'none';
      ALTER TABLE worlds ADD COLUMN organism_schema_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN organism_rules_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN organism_revision INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN organism_initialized INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN organism_population INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE worlds ADD COLUMN organism_state TEXT;
    `);

    await database.execAsync('UPDATE worlds SET schema_version = 5;');
  },
};
