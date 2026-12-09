import type { WorldGoalState } from '@/domain/challenges/types';
import { validateWorldConfig, validateWorldName } from '@/domain/world/validation';
import type { World } from '@/domain/world/types';

import { getDatabase } from '../client';
import { DatabaseError, DatabaseErrorMessages, toDatabaseError } from '../errors';
import { mapWorldRow, toWorldRow, type WorldRow } from '../mappers/worldMapper';

const SELECT_COLUMNS = `
  id, name, biome_id, seed, width, height,
  initial_temperature, initial_humidity, initial_water_coverage, initial_vegetation_density,
  initial_biodiversity, lifecycle_status, schema_version, created_at, updated_at, last_opened_at,
  generation_version, terrain_revision, generated_at, preview_revision, preview,
  simulation_schema_version, simulation_rules_version, simulation_tick, simulation_speed,
  simulation_status, simulation_temperature, simulation_humidity, simulation_rainfall,
  simulation_weather, simulation_state, simulation_revision, simulation_saved_at,
  offline_enabled, offline_rate, offline_max_hours, offline_allow_manually_paused,
  progression_accounted_through, offline_remainder, offline_last_summary, manually_paused,
  goal_id, goal_status, goal_started_tick, goal_stars, goal_completed_tick
`;

export async function listWorlds(): Promise<World[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<WorldRow>(
      `SELECT ${SELECT_COLUMNS} FROM worlds ORDER BY updated_at DESC;`,
    );

    const worlds: World[] = [];
    let skipped = 0;
    for (const row of rows) {
      const world = mapWorldRow(row);
      if (world === null) {
        skipped += 1;
        continue;
      }
      worlds.push(world);
    }
    if (skipped > 0) {
      console.warn(`[microverse] Skipped ${skipped} malformed world record(s).`);
    }
    return worlds;
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.readWorlds);
  }
}

export async function getWorld(id: string): Promise<World | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<WorldRow>(
      `SELECT ${SELECT_COLUMNS} FROM worlds WHERE id = ?;`,
      [id],
    );
    return row ? mapWorldRow(row) : null;
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.readWorlds);
  }
}

export async function countWorlds(): Promise<number> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM worlds;');
    return row?.count ?? 0;
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.readWorlds);
  }
}

export async function insertWorld(world: World): Promise<void> {
  const validation = validateWorldConfig(world);
  if (!validation.ok) {
    throw new DatabaseError(
      validation.issues[0]?.message ?? 'This world configuration is not valid.',
    );
  }

  const row = toWorldRow(world);

  try {
    const database = await getDatabase();
    await database.runAsync(
      `INSERT INTO worlds (
        id, name, biome_id, seed, width, height,
        initial_temperature, initial_humidity, initial_water_coverage, initial_vegetation_density,
        initial_biodiversity, lifecycle_status, schema_version, created_at, updated_at, last_opened_at,
        generation_version, terrain_revision, generated_at, preview_revision, preview,
        simulation_schema_version, simulation_rules_version, simulation_tick, simulation_speed,
        simulation_status, simulation_temperature, simulation_humidity, simulation_rainfall,
        simulation_weather, simulation_state, simulation_revision, simulation_saved_at,
        offline_enabled, offline_rate, offline_max_hours, offline_allow_manually_paused,
        progression_accounted_through, offline_remainder, offline_last_summary, manually_paused,
        goal_id, goal_status, goal_started_tick, goal_stars, goal_completed_tick
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        row.id,
        row.name,
        row.biome_id,
        row.seed,
        row.width,
        row.height,
        row.initial_temperature,
        row.initial_humidity,
        row.initial_water_coverage,
        row.initial_vegetation_density,
        row.initial_biodiversity,
        row.lifecycle_status,
        row.schema_version,
        row.created_at,
        row.updated_at,
        row.last_opened_at,
        row.generation_version,
        row.terrain_revision,
        row.generated_at,
        row.preview_revision,
        row.preview,
        row.simulation_schema_version,
        row.simulation_rules_version,
        row.simulation_tick,
        row.simulation_speed,
        row.simulation_status,
        row.simulation_temperature,
        row.simulation_humidity,
        row.simulation_rainfall,
        row.simulation_weather,
        row.simulation_state,
        row.simulation_revision,
        row.simulation_saved_at,
        row.offline_enabled,
        row.offline_rate,
        row.offline_max_hours,
        row.offline_allow_manually_paused,
        row.progression_accounted_through,
        row.offline_remainder,
        row.offline_last_summary,
        row.manually_paused,
        row.goal_id,
        row.goal_status,
        row.goal_started_tick,
        row.goal_stars,
        row.goal_completed_tick,
      ],
    );
  } catch (error) {
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw toDatabaseError(error, DatabaseErrorMessages.writeWorld);
  }
}

export async function renameWorld(id: string, name: string, updatedAt: number): Promise<number> {
  const validation = validateWorldName(name);
  if (!validation.ok) {
    throw new DatabaseError(validation.issues[0]?.message ?? 'That name cannot be used.');
  }

  try {
    const database = await getDatabase();
    const result = await database.runAsync(
      'UPDATE worlds SET name = ?, updated_at = ? WHERE id = ?;',
      [validation.value, updatedAt, id],
    );
    return result.changes;
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.writeWorld);
  }
}

export async function updateWorldGoal(
  id: string,
  goal: WorldGoalState,
  updatedAt: number,
): Promise<number> {
  try {
    const database = await getDatabase();
    const result = await database.runAsync(
      `UPDATE worlds SET
         goal_id = ?, goal_status = ?, goal_started_tick = ?, goal_stars = ?, goal_completed_tick = ?,
         updated_at = ?
       WHERE id = ?;`,
      [
        goal.goalId,
        goal.status,
        goal.startedTick,
        goal.stars,
        goal.completedTick,
        updatedAt,
        id,
      ],
    );
    return result.changes;
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.writeWorld);
  }
}

export async function touchWorldOpened(id: string, openedAt: number): Promise<void> {
  try {
    const database = await getDatabase();
    await database.runAsync('UPDATE worlds SET last_opened_at = ? WHERE id = ?;', [openedAt, id]);
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.writeWorld);
  }
}

export async function setWorldLifecycleStatus(
  id: string,
  status: World['lifecycleStatus'],
  updatedAt: number,
): Promise<void> {
  try {
    const database = await getDatabase();
    await database.runAsync('UPDATE worlds SET lifecycle_status = ?, updated_at = ? WHERE id = ?;', [
      status,
      updatedAt,
      id,
    ]);
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.writeWorld);
  }
}

export async function deleteWorld(id: string): Promise<number> {
  try {
    const database = await getDatabase();
    const result = await database.runAsync('DELETE FROM worlds WHERE id = ?;', [id]);
    return result.changes;
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.deleteWorld);
  }
}

export async function deleteAllWorlds(): Promise<number> {
  try {
    const database = await getDatabase();
    const result = await database.runAsync('DELETE FROM worlds;');
    return result.changes;
  } catch (error) {
    throw toDatabaseError(error, DatabaseErrorMessages.deleteWorld);
  }
}
