import type { SQLiteDatabase } from 'expo-sqlite';

import { DatabaseErrorMessages, toDatabaseError } from '../errors';
import { migration001 } from './001_initial';
import { migration002 } from './002_terrain';
import { migration003 } from './003_simulation';
import { migration004 } from './004_vegetation';
import { migration005 } from './005_organisms';
import { migration006 } from './006_snapshots';
import { migration007 } from './007_offline_progression';
import { migration008 } from './008_analytics';
import { migration009 } from './009_experiments';
import { migration010 } from './010_goals';
import type { Migration } from './migration';

/** Ordered, append-only. Never renumber or edit a released migration. */
export const MIGRATIONS: readonly Migration[] = [
  migration001,
  migration002,
  migration003,
  migration004,
  migration005,
  migration006,
  migration007,
  migration008,
  migration009,
  migration010,
];

async function readUserVersion(database: SQLiteDatabase): Promise<number> {
  const row = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  const version = row?.user_version ?? 0;
  return Number.isInteger(version) && version > 0 ? version : 0;
}

/**
 * Applies pending migrations sequentially. Each migration and its version bump
 * run in one transaction: a failure leaves `user_version` untouched, so an
 * interrupted start re-runs the same migration instead of skipping it.
 */
export async function runMigrations(database: SQLiteDatabase): Promise<number> {
  try {
    let current = await readUserVersion(database);

    for (const migration of MIGRATIONS) {
      if (migration.version <= current) {
        continue;
      }
      await database.withExclusiveTransactionAsync(async (transaction) => {
        await migration.up(transaction);
        // Version comes from our own constant list, never from user input.
        await transaction.execAsync(`PRAGMA user_version = ${Math.trunc(migration.version)};`);
      });
      current = migration.version;
    }

    return current;
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.migrate);
  }
}
