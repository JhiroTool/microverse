import type { SQLiteDatabase } from 'expo-sqlite';

export interface Migration {
  /** Monotonic version stored in SQLite's `user_version`. */
  version: number;
  name: string;
  up: (database: SQLiteDatabase) => Promise<void>;
}
