import * as SQLite from 'expo-sqlite';

import { DatabaseErrorMessages, toDatabaseError } from './errors';

const DATABASE_NAME = 'microverse.db';

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
  const database = await SQLite.openDatabaseAsync(DATABASE_NAME);

  await database.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;
  `);

  return database;
}

/**
 * Single owner of the SQLite connection. The first caller opens the database;
 * every later caller awaits the same handle, which prevents duplicate
 * initialization when several screens mount at once.
 */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (databasePromise === null) {
    databasePromise = openDatabase().catch((error: unknown) => {
      databasePromise = null;
      throw toDatabaseError(error, DatabaseErrorMessages.open);
    });
  }
  return databasePromise;
}
