import { getDatabase } from '../client';
import { DatabaseErrorMessages, toDatabaseError } from '../errors';

interface SettingRow {
  key: string;
  value: string;
}

/** Reads every stored preference as a flat map. Missing keys are simply absent. */
export async function readSettings(): Promise<Record<string, string>> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<SettingRow>('SELECT key, value FROM app_settings;');
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.readSettings);
  }
}

interface SettingEntry {
  key: string;
  value: string;
}

/**
 * Writes one or more preferences in a single transaction so a multi-toggle
 * change can never be half-persisted.
 */
export async function writeSettings(entries: readonly SettingEntry[]): Promise<void> {
  if (entries.length === 0) {
    return;
  }
  const now = Date.now();

  try {
    const database = await getDatabase();
    await database.withExclusiveTransactionAsync(async (transaction) => {
      for (const entry of entries) {
        await transaction.runAsync(
          `INSERT INTO app_settings (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
          [entry.key, entry.value, now],
        );
      }
    });
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.writeSettings);
  }
}

export async function writeSetting(key: string, value: string): Promise<void> {
  await writeSettings([{ key, value }]);
}
