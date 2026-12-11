import type { SQLiteBindValue } from 'expo-sqlite';

import { getDatabase } from '@/database/client';
import { DatabaseError, toDatabaseError } from '@/database/errors';
import {
  insertAnalyticsEventInTransaction,
  recordAnalyticsEvent,
  startHistorySegmentInTransaction,
} from '@/database/repositories/analyticsRepository';
import {
  ORGANISM_RULES_VERSION,
  ORGANISM_SCHEMA_VERSION,
  type OrganismState,
} from '@/domain/organisms/types';
import { SIMULATION_RULES_VERSION } from '@/domain/simulation/types';
import { isSupportedRulesVersion } from '@/domain/simulation/rules';
import {
  SNAPSHOT_SCHEMA_VERSION,
  type SnapshotMetadata,
  type SnapshotType,
} from '@/domain/snapshots/types';
import {
  VEGETATION_RULES_VERSION,
  VEGETATION_SCHEMA_VERSION,
} from '@/domain/vegetation/types';
import { WORLD_SCHEMA_VERSION, type World } from '@/domain/world/types';
import { decodeOrganisms, encodeOrganisms } from '@/engine/organisms/codec';
import { decodeVegetation, encodeVegetation } from '@/engine/vegetation/codec';
import { mapSimulationRow } from '@/database/mappers/simulationMapper';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { createTerrainGrid } from '@/domain/terrain/grid';
import { applyChunk, decodeChunk, totalChunkCount } from '@/engine/terrain/codec';
import type { VegetationState } from '@/domain/vegetation/types';

export const SnapshotErrorMessages = {
  read: 'Your snapshots could not be read from local storage.',
  write: 'This snapshot could not be saved.',
  missing: 'That snapshot no longer exists.',
  unsupported: 'This snapshot was created by an unsupported version.',
  corrupt: 'This snapshot is damaged and cannot be restored.',
  unavailable: 'Snapshots are unavailable until this world has generated terrain.',
} as const;

export class SnapshotLoadError extends Error {
  readonly kind: 'missing' | 'unsupported' | 'corrupt';

  constructor(kind: 'missing' | 'unsupported' | 'corrupt', message: string) {
    super(message);
    this.name = 'SnapshotLoadError';
    this.kind = kind;
  }
}

interface SnapshotRow {
  id: string;
  world_id: string;
  name: string;
  description: string;
  snapshot_type: string;
  created_at: number;
  simulated_tick: number;
  snapshot_schema_version: number;
  simulation_rules_version: number;
  config_json: string;
  generation_version: number;
  terrain_revision: number;
  preview: string | null;
  preview_revision: number;
  world_schema_version: number;
  simulation_schema_version: number;
  simulation_tick: number;
  simulation_speed: number;
  simulation_status: string;
  simulation_temperature: number;
  simulation_humidity: number;
  simulation_rainfall: number;
  simulation_weather: string;
  simulation_state: string | null;
  simulation_revision: number;
  simulation_saved_at: number | null;
  vegetation_schema_version: number;
  vegetation_rules_version: number;
  vegetation_revision: number;
  vegetation_initialized: number;
  vegetation_population: number;
  vegetation_state: Uint8Array | ArrayBuffer | null;
  organism_schema_version: number;
  organism_rules_version: number;
  organism_revision: number;
  organism_initialized: number;
  organism_population: number;
  organism_state: string | null;
  byte_size: number;
}

const SNAPSHOT_WORLD_COLUMNS = `
  id, world_id, name, description, snapshot_type, created_at, simulated_tick,
  snapshot_schema_version, simulation_rules_version, config_json,
  generation_version, terrain_revision, preview, preview_revision,
  world_schema_version, simulation_schema_version, simulation_tick,
  simulation_speed, simulation_status, simulation_temperature,
  simulation_humidity, simulation_rainfall, simulation_weather,
  simulation_state, simulation_revision, simulation_saved_at,
  vegetation_schema_version, vegetation_rules_version, vegetation_revision,
  vegetation_initialized, vegetation_population, vegetation_state,
  organism_schema_version, organism_rules_version, organism_revision,
  organism_initialized, organism_population, organism_state, byte_size
`;

