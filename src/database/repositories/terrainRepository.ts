import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from '@/database/client';
import { toSimulationColumns } from '@/database/mappers/simulationMapper';
import { DatabaseError, toDatabaseError } from '@/database/errors';
import { TERRAIN_SCHEMA_VERSION } from '@/domain/terrain/constants';
import { chunkCountFor, createTerrainGrid } from '@/domain/terrain/grid';
import { validateTerrainGrid } from '@/domain/terrain/validation';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { World } from '@/domain/world/types';
import { WORLD_SCHEMA_VERSION } from '@/domain/world/types';
import {
  TerrainCodecError,
  applyChunk,
  decodeChunk,
  encodeChunk,
  totalChunkCount,
} from '@/engine/terrain/codec';

/**
 * Terrain persistence.
 *
 * Terrain lives in `terrain_chunks`: one row per 16 × 16 chunk holding packed
 * planes (header + six Uint8 planes). A 64 × 64 world is 24 rows / ~36 KB, so a
 * save is a handful of statements rather than thousands of tile writes.
 */

export const TerrainErrorMessages = {
  read: 'This world’s terrain could not be read from local storage.',
  corrupt: 'This world’s terrain is damaged and was not loaded.',
  unsupported: 'This world’s terrain was saved by an unsupported version.',
  write: 'Your terrain changes could not be saved.',
  missing: 'This world no longer exists.',
} as const;

export class TerrainLoadError extends Error {
  readonly kind: 'missing' | 'corrupt' | 'unsupported';

  constructor(kind: 'missing' | 'corrupt' | 'unsupported', message: string) {
    super(message);
    this.name = 'TerrainLoadError';
    this.kind = kind;
  }
}

export interface StoredTerrain {
  grid: TerrainGrid;
  terrainRevision: number;
  generationVersion: number;
}

interface ChunkRow {
  chunk_x: number;
  chunk_y: number;
  chunk_width: number;
  chunk_height: number;
  data: Uint8Array;
  terrain_revision: number;
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  throw new TerrainLoadError('corrupt', TerrainErrorMessages.corrupt);
}

/**
 * Loads and validates a world's terrain. Returns null for worlds that have not
 * been generated. Corrupt or unsupported data raises instead of being replaced
 * with fresh terrain.
 */
export async function loadWorldTerrain(world: World): Promise<StoredTerrain | null> {
  if (world.lifecycleStatus !== 'ready' || world.generationVersion <= 0) {
    return null;
  }

  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<ChunkRow>(
      `SELECT chunk_x, chunk_y, chunk_width, chunk_height, data, terrain_revision
       FROM terrain_chunks WHERE world_id = ? ORDER BY chunk_index;`,
      [world.id],
    );

    const expected = totalChunkCount(world.width, world.height);
    if (rows.length === 0) {
      throw new TerrainLoadError('corrupt', TerrainErrorMessages.corrupt);
    }
    if (rows.length !== expected) {
      throw new TerrainLoadError('corrupt', TerrainErrorMessages.corrupt);
    }

    const grid = createTerrainGrid(world.width, world.height);
    let terrainRevision = 0;

    for (const row of rows) {
      let decoded;
      try {
        decoded = decodeChunk(toBytes(row.data));
      } catch (error) {
        if (error instanceof TerrainCodecError && error.message.includes('schema version')) {
          throw new TerrainLoadError('unsupported', TerrainErrorMessages.unsupported);
        }
        throw new TerrainLoadError('corrupt', TerrainErrorMessages.corrupt);
      }

      const chunk = {
        ...decoded,
        chunkX: row.chunk_x,
        chunkY: row.chunk_y,
      };
      if (chunk.width !== row.chunk_width || chunk.height !== row.chunk_height) {
        throw new TerrainLoadError('corrupt', TerrainErrorMessages.corrupt);
      }
      applyChunk(grid, chunk);
      terrainRevision = Math.max(terrainRevision, row.terrain_revision ?? 0);
    }

    const validation = validateTerrainGrid(grid);
    if (!validation.ok) {
      throw new TerrainLoadError('corrupt', TerrainErrorMessages.corrupt);
    }

    return {
      grid,
      terrainRevision: Math.max(terrainRevision, world.terrainRevision),
      generationVersion: world.generationVersion,
    };
  } catch (error) {
    if (error instanceof TerrainLoadError) {
      throw error;
    }
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw toDatabaseError(error, TerrainErrorMessages.read);
  }
}

