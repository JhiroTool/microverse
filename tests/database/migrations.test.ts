import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

import { MIGRATIONS, runMigrations } from '@/database/migrations';

/**
 * Applies the real migration definitions to an in-memory SQLite database. This
 * verifies the executable DDL; the Android app uses expo-sqlite with the same
 * statements and transaction wrapper.
 */
interface FakeDatabase {
  execAsync(sql: string): Promise<void>;
  getFirstAsync(sql: string): Promise<unknown>;
  withExclusiveTransactionAsync(work: (tx: FakeDatabase) => Promise<void>): Promise<void>;
}

function fakeDatabase(db: DatabaseSync): FakeDatabase {
  const fake: FakeDatabase = {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    getFirstAsync: async (sql: string) => db.prepare(sql).get(),
    withExclusiveTransactionAsync: async (work) => {
      db.exec('BEGIN;');
      try {
        await work(fake);
        db.exec('COMMIT;');
      } catch (error) {
        db.exec('ROLLBACK;');
        throw error;
      }
    },
  };
  return fake;
}

const WORLD_INSERT = `
  INSERT INTO worlds (
    id, name, biome_id, seed, width, height,
    initial_temperature, initial_humidity, initial_water_coverage,
    initial_vegetation_density, lifecycle_status, schema_version,
    created_at, updated_at
  ) VALUES (
    'world-a', 'Old world', 'temperate_forest', 42, 24, 24,
    18, 60, 20, 30, 'ready', 3, 1, 2
  );
`;

describe('database migrations', () => {
  it('runs all migrations and records the current version', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const version = await runMigrations(fakeDatabase(db) as never);
      expect(version).toBe(10);

      const versionRow = db.prepare('PRAGMA user_version;').get() as { user_version: number };
      expect(versionRow.user_version).toBe(10);

      const analyticsTables = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table';")
        .all() as { name: string }[];
      expect(analyticsTables.map((table) => table.name)).toEqual(
        expect.arrayContaining([
          'history_segments',
          'analytics_samples',
          'species_metric_samples',
          'analytics_events',
          'analytics_daily',
          'offline_evolution_reports',
          'experiments',
          'experiment_scenarios',
        ]),
      );

      const columns = db.prepare('PRAGMA table_info(worlds);').all() as {
        name: string;
        notnull: number;
        dflt_value: string | null;
      }[];
      const names = columns.map((column) => column.name);
      expect(names).toEqual(
        expect.arrayContaining([
          'vegetation_schema_version',
          'vegetation_rules_version',
          'vegetation_revision',
          'vegetation_initialized',
          'vegetation_population',
          'vegetation_state',
          'initial_biodiversity',
          'organism_schema_version',
          'organism_rules_version',
          'organism_revision',
          'organism_initialized',
          'organism_population',
          'organism_state',
          'offline_enabled',
          'offline_rate',
          'offline_max_hours',
          'progression_accounted_through',
          'manually_paused',
          'goal_id',
          'goal_status',
          'goal_started_tick',
          'goal_stars',
          'goal_completed_tick',
        ]),
      );

      db.exec(WORLD_INSERT);
      const world = db
        .prepare(
          `SELECT schema_version, vegetation_initialized, vegetation_revision,
                  vegetation_population, vegetation_state,
                  organism_initialized, organism_revision,
                  organism_population, organism_state, initial_biodiversity,
                  progression_accounted_through, offline_enabled
           FROM worlds WHERE id = 'world-a';`,
        )
        .get() as Record<string, unknown>;
      expect(world.schema_version).toBe(3);
      expect(world.initial_biodiversity).toBe('none');
      expect(world.vegetation_initialized).toBe(0);
      expect(world.vegetation_revision).toBe(0);
      expect(world.vegetation_population).toBe(0);
      expect(world.vegetation_state).toBeNull();
      expect(world.organism_initialized).toBe(0);
      expect(world.organism_revision).toBe(0);
      expect(world.organism_population).toBe(0);
      expect(world.organism_state).toBeNull();
      expect(world.offline_enabled).toBe(0);
      expect(world.progression_accounted_through).toBeNull();

      const goal = db
        .prepare(
          `SELECT goal_id, goal_status, goal_started_tick, goal_stars, goal_completed_tick
           FROM worlds WHERE id = 'world-a';`,
        )
        .get() as Record<string, unknown>;
      expect(goal.goal_id).toBeNull();
      expect(goal.goal_status).toBe('active');
      expect(goal.goal_started_tick).toBe(0);
      expect(goal.goal_stars).toBe(0);
      expect(goal.goal_completed_tick).toBeNull();
    } finally {
      db.close();
    }
  });

  it('upgrades a Phase 03 world without changing terrain or configuration', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const fake = fakeDatabase(db);
      db.exec('BEGIN;');
      for (const migration of MIGRATIONS.filter((entry) => entry.version <= 3)) {
        await migration.up(fake as never);
        db.exec(`PRAGMA user_version = ${migration.version};`);
      }
      db.exec('COMMIT;');
      db.exec(WORLD_INSERT);

      const before = db
        .prepare('SELECT name, seed, width, height, initial_vegetation_density FROM worlds;')
        .get();

      const version = await runMigrations(fake as never);
      expect(version).toBe(10);

      const after = db
        .prepare(
          `SELECT name, seed, width, height, initial_vegetation_density,
                  schema_version, vegetation_initialized, vegetation_state,
                  organism_initialized, organism_state, progression_accounted_through
           FROM worlds;`,
        )
        .get() as Record<string, unknown>;

      expect(after.name).toBe((before as Record<string, unknown>).name);
      expect(after.seed).toBe(42);
      expect(after.width).toBe(24);
      expect(after.height).toBe(24);
      expect(after.initial_vegetation_density).toBe(30);
      expect(after.schema_version).toBe(7);
      expect(after.vegetation_initialized).toBe(0);
      expect(after.vegetation_state).toBeNull();
      expect(after.organism_initialized).toBe(0);
      expect(after.organism_state).toBeNull();
      expect(after.progression_accounted_through).toBe(2);
    } finally {
      db.close();
    }
  });
});
