import { DatabaseSync } from 'node:sqlite';

export interface TestDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertRowid: number }>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  withExclusiveTransactionAsync(work: (tx: TestDatabase) => Promise<void>): Promise<void>;
  raw: DatabaseSync;
}

export function createTestDatabase(): TestDatabase {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  const database: TestDatabase = {
    raw,
    execAsync: async (sql: string) => {
      raw.exec(sql);
    },
    runAsync: async (sql: string, params: unknown[] = []) => {
      const result = raw.prepare(sql).run(...(params as never[])) as {
        changes: number | bigint;
        lastInsertRowid: number | bigint;
      };
      return {
        changes: Number(result.changes),
        lastInsertRowid: Number(result.lastInsertRowid),
      };
    },
    getAllAsync: async <T>(sql: string, params: unknown[] = []) =>
      raw.prepare(sql).all(...(params as never[])) as T[],
    getFirstAsync: async <T>(sql: string, params: unknown[] = []) =>
      (raw.prepare(sql).get(...(params as never[])) as T | undefined) ?? null,
    withExclusiveTransactionAsync: async (work) => {
      raw.exec('BEGIN;');
      try {
        await work(database);
        raw.exec('COMMIT;');
      } catch (error) {
        raw.exec('ROLLBACK;');
        throw error;
      }
    },
  };
  return database;
}

export const WORLD_INSERT = `
  INSERT INTO worlds (
    id, name, biome_id, seed, width, height,
    initial_temperature, initial_humidity, initial_water_coverage,
    initial_vegetation_density, lifecycle_status, schema_version,
    created_at, updated_at
  ) VALUES (?, ?, 'temperate_forest', 42, 24, 24, 18, 60, 20, 30, 'ready', 7, 1, 2);
`;