function toBytes(value: SnapshotRow['vegetation_state']): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  return null;
}

function toMetadata(row: SnapshotRow): SnapshotMetadata {
  const type: SnapshotType =
    row.snapshot_type === 'safety' ||
          row.snapshot_type === 'pre_destructive' ||
      row.snapshot_type === 'recovery' ||
      row.snapshot_type === 'experiment'
      ? row.snapshot_type
      : 'manual';
  return {
    id: row.id,
    worldId: row.world_id,
    name: row.name,
    description: row.description,
    type,
    createdAt: row.created_at,
    simulatedTick: row.simulated_tick,
    snapshotSchemaVersion: row.snapshot_schema_version,
    simulationRulesVersion: row.simulation_rules_version,
    terrainRevision: row.terrain_revision,
    simulationRevision: row.simulation_revision,
    vegetationRevision: row.vegetation_revision,
    organismRevision: row.organism_revision,
    byteSize: row.byte_size,
    preview: row.preview,
    previewRevision: row.preview_revision,
  };
}

export async function listSnapshots(
  worldId: string,
  includeRecovery = false,
): Promise<SnapshotMetadata[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<SnapshotRow>(
      `SELECT ${SNAPSHOT_WORLD_COLUMNS} FROM world_snapshots
       WHERE world_id = ? ${includeRecovery ? '' : "AND snapshot_type != 'recovery'"}
       ORDER BY created_at DESC;`,
      [worldId],
    );
    return rows.map(toMetadata);
  } catch (error) {
    throw toDatabaseError(error, SnapshotErrorMessages.read);
  }
}

export async function getSnapshot(snapshotId: string): Promise<SnapshotMetadata | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<SnapshotRow>(
      `SELECT ${SNAPSHOT_WORLD_COLUMNS} FROM world_snapshots WHERE id = ?;`,
      [snapshotId],
    );
    return row ? toMetadata(row) : null;
  } catch (error) {
    throw toDatabaseError(error, SnapshotErrorMessages.read);
  }
}

export interface CreateSnapshotInput {
  world: World;
  snapshotId: string;
  name: string;
  description: string;
  type: SnapshotType;
  createdAt: number;
}