/** Encodes and writes every chunk of a grid inside the caller's transaction. */
export async function writeTerrainChunks(
  database: SQLiteDatabase,
  worldId: string,
  grid: TerrainGrid,
  terrainRevision: number,
  updatedAt: number,
): Promise<void> {
  const { columns } = chunkCountFor(grid.width, grid.height);
  const chunks = totalChunkCount(grid.width, grid.height);

  for (let chunkIndex = 0; chunkIndex < chunks; chunkIndex += 1) {
    const chunkX = chunkIndex % columns;
    const chunkY = Math.floor(chunkIndex / columns);
    const bytes = encodeChunk(grid, chunkX, chunkY);
    const chunkWidth = Math.min(16, grid.width - chunkX * 16);
    const chunkHeight = Math.min(16, grid.height - chunkY * 16);

    await database.runAsync(
      `INSERT OR REPLACE INTO terrain_chunks (
        world_id, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
        terrain_revision, data, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        worldId,
        chunkIndex,
        chunkX,
        chunkY,
        chunkWidth,
        chunkHeight,
        terrainRevision,
        bytes,
        updatedAt,
      ],
    );
  }
}

export interface TerrainSnapshotWrite {
  worldId: string;
  grid: TerrainGrid;
  terrainRevision: number;
  updatedAt: number;
  preview: string | null;
  previewRevision: number;
}

/**
 * Writes a full terrain snapshot in one transaction. The revision guard
 * (`terrain_revision < ?`) makes an out-of-order or stale save a no-op, so an
 * older writer can never replace newer terrain.
 */
export async function saveTerrainSnapshot(write: TerrainSnapshotWrite): Promise<boolean> {
  const validation = validateTerrainGrid(write.grid);
  if (!validation.ok) {
    throw new DatabaseError(validation.reason);
  }

  try {
    const database = await getDatabase();
    let applied = false;

    await database.withExclusiveTransactionAsync(async (transaction) => {
      const existing = await transaction.getFirstAsync<{ terrain_revision: number }>(
        'SELECT terrain_revision FROM worlds WHERE id = ?;',
        [write.worldId],
      );
      if (!existing) {
        throw new DatabaseError(TerrainErrorMessages.missing);
      }
      if (existing.terrain_revision >= write.terrainRevision) {
        return;
      }

      await transaction.runAsync('DELETE FROM terrain_chunks WHERE world_id = ?;', [write.worldId]);
      await writeTerrainChunks(
        transaction,
        write.worldId,
        write.grid,
        write.terrainRevision,
        write.updatedAt,
      );

      await transaction.runAsync(
        `UPDATE worlds
         SET terrain_revision = ?, updated_at = ?, preview = ?, preview_revision = ?
         WHERE id = ?;`,
        [
          write.terrainRevision,
          write.updatedAt,
          write.preview,
          write.previewRevision,
          write.worldId,
        ],
      );
      applied = true;
    });

    return applied;
  } catch (error) {
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw toDatabaseError(error, TerrainErrorMessages.write);
  }
}

export interface GeneratedTerrainWrite {
  world: World;
  grid: TerrainGrid;
  generationVersion: number;
  generatedAt: number;
  preview: string | null;
  /** Initial simulation state stored with the generated terrain. */
  simulation: WorldSimulation;
}

/**
 * Persists freshly generated terrain and marks the world ready in a single
 * transaction. A world that already holds generated terrain is never
 * overwritten: generation may only fill an empty world.
 */
export async function writeGeneratedTerrain(write: GeneratedTerrainWrite): Promise<void> {
  const validation = validateTerrainGrid(write.grid);
  if (!validation.ok) {
    throw new DatabaseError(validation.reason);
  }

  const terrainRevision = write.world.terrainRevision + 1;
  const previewRevision = write.world.previewRevision + 1;
  const simulation = toSimulationColumns({
    ...write.simulation,
    savedAt: write.generatedAt,
  });

  try {
    const database = await getDatabase();
    await database.withExclusiveTransactionAsync(async (transaction) => {
      const existing = await transaction.getFirstAsync<{
        lifecycle_status: string;
        generation_version: number;
      }>('SELECT lifecycle_status, generation_version FROM worlds WHERE id = ?;', [
        write.world.id,
      ]);

      if (!existing) {
        throw new DatabaseError(TerrainErrorMessages.missing);
      }
      if (existing.lifecycle_status === 'ready' && existing.generation_version > 0) {
        throw new DatabaseError('This world already has generated terrain.');
      }

      await transaction.runAsync('DELETE FROM terrain_chunks WHERE world_id = ?;', [write.world.id]);
      await writeTerrainChunks(
        transaction,
        write.world.id,
        write.grid,
        terrainRevision,
        write.generatedAt,
      );

      await transaction.runAsync(
        `UPDATE worlds
         SET lifecycle_status = 'ready',
             generation_version = ?,
             terrain_revision = ?,
             generated_at = ?,
             preview = ?,
             preview_revision = ?,
             schema_version = ?,
             updated_at = ?,
             simulation_schema_version = ?,
             simulation_rules_version = ?,
             simulation_tick = ?,
             simulation_speed = ?,
             simulation_status = ?,
             simulation_temperature = ?,
             simulation_humidity = ?,
             simulation_rainfall = ?,
             simulation_weather = ?,
             simulation_state = ?,
             simulation_revision = ?,
             simulation_saved_at = ?
         WHERE id = ?;`,
        [
          write.generationVersion,
          terrainRevision,
          write.generatedAt,
          write.preview,
          previewRevision,
          WORLD_SCHEMA_VERSION,
          write.generatedAt,
          simulation.simulation_schema_version,
          simulation.simulation_rules_version,
          simulation.simulation_tick,
          simulation.simulation_speed,
          simulation.simulation_status,
          simulation.simulation_temperature,
          simulation.simulation_humidity,
          simulation.simulation_rainfall,
          simulation.simulation_weather,
          simulation.simulation_state,
          simulation.simulation_revision,
          simulation.simulation_saved_at,
          write.world.id,
        ],
      );
    });
  } catch (error) {
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw toDatabaseError(error, TerrainErrorMessages.write);
  }
}

/** Copies a world's persisted chunks to another world. BLOBs are copied by value. */
export async function copyTerrainChunks(
  targetWorldId: string,
  sourceWorldId: string,
  terrainRevision: number,
  updatedAt: number,
): Promise<number> {
  try {
    const database = await getDatabase();
    const result = await database.runAsync(
      `INSERT OR REPLACE INTO terrain_chunks (
        world_id, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height,
        terrain_revision, data, updated_at
      )
       SELECT ?, chunk_index, chunk_x, chunk_y, chunk_width, chunk_height, ?, data, ?
       FROM terrain_chunks WHERE world_id = ?;`,
      [targetWorldId, terrainRevision, updatedAt, sourceWorldId],
    );
    return result.changes;
  } catch (error) {
    throw toDatabaseError(error, TerrainErrorMessages.write);
  }
}

export async function deleteTerrain(worldId: string): Promise<void> {
  try {
    const database = await getDatabase();
    await database.runAsync('DELETE FROM terrain_chunks WHERE world_id = ?;', [worldId]);
  } catch (error) {
    throw toDatabaseError(error, TerrainErrorMessages.write);
  }
}

export async function countTerrainChunks(worldId: string): Promise<number> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM terrain_chunks WHERE world_id = ?;',
    [worldId],
  );
  return row?.count ?? 0;
}

/** Diagnostics for persistence tests and the completion report. */
export async function terrainChunkBytes(worldId: string): Promise<number> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ bytes: number }>(
    'SELECT COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM terrain_chunks WHERE world_id = ?;',
    [worldId],
  );
  return row?.bytes ?? 0;
}

export { TERRAIN_SCHEMA_VERSION };
