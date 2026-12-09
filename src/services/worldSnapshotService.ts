import {
  copySnapshotToWorld,
  createSnapshot,
  deleteSnapshot,
  getSnapshot,
  listSnapshots,
  restoreSnapshot,
  updateSnapshotMetadata,
  type RestoreOutcome,
} from '@/database/repositories/snapshotRepository';
import { getWorld, insertWorld, deleteWorld } from '@/database/repositories/worldsRepository';
import {
  MAX_MANUAL_SNAPSHOTS,
  MAX_SAFETY_SNAPSHOTS,
  MAX_SNAPSHOT_BYTES,
  SNAPSHOT_DESCRIPTION_MAX_LENGTH,
  SNAPSHOT_NAME_MAX_LENGTH,
  SNAPSHOT_SCHEMA_VERSION,
  validateSnapshotName,
  type SnapshotMetadata,
  type SnapshotType,
  type SnapshotUsage,
} from '@/domain/snapshots/types';
import { defaultProgressionState } from '@/domain/progression/types';
import { WORLD_SCHEMA_VERSION, type World } from '@/domain/world/types';
import { buildCopyName } from '@/domain/world/naming';
import { WORLD_NAME_MAX_LENGTH } from '@/domain/world/constants';
import { createLocalId } from '@/utils/random';

export class SnapshotServiceError extends Error {
  readonly code: 'limit' | 'missing' | 'unsafe' | 'invalid';

  constructor(code: 'limit' | 'missing' | 'unsafe' | 'invalid', message: string) {
    super(message);
    this.name = 'SnapshotServiceError';
    this.code = code;
  }
}