/** Copies active authoritative state and terrain chunks into an immutable row. */
export async function createSnapshot(input: CreateSnapshotInput): Promise<SnapshotMetadata> {
  const config = {
    biomeId: input.world.biomeId,
    seed: input.world.seed,
    width: input.world.width,
    height: input.world.height,
    initialTemperature: input.world.initialTemperature,
    initialHumidity: input.world.initialHumidity,
    initialWaterCoverage: input.world.initialWaterCoverage,
    initialVegetationDensity: input.world.initialVegetationDensity,
    initialBiodiversity: input.world.initialBiodiversity,
  };

  try {
    const database = await getDatabase();
    let metadata: SnapshotMetadata | null = null;

    await database.withExclusiveTransactionAsync(async (transaction) => {
      const active = await transaction.getFirstAsync<Record<string, unknown>>(
        `SELECT
           id, name, lifecycle_status, generation_version, terrain_revision,
           preview, preview_revision, schema_version,
           simulation_schema_version, simulation_rules_version, simulation_tick,
           simulation_speed, simulation_status, simulation_temperature,
           simulation_humidity, simulation_rainfall, simulation_weather,
           simulation_state, simulation_revision, simulation_saved_at,
           vegetation_schema_version, vegetation_rules_version, vegetation_revision,
           vegetation_initialized, vegetation_population, vegetation_state,
           organism_schema_version, organism_rules_version, organism_revision,
           organism_initialized, organism_population, organism_state
         FROM worlds WHERE id = ?;`,
        [input.world.id],
      );
      if (!active) {
        throw new SnapshotLoadError('missing', SnapshotErrorMessages.missing);
      }
      if (active.lifecycle_status !== 'ready' || Number(active.generation_version) <= 0) {
        throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.unavailable);
      }

      const values: Record<string, unknown> = {
        id: input.snapshotId,
        world_id: input.world.id,
        name: input.name,
        description: input.description,
        snapshot_type: input.type,
        created_at: input.createdAt,
        simulated_tick: Number(active.simulation_tick ?? 0),
        snapshot_schema_version: SNAPSHOT_SCHEMA_VERSION,
        simulation_rules_version: Number(active.simulation_rules_version ?? 0),
        config_json: JSON.stringify(config),
        generation_version: Number(active.generation_version ?? 0),
        terrain_revision: Number(active.terrain_revision ?? 0),
        preview: active.preview ?? null,
        preview_revision: Number(active.preview_revision ?? 0),
        world_schema_version: WORLD_SCHEMA_VERSION,
        simulation_schema_version: Number(active.simulation_schema_version ?? 0),
        simulation_tick: Number(active.simulation_tick ?? 0),
        simulation_speed: Number(active.simulation_speed ?? 1),
        simulation_status: 'paused',
        simulation_temperature: Number(active.simulation_temperature ?? 0),
        simulation_humidity: Number(active.simulation_humidity ?? 0),
        simulation_rainfall: Number(active.simulation_rainfall ?? 0),
        simulation_weather: String(active.simulation_weather ?? 'clear'),
        simulation_state: active.simulation_state ?? null,
        simulation_revision: Number(active.simulation_revision ?? 0),
        simulation_saved_at: active.simulation_saved_at ?? null,
        vegetation_schema_version: Number(active.vegetation_schema_version ?? 0),
        vegetation_rules_version: Number(active.vegetation_rules_version ?? 0),
        vegetation_revision: Number(active.vegetation_revision ?? 0),
        vegetation_initialized: Number(active.vegetation_initialized ?? 0),
        vegetation_population: Number(active.vegetation_population ?? 0),
        vegetation_state: active.vegetation_state ?? null,
        organism_schema_version: Number(active.organism_schema_version ?? 0),
        organism_rules_version: Number(active.organism_rules_version ?? 0),
        organism_revision: Number(active.organism_revision ?? 0),
        organism_initialized: Number(active.organism_initialized ?? 0),
        organism_population: Number(active.organism_population ?? 0),
        organism_state: active.organism_state ?? null,
        byte_size: 0,
      };
      const columns = Object.keys(values);
      await transaction.runAsync(
        `INSERT INTO world_snapshots (${columns.join(', ')})
         VALUES (${columns.map(() => '?').join(', ')});`,
        columns.map((column) => (values[column] ?? null) as SQLiteBindValue),
      );

      const copied = await transaction.runAsync(
        `INSERT INTO snapshot_terrain_chunks (
           snapshot_id, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
           terrain_revision, data
         )
         SELECT ?, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
                terrain_revision, data
         FROM terrain_chunks WHERE world_id = ?;`,
        [input.snapshotId, input.world.id],
      );
      if (copied.changes === 0) {
        throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
      }

      await transaction.runAsync(
        `UPDATE world_snapshots SET byte_size =
           (SELECT COALESCE(SUM(LENGTH(data)), 0) FROM snapshot_terrain_chunks
            WHERE snapshot_id = ?)
           + LENGTH(config_json)
           + COALESCE(LENGTH(simulation_state), 0)
           + COALESCE(LENGTH(vegetation_state), 0)
           + COALESCE(LENGTH(organism_state), 0)
         WHERE id = ?;`,
        [input.snapshotId, input.snapshotId],
      );

      const saved = await transaction.getFirstAsync<SnapshotRow>(
        `SELECT ${SNAPSHOT_WORLD_COLUMNS} FROM world_snapshots WHERE id = ?;`,
        [input.snapshotId],
      );
      if (!saved) {
        throw new SnapshotLoadError('missing', SnapshotErrorMessages.missing);
      }
      metadata = toMetadata(saved);
    });

    if (!metadata) {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    const savedMetadata = metadata as SnapshotMetadata;
    try {
      await recordAnalyticsEvent({
        worldId: input.world.id,
        tick: savedMetadata.simulatedTick,
        category: 'world',
        kind: 'snapshot_created',
        detail: savedMetadata.name,
      });
    } catch (error) {
      console.warn('[microverse] Snapshot observation event was not recorded.', error);
    }
    return metadata;
  } catch (error) {
    if (error instanceof SnapshotLoadError) {
      throw error;
    }
    throw toDatabaseError(error, SnapshotErrorMessages.write);
  }
}

