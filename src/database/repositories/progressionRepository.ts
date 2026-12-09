import { getDatabase } from '@/database/client';
import { toDatabaseError } from '@/database/errors';
import type { OfflinePolicy } from '@/domain/progression/types';

export async function saveOfflinePolicy(
  worldId: string,
  policy: OfflinePolicy,
): Promise<void> {
  try {
    const database = await getDatabase();
    await database.runAsync(
      `UPDATE worlds SET
         offline_enabled = ?, offline_rate = ?, offline_max_hours = ?,
         offline_allow_manually_paused = ?
       WHERE id = ?;`,
      [
        policy.enabled ? 1 : 0,
        policy.rate,
        policy.maxHours,
        policy.allowWhilePaused ? 1 : 0,
        worldId,
      ],
    );
  } catch (error) {
    throw toDatabaseError(error, 'Your evolution settings could not be saved.');
  }
}

export async function setManualPause(worldId: string, paused: boolean): Promise<void> {
  try {
    const database = await getDatabase();
    await database.runAsync('UPDATE worlds SET manually_paused = ? WHERE id = ?;', [
      paused ? 1 : 0,
      worldId,
    ]);
  } catch (error) {
    throw toDatabaseError(error, 'The world pause state could not be saved.');
  }
}

export interface CatchUpSessionRecord {
  id: string;
  worldId: string;
  requestedTicks: number;
  completedTicks: number;
  status: 'running' | 'complete' | 'cancelled' | 'failed' | 'interrupted';
  accountedThrough: number;
  createdAt: number;
  updatedAt: number;
}

interface SessionRow {
  id: string;
  world_id: string;
  requested_ticks: number;
  completed_ticks: number;
  status: string;
  accounted_through: number;
  created_at: number;
  updated_at: number;
}

function mapSession(row: SessionRow): CatchUpSessionRecord {
  const status =
    row.status === 'complete' ||
    row.status === 'cancelled' ||
    row.status === 'failed' ||
    row.status === 'interrupted'
      ? row.status
      : 'running';
  return {
    id: row.id,
    worldId: row.world_id,
    requestedTicks: row.requested_ticks,
    completedTicks: row.completed_ticks,
    status,
    accountedThrough: row.accounted_through,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function startCatchUpSession(
  record: Omit<CatchUpSessionRecord, 'updatedAt'>,
): Promise<void> {
  try {
    const database = await getDatabase();
    // A previous running session can only exist after an interrupted launch.
    // It is marked interrupted; uncommitted work is repeated safely from the
    // last committed checkpoint, so no completed ticks are applied twice.
    await database.runAsync(
      `UPDATE progression_sessions SET status = 'interrupted', updated_at = ?
       WHERE world_id = ? AND status = 'running';`,
      [record.createdAt, record.worldId],
    );
    await database.runAsync(
      `INSERT INTO progression_sessions
        (id, world_id, requested_ticks, completed_ticks, status, accounted_through, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        record.id,
        record.worldId,
        record.requestedTicks,
        record.completedTicks,
        record.status,
        record.accountedThrough,
        record.createdAt,
        record.createdAt,
      ],
    );
    // Keep only the recent bounded history; catch-up sessions are diagnostic,
    // not an unbounded analytics log.
    await database.runAsync(
      `DELETE FROM progression_sessions
       WHERE world_id = ? AND id NOT IN (
         SELECT id FROM progression_sessions WHERE world_id = ?
         ORDER BY created_at DESC LIMIT 20
       );`,
      [record.worldId, record.worldId],
    );
  } catch (error) {
    throw toDatabaseError(error, 'The evolution session could not be recorded.');
  }
}

export async function finishCatchUpSession(
  sessionId: string,
  completedTicks: number,
  status: CatchUpSessionRecord['status'],
  accountedThrough: number,
): Promise<void> {
  try {
    const database = await getDatabase();
    await database.runAsync(
      `UPDATE progression_sessions
       SET completed_ticks = ?, status = ?, accounted_through = ?, updated_at = ?
       WHERE id = ?;`,
      [completedTicks, status, accountedThrough, Date.now(), sessionId],
    );
  } catch (error) {
    throw toDatabaseError(error, 'The evolution session could not be updated.');
  }
}

export async function recentCatchUpSessions(
  worldId: string,
  limit = 5,
): Promise<CatchUpSessionRecord[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<SessionRow>(
      `SELECT id, world_id, requested_ticks, completed_ticks, status,
              accounted_through, created_at, updated_at
       FROM progression_sessions WHERE world_id = ?
       ORDER BY created_at DESC LIMIT ?;`,
      [worldId, Math.max(1, Math.min(50, limit))],
    );
    return rows.map(mapSession);
  } catch (error) {
    throw toDatabaseError(error, 'Evolution history could not be read.');
  }
}