function timestampLabel(now: number): string {
  return new Date(now).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function listWorldSnapshots(worldId: string): Promise<SnapshotMetadata[]> {
  return listSnapshots(worldId);
}

export async function listRecoveryCheckpoints(worldId: string): Promise<SnapshotMetadata[]> {
  const all = await listSnapshots(worldId, true);
  return all.filter((snapshot) => snapshot.type === 'recovery');
}

export async function snapshotUsage(worldId: string): Promise<SnapshotUsage> {
  const snapshots = await listSnapshots(worldId, true);
  let manualCount = 0;
  let safetyCount = 0;
  let totalBytes = 0;
  for (const snapshot of snapshots) {
    totalBytes += snapshot.byteSize;
    if (snapshot.type === 'manual') {
      manualCount += 1;
    } else if (snapshot.type !== 'recovery') {
      safetyCount += 1;
    }
  }
  return {
    manualCount,
    safetyCount,
    totalBytes,
    manualLimit: MAX_MANUAL_SNAPSHOTS,
    safetyLimit: MAX_SAFETY_SNAPSHOTS,
    byteLimit: MAX_SNAPSHOT_BYTES,
  };
}

async function oldestOfType(worldId: string, types: readonly SnapshotType[]): Promise<SnapshotMetadata | null> {
  const all = await listSnapshots(worldId, true);
  const matching = all.filter((snapshot) => types.includes(snapshot.type));
  return matching.length === 0 ? null : matching[matching.length - 1] ?? null;
}

export interface CreateSnapshotOptions {
  worldId: string;
  name: string;
  description?: string;
  type?: SnapshotType;
}

export async function createWorldSnapshot(
  options: CreateSnapshotOptions,
): Promise<SnapshotMetadata> {
  const nameIssue = validateSnapshotName(options.name);
  if (nameIssue) {
    throw new SnapshotServiceError('invalid', nameIssue);
  }
  const description = (options.description ?? '').trim().slice(0, SNAPSHOT_DESCRIPTION_MAX_LENGTH);
  const type = options.type ?? 'manual';
  const world = await getWorld(options.worldId);
  if (!world) {
    throw new SnapshotServiceError('missing', 'That world no longer exists.');
  }

  const usage = await snapshotUsage(world.id);
  if (type === 'manual' && usage.manualCount >= usage.manualLimit) {
    throw new SnapshotServiceError(
      'limit',
      `This world already has ${usage.manualLimit} manual snapshots. Delete one before creating another.`,
    );
  }
  if (usage.totalBytes >= usage.byteLimit) {
    throw new SnapshotServiceError(
      'limit',
      'Snapshot storage is full. Delete a snapshot before creating another.',
    );
  }
  if (type === 'safety' || type === 'pre_destructive') {
    if (usage.safetyCount >= usage.safetyLimit) {
      // Automatic safety snapshots rotate; user-created manual snapshots never do.
      const oldest = await oldestOfType(world.id, ['safety', 'pre_destructive']);
      if (oldest) {
        await deleteSnapshot(oldest.id);
      }
    }
  }
  if (type === 'recovery') {
    const recoveries = (await listSnapshots(world.id, true)).filter(
      (snapshot) => snapshot.type === 'recovery',
    );
    if (recoveries.length >= 2) {
      const oldest = recoveries[recoveries.length - 1];
      if (oldest) {
        await deleteSnapshot(oldest.id);
      }
    }
  }

  const snapshot = await createSnapshot({
    world,
    snapshotId: createLocalId(),
    name: options.name.trim().slice(0, SNAPSHOT_NAME_MAX_LENGTH),
    description,
    type,
    createdAt: Date.now(),
  });
  if (snapshot.byteSize + usage.totalBytes > MAX_SNAPSHOT_BYTES) {
    await deleteSnapshot(snapshot.id);
    throw new SnapshotServiceError(
      'limit',
      'This snapshot would exceed the local snapshot storage budget.',
    );
  }
  return snapshot;
}

export async function createManualSnapshot(
  worldId: string,
  name: string,
  description: string,
): Promise<SnapshotMetadata> {
  return createWorldSnapshot({ worldId, name, description, type: 'manual' });
}

export async function createSafetySnapshot(
  worldId: string,
  reason: string,
): Promise<SnapshotMetadata> {
  return createWorldSnapshot({
    worldId,
    name: `Safety before ${reason}`,
    description: `Created automatically on ${timestampLabel(Date.now())}.`,
    type: 'safety',
  });
}

export async function createRecoveryCheckpoint(worldId: string): Promise<void> {
  try {
    await createWorldSnapshot({
      worldId,
      name: 'Automatic recovery point',
      description: 'Maintained locally for interrupted or invalid saves.',
      type: 'recovery',
    });
  } catch {
    // Recovery points are best-effort; a full storage budget must never block
    // the user's explicit operation.
  }
}

export async function renameWorldSnapshot(
  snapshotId: string,
  name: string,
  description: string,
): Promise<void> {
  const issue = validateSnapshotName(name);
  if (issue) {
    throw new SnapshotServiceError('invalid', issue);
  }
  await updateSnapshotMetadata(
    snapshotId,
    name.trim().slice(0, SNAPSHOT_NAME_MAX_LENGTH),
    description.trim().slice(0, SNAPSHOT_DESCRIPTION_MAX_LENGTH),
  );
}

export async function removeWorldSnapshot(snapshotId: string): Promise<void> {
  const deleted = await deleteSnapshot(snapshotId);
  if (!deleted) {
    throw new SnapshotServiceError('missing', 'That snapshot no longer exists.');
  }
}

export interface RestoreSnapshotOptions {
  snapshotId: string;
  createSafety: boolean;
}

/**
 * Restores a snapshot after (optionally) preserving the current world. Callers
 * must first stop simulation and flush autosave so no stale writer remains.
 */
export async function restoreWorldSnapshot(
  options: RestoreSnapshotOptions,
): Promise<RestoreOutcome> {
  const snapshot = await getSnapshot(options.snapshotId);
  if (!snapshot) {
    throw new SnapshotServiceError('missing', 'That snapshot no longer exists.');
  }
  if (snapshot.snapshotSchemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    throw new SnapshotServiceError('invalid', 'That snapshot is not compatible with this version.');
  }
  if (options.createSafety) {
    try {
      await createSafetySnapshot(snapshot.worldId, `restoring “${snapshot.name}”`);
    } catch (error) {
      throw new SnapshotServiceError(
        'unsafe',
        error instanceof Error
          ? `A safety snapshot could not be created: ${error.message}`
          : 'A safety snapshot could not be created.',
      );
    }
  }
  return restoreSnapshot(snapshot.id, Date.now());
}

/**
 * Creates an independent world from a snapshot. The source world and snapshot
 * remain untouched; the new world starts paused with offline evolution off.
 */
export async function createWorldFromSnapshot(snapshotId: string): Promise<World> {
  const snapshot = await getSnapshot(snapshotId);
  if (!snapshot) {
    throw new SnapshotServiceError('missing', 'That snapshot no longer exists.');
  }
  const source = await getWorld(snapshot.worldId);
  if (!source) {
    throw new SnapshotServiceError('missing', 'The source world no longer exists.');
  }
  const now = Date.now();
  const copy: World = {
    ...source,
    id: createLocalId(),
    name: buildCopyName(source.name, WORLD_NAME_MAX_LENGTH),
    schemaVersion: WORLD_SCHEMA_VERSION,
    lifecycleStatus: 'ready',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: null,
    simulation: source.simulation
      ? { ...source.simulation, status: 'paused' }
      : source.simulation,
    progression: defaultProgressionState(now),
  };

  await insertWorld(copy);
  try {
    await copySnapshotToWorld(snapshot.id, copy.id, now);
  } catch (error) {
    await deleteWorld(copy.id).catch(() => undefined);
    throw error;
  }
  return copy;
}