export async function updateSnapshotMetadata(
  snapshotId: string,
  name: string,
  description: string,
): Promise<void> {
  try {
    const database = await getDatabase();
    const changes = await database.runAsync(
      'UPDATE world_snapshots SET name = ?, description = ? WHERE id = ?;',
      [name, description, snapshotId],
    );
    if (changes.changes === 0) {
      throw new SnapshotLoadError('missing', SnapshotErrorMessages.missing);
    }
  } catch (error) {
    if (error instanceof SnapshotLoadError) {
      throw error;
    }
    throw toDatabaseError(error, SnapshotErrorMessages.write);
  }
}

export async function deleteSnapshot(snapshotId: string): Promise<boolean> {
  try {
    const database = await getDatabase();
    let deleted = false;
    await database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync('DELETE FROM snapshot_terrain_chunks WHERE snapshot_id = ?;', [
        snapshotId,
      ]);
      const outcome = await transaction.runAsync('DELETE FROM world_snapshots WHERE id = ?;', [
        snapshotId,
      ]);
      deleted = outcome.changes > 0;
    });
    return deleted;
  } catch (error) {
    throw toDatabaseError(error, SnapshotErrorMessages.write);
  }
}

interface PreparedPayload {
  vegetationBytes: Uint8Array | null;
  vegetationRevision: number;
  organismDocument: string | null;
  organismRevision: number;
  organismPopulation: number;
}

function preparePayload(snapshot: SnapshotRow, width: number, height: number): PreparedPayload {
  let vegetationBytes: Uint8Array | null = null;
  let vegetationRevision = snapshot.vegetation_revision;
  const rawVegetation = toBytes(snapshot.vegetation_state);
  if (rawVegetation) {
    let state;
    try {
      state = decodeVegetation(rawVegetation, width, height);
    } catch {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    vegetationRevision = Math.max(state.revision, snapshot.vegetation_revision) + 1;
    state.revision = vegetationRevision;
    vegetationBytes = encodeVegetation(state);
  } else if (snapshot.vegetation_initialized !== 0) {
    throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
  }

  let organismDocument: string | null = null;
  let organismRevision = snapshot.organism_revision;
  let organismPopulation = snapshot.organism_population;
  if (snapshot.organism_initialized !== 0) {
    let state: OrganismState | null;
    try {
      state = decodeOrganisms(snapshot.organism_state, width, height);
    } catch {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    if (!state) {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    organismRevision = Math.max(state.revision, snapshot.organism_revision) + 1;
    state.revision = organismRevision;
    organismDocument = encodeOrganisms(state);
    organismPopulation = state.stats.living;
  }

  return {
    vegetationBytes,
    vegetationRevision,
    organismDocument,
    organismRevision,
    organismPopulation,
  };
}

export interface RestoreOutcome {
  snapshot: SnapshotMetadata;
  terrainRevision: number;
  simulationRevision: number;
  vegetationRevision: number;
  organismRevision: number;
}

/** Replaces a world's authoritative state in one transaction. */
export async function restoreSnapshot(
  snapshotId: string,
  updatedAt: number,
): Promise<RestoreOutcome> {
  try {
    const database = await getDatabase();
    let outcome: RestoreOutcome | null = null;

    await database.withExclusiveTransactionAsync(async (transaction) => {
      const current = await transaction.getFirstAsync<{ width: number; height: number }>(
        'SELECT width, height FROM worlds WHERE id = (SELECT world_id FROM world_snapshots WHERE id = ?);',
        [snapshotId],
      );
      if (!current) {
        throw new SnapshotLoadError('missing', SnapshotErrorMessages.missing);
      }
      const snapshot = await transaction.getFirstAsync<SnapshotRow>(
        `SELECT ${SNAPSHOT_WORLD_COLUMNS} FROM world_snapshots WHERE id = ?;`,
        [snapshotId],
      );
      if (!snapshot) {
        throw new SnapshotLoadError('missing', SnapshotErrorMessages.missing);
      }
      if (
        snapshot.snapshot_schema_version !== SNAPSHOT_SCHEMA_VERSION ||
        snapshot.world_schema_version > WORLD_SCHEMA_VERSION ||
        !isSupportedRulesVersion(snapshot.simulation_rules_version) ||
        snapshot.vegetation_schema_version !== VEGETATION_SCHEMA_VERSION ||
        snapshot.vegetation_rules_version !== VEGETATION_RULES_VERSION ||
        snapshot.organism_schema_version !== ORGANISM_SCHEMA_VERSION ||
        snapshot.organism_rules_version !== ORGANISM_RULES_VERSION
      ) {
        throw new SnapshotLoadError('unsupported', SnapshotErrorMessages.unsupported);
      }

      const world = await transaction.getFirstAsync<{
        terrain_revision: number;
        simulation_revision: number;
        vegetation_revision: number;
        organism_revision: number;
        preview_revision: number;
      }>(
        `SELECT terrain_revision, simulation_revision, vegetation_revision,
                organism_revision, preview_revision FROM worlds WHERE id = ?;`,
        [snapshot.world_id],
      );
      if (!world) {
        throw new SnapshotLoadError('missing', SnapshotErrorMessages.missing);
      }

      const payload = preparePayload(snapshot, current.width, current.height);
      const terrainRevision =
        Math.max(world.terrain_revision, snapshot.terrain_revision) + 1;
      const simulationRevision =
        Math.max(world.simulation_revision, snapshot.simulation_revision) + 1;

      await transaction.runAsync('DELETE FROM terrain_chunks WHERE world_id = ?;', [
        snapshot.world_id,
      ]);
      const copied = await transaction.runAsync(
        `INSERT INTO terrain_chunks (
           world_id, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
           terrain_revision, data, updated_at
         )
         SELECT ?, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
                ?, data, ?
         FROM snapshot_terrain_chunks WHERE snapshot_id = ?;`,
        [snapshot.world_id, terrainRevision, updatedAt, snapshotId],
      );
      if (copied.changes === 0) {
        throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
      }

      await transaction.runAsync(
        `UPDATE worlds SET
           lifecycle_status = 'ready',
           schema_version = ?,
           generation_version = ?,
           terrain_revision = ?,
           preview = ?, preview_revision = ?,
           progression_accounted_through = ?, offline_remainder = 0,
           offline_last_summary = NULL,
           updated_at = ?,
           simulation_schema_version = ?, simulation_rules_version = ?,
           goal_started_tick = CASE WHEN goal_id IS NOT NULL AND goal_status = 'active'
             THEN ? - MAX(0, simulation_tick - goal_started_tick) ELSE goal_started_tick END,
           simulation_tick = ?, simulation_speed = ?, simulation_status = 'paused',
           simulation_temperature = ?, simulation_humidity = ?, simulation_rainfall = ?,
           simulation_weather = ?, simulation_state = ?, simulation_revision = ?,
           simulation_saved_at = ?,
           vegetation_schema_version = ?, vegetation_rules_version = ?,
           vegetation_revision = ?, vegetation_initialized = ?, vegetation_population = ?,
           vegetation_state = ?,
           organism_schema_version = ?, organism_rules_version = ?,
           organism_revision = ?, organism_initialized = ?, organism_population = ?,
           organism_state = ?
         WHERE id = ?;`,
        [
          WORLD_SCHEMA_VERSION,
          snapshot.generation_version,
          terrainRevision,
          snapshot.preview,
          world.preview_revision + 1,
          updatedAt,
          updatedAt,
          snapshot.simulation_schema_version,
          SIMULATION_RULES_VERSION,
          snapshot.simulation_tick,
          snapshot.simulation_tick,
          snapshot.simulation_speed,
          snapshot.simulation_temperature,
          snapshot.simulation_humidity,
          snapshot.simulation_rainfall,
          snapshot.simulation_weather,
          snapshot.simulation_state,
          simulationRevision,
          updatedAt,
          snapshot.vegetation_schema_version,
          snapshot.vegetation_rules_version,
          payload.vegetationRevision,
          snapshot.vegetation_initialized,
          snapshot.vegetation_population,
          payload.vegetationBytes,
          snapshot.organism_schema_version,
          snapshot.organism_rules_version,
          payload.organismRevision,
          snapshot.organism_initialized,
          payload.organismPopulation,
          payload.organismDocument,
          snapshot.world_id,
        ],
      );

      const segmentId = await startHistorySegmentInTransaction(
        transaction,
        snapshot.world_id,
        snapshot.simulation_tick,
        updatedAt,
        'snapshot_restore',
      );
      await insertAnalyticsEventInTransaction(transaction, {
        worldId: snapshot.world_id,
        segmentId,
        tick: snapshot.simulation_tick,
        category: 'world',
        kind: 'snapshot_restored',
        detail: snapshot.name,
        createdAt: updatedAt,
      });

      outcome = {
        snapshot: toMetadata(snapshot),
        terrainRevision,
        simulationRevision,
        vegetationRevision: payload.vegetationRevision,
        organismRevision: payload.organismRevision,
      };
    });

    if (!outcome) {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    return outcome;
  } catch (error) {
    if (error instanceof SnapshotLoadError) {
      throw error;
    }
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw toDatabaseError(error, SnapshotErrorMessages.write);
  }
}

/**
 * Copies a snapshot's state into an already-created independent world row.
 * Used by "new world from snapshot"; the source world is never touched.
 */
export async function copySnapshotToWorld(
  snapshotId: string,
  targetWorldId: string,
  updatedAt: number,
): Promise<void> {
  try {
    const database = await getDatabase();
    await database.withExclusiveTransactionAsync(async (transaction) => {
      const snapshot = await transaction.getFirstAsync<SnapshotRow>(
        `SELECT ${SNAPSHOT_WORLD_COLUMNS} FROM world_snapshots WHERE id = ?;`,
        [snapshotId],
      );
      const target = await transaction.getFirstAsync<{ width: number; height: number }>(
        'SELECT width, height FROM worlds WHERE id = ?;',
        [targetWorldId],
      );
      if (!snapshot || !target) {
        throw new SnapshotLoadError('missing', SnapshotErrorMessages.missing);
      }
      if (
        snapshot.snapshot_schema_version !== SNAPSHOT_SCHEMA_VERSION ||
        !isSupportedRulesVersion(snapshot.simulation_rules_version) ||
        snapshot.vegetation_schema_version !== VEGETATION_SCHEMA_VERSION ||
        snapshot.vegetation_rules_version !== VEGETATION_RULES_VERSION ||
        snapshot.organism_schema_version !== ORGANISM_SCHEMA_VERSION ||
        snapshot.organism_rules_version !== ORGANISM_RULES_VERSION
      ) {
        throw new SnapshotLoadError('unsupported', SnapshotErrorMessages.unsupported);
      }

      const terrainRevision = Math.max(1, snapshot.terrain_revision);
      await transaction.runAsync('DELETE FROM terrain_chunks WHERE world_id = ?;', [
        targetWorldId,
      ]);
      const copied = await transaction.runAsync(
        `INSERT INTO terrain_chunks (
           world_id, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
           terrain_revision, data, updated_at
         )
         SELECT ?, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
                ?, data, ?
         FROM snapshot_terrain_chunks WHERE snapshot_id = ?;`,
        [targetWorldId, terrainRevision, updatedAt, snapshotId],
      );
      if (copied.changes === 0) {
        throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
      }

      await transaction.runAsync(
        `UPDATE worlds SET
           lifecycle_status = 'ready', schema_version = ?,
           generation_version = ?, terrain_revision = ?,
           preview = ?, preview_revision = ?,
           simulation_schema_version = ?, simulation_rules_version = ?,
           simulation_tick = ?, simulation_speed = ?, simulation_status = 'paused',
           simulation_temperature = ?, simulation_humidity = ?, simulation_rainfall = ?,
           simulation_weather = ?, simulation_state = ?, simulation_revision = ?,
           simulation_saved_at = ?,
           vegetation_schema_version = ?, vegetation_rules_version = ?,
           vegetation_revision = ?, vegetation_initialized = ?, vegetation_population = ?,
           vegetation_state = ?,
           organism_schema_version = ?, organism_rules_version = ?,
           organism_revision = ?, organism_initialized = ?, organism_population = ?,
           organism_state = ?,
           updated_at = ?, last_opened_at = NULL
         WHERE id = ?;`,
        [
          WORLD_SCHEMA_VERSION,
          snapshot.generation_version,
          terrainRevision,
          snapshot.preview,
          1,
          snapshot.simulation_schema_version,
          SIMULATION_RULES_VERSION,
          snapshot.simulation_tick,
          snapshot.simulation_speed,
          snapshot.simulation_temperature,
          snapshot.simulation_humidity,
          snapshot.simulation_rainfall,
          snapshot.simulation_weather,
          snapshot.simulation_state,
          snapshot.simulation_revision,
          updatedAt,
          snapshot.vegetation_schema_version,
          snapshot.vegetation_rules_version,
          snapshot.vegetation_revision,
          snapshot.vegetation_initialized,
          snapshot.vegetation_population,
          snapshot.vegetation_state,
          snapshot.organism_schema_version,
          snapshot.organism_rules_version,
          snapshot.organism_revision,
          snapshot.organism_initialized,
          snapshot.organism_population,
          snapshot.organism_state,
          updatedAt,
          targetWorldId,
        ],
      );
    });
  } catch (error) {
    if (error instanceof SnapshotLoadError) {
      throw error;
    }
    throw toDatabaseError(error, SnapshotErrorMessages.write);
  }
}

export interface SnapshotArchiveSource {
  metadata: SnapshotMetadata;
  config: Record<string, unknown>;
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
}

/** Loads a snapshot's immutable state for portable export or world creation. */
export async function readSnapshotState(snapshotId: string): Promise<SnapshotArchiveSource> {
  try {
    const database = await getDatabase();
    const snapshot = await database.getFirstAsync<SnapshotRow>(
      `SELECT ${SNAPSHOT_WORLD_COLUMNS} FROM world_snapshots WHERE id = ?;`,
      [snapshotId],
    );
    if (!snapshot) {
      throw new SnapshotLoadError('missing', SnapshotErrorMessages.missing);
    }
    if (snapshot.snapshot_schema_version !== SNAPSHOT_SCHEMA_VERSION) {
      throw new SnapshotLoadError('unsupported', SnapshotErrorMessages.unsupported);
    }
    const mapped = mapSimulationRow(snapshot);
    if (!mapped.simulation) {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    let config: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(snapshot.config_json);
      if (typeof parsed !== 'object' || parsed === null) {
        throw new Error('invalid');
      }
      config = parsed as Record<string, unknown>;
    } catch {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    const width = Number(config.width);
    const height = Number(config.height);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 8 || height < 8) {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }

    const rows = await database.getAllAsync<{
      chunk_x: number;
      chunk_y: number;
      chunk_width: number;
      chunk_height: number;
      data: Uint8Array | ArrayBuffer;
    }>(
      `SELECT chunk_x, chunk_y, chunk_width, chunk_height, data
       FROM snapshot_terrain_chunks WHERE snapshot_id = ? ORDER BY chunk_index;`,
      [snapshotId],
    );
    if (rows.length !== totalChunkCount(width, height)) {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    const grid = createTerrainGrid(width, height);
    for (const row of rows) {
      const raw = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data);
      const chunk = { ...decodeChunk(raw), chunkX: row.chunk_x, chunkY: row.chunk_y };
      if (chunk.width !== row.chunk_width || chunk.height !== row.chunk_height) {
        throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
      }
      applyChunk(grid, chunk);
    }

    const rawVegetation = toBytes(snapshot.vegetation_state);
    if (!rawVegetation) {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    let vegetation: VegetationState;
    try {
      vegetation = decodeVegetation(rawVegetation, width, height);
    } catch {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    let organisms: OrganismState | null;
    try {
      organisms = decodeOrganisms(snapshot.organism_state, width, height);
    } catch {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    if (!organisms) {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }

    return {
      metadata: toMetadata(snapshot),
      config,
      grid,
      simulation: mapped.simulation,
      vegetation,
      organisms,
    };
  } catch (error) {
    if (error instanceof SnapshotLoadError) {
      throw error;
    }
    throw toDatabaseError(error, SnapshotErrorMessages.read);
  }
}

const SNAPSHOT_COPY_COLUMNS = [
  'id', 'world_id', 'name', 'description', 'snapshot_type', 'created_at',
  'simulated_tick', 'snapshot_schema_version', 'simulation_rules_version',
  'config_json', 'generation_version', 'terrain_revision', 'preview',
  'preview_revision', 'world_schema_version', 'simulation_schema_version',
  'simulation_tick', 'simulation_speed', 'simulation_status',
  'simulation_temperature', 'simulation_humidity', 'simulation_rainfall',
  'simulation_weather', 'simulation_state', 'simulation_revision',
  'simulation_saved_at', 'vegetation_schema_version', 'vegetation_rules_version',
  'vegetation_revision', 'vegetation_initialized', 'vegetation_population',
  'vegetation_state', 'organism_schema_version', 'organism_rules_version',
  'organism_revision', 'organism_initialized', 'organism_population',
  'organism_state', 'byte_size',
] as const;

/** Copies any immutable snapshot into an experiment-owned baseline row. */
export async function copySnapshotAsExperimentBaseline(
  sourceSnapshotId: string,
  baselineId: string,
  name: string,
  description: string,
  createdAt: number,
): Promise<SnapshotMetadata> {
  try {
    const database = await getDatabase();
    let metadata: SnapshotMetadata | null = null;
    await database.withExclusiveTransactionAsync(async (transaction) => {
      const source = await transaction.getFirstAsync<SnapshotRow>(
        `SELECT ${SNAPSHOT_WORLD_COLUMNS} FROM world_snapshots WHERE id = ?;`,
        [sourceSnapshotId],
      );
      if (!source) {
        throw new SnapshotLoadError('missing', SnapshotErrorMessages.missing);
      }
      if (
        source.snapshot_schema_version !== SNAPSHOT_SCHEMA_VERSION ||
        !isSupportedRulesVersion(source.simulation_rules_version) ||
        source.vegetation_schema_version !== VEGETATION_SCHEMA_VERSION ||
        source.vegetation_rules_version !== VEGETATION_RULES_VERSION ||
        source.organism_schema_version !== ORGANISM_SCHEMA_VERSION ||
        source.organism_rules_version !== ORGANISM_RULES_VERSION
      ) {
        throw new SnapshotLoadError('unsupported', SnapshotErrorMessages.unsupported);
      }
      const overrides: Record<string, unknown> = {
        id: baselineId,
        name,
        description,
        snapshot_type: 'experiment',
        created_at: createdAt,
      };
      const values = SNAPSHOT_COPY_COLUMNS.map((column) =>
        (Object.prototype.hasOwnProperty.call(overrides, column)
          ? overrides[column]
          : source[column]) ?? null,
      );
      await transaction.runAsync(
        `INSERT INTO world_snapshots (${SNAPSHOT_COPY_COLUMNS.join(', ')})
         VALUES (${SNAPSHOT_COPY_COLUMNS.map(() => '?').join(', ')});`,
        values as SQLiteBindValue[],
      );
      await transaction.runAsync(
        `INSERT INTO snapshot_terrain_chunks (
           snapshot_id, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
           terrain_revision, data
         )
         SELECT ?, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
                terrain_revision, data
         FROM snapshot_terrain_chunks WHERE snapshot_id = ?;`,
        [baselineId, sourceSnapshotId],
      );
      const saved = await transaction.getFirstAsync<SnapshotRow>(
        `SELECT ${SNAPSHOT_WORLD_COLUMNS} FROM world_snapshots WHERE id = ?;`,
        [baselineId],
      );
      if (!saved) {
        throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
      }
      metadata = toMetadata(saved);
    });
    if (!metadata) {
      throw new SnapshotLoadError('corrupt', SnapshotErrorMessages.corrupt);
    }
    return metadata;
  } catch (error) {
    if (error instanceof SnapshotLoadError) {
      throw error;
    }
    throw toDatabaseError(error, SnapshotErrorMessages.write);
  }
}

export async function countSnapshots(worldId: string): Promise<number> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM world_snapshots
       WHERE world_id = ? AND snapshot_type != 'recovery';`,
      [worldId],
    );
    return row?.count ?? 0;
  } catch (error) {
    throw toDatabaseError(error, SnapshotErrorMessages.read);
  }
}
