import { getDatabase } from '@/database/client';
import { DatabaseError, toDatabaseError } from '@/database/errors';
import { toSimulationColumns } from '@/database/mappers/simulationMapper';
import { getSimulationRules } from '@/domain/simulation/rules';
import type { WorldGoalState } from '@/domain/challenges/types';
import type { VegetationState } from '@/domain/vegetation/types';
import { validateVegetation } from '@/domain/vegetation/validation';
import type { OrganismState } from '@/domain/organisms/types';
import { validateOrganisms } from '@/domain/organisms/validation';
import { encodeOrganisms } from '@/engine/organisms/codec';
import { encodeVegetation } from '@/engine/vegetation/codec';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { WorldProgressionState } from '@/domain/progression/types';
import { validateSimulation } from '@/domain/simulation/validation';
import type { TerrainGrid } from '@/domain/terrain/types';
import { validateTerrainGrid } from '@/domain/terrain/validation';
import type { World } from '@/domain/world/types';

import { writeTerrainChunks } from './terrainRepository';

/**
 * Environmental simulation persistence.
 *
 * Terrain chunks and simulation state are written in one transaction with
 * monotonic revision guards, so a save can never combine terrain from one
 * revision with environment state from another, and an older writer cannot
 * replace newer state.
 */

export const SimulationErrorMessages = {
  read: 'This world’s environment state could not be read from local storage.',
  corrupt:
    'This world’s environment state is damaged. Its terrain is unchanged, and the simulation was not started.',
  unsupported:
    'This world’s environment state was saved by an unsupported version. Its terrain is unchanged.',
  write: 'Your simulation progress could not be saved.',
  missing: 'This world no longer exists.',
} as const;

export class SimulationLoadError extends Error {
  readonly kind: 'corrupt' | 'unsupported';

  constructor(kind: 'corrupt' | 'unsupported', message: string) {
    super(message);
    this.name = 'SimulationLoadError';
    this.kind = kind;
  }
}

/**
 * Returns the world's stored simulation, or null for a world that has never
 * been initialized. Corrupt or unsupported state raises instead of being
 * replaced with a fresh simulation.
 */
export async function loadWorldSimulation(world: World): Promise<WorldSimulation | null> {
  if (world.simulationSchemaVersion === 0) {
    return null;
  }
  if (world.simulationLoadState === 'unsupported') {
    throw new SimulationLoadError('unsupported', SimulationErrorMessages.unsupported);
  }
  if (world.simulationLoadState !== 'ok' || !world.simulation) {
    throw new SimulationLoadError('corrupt', SimulationErrorMessages.corrupt);
  }
  return world.simulation;
}

export interface WorldSnapshotWrite {
  worldId: string;
  grid: TerrainGrid;
  terrainRevision: number;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
  updatedAt: number;
  preview: string | null;
  previewRevision: number;
  progression?: WorldProgressionState;
  goal?: WorldGoalState;
}

interface SnapshotRow {
  lifecycle_status: string;
  terrain_revision: number;
  simulation_revision: number;
  vegetation_revision: number;
  organism_revision: number;
}

/**
 * Writes terrain and simulation together. The write is skipped when either
 * stored revision is newer than the snapshot, and terrain chunks are only
 * rewritten when the terrain revision actually advanced.
 */
export async function saveWorldSnapshot(write: WorldSnapshotWrite): Promise<boolean> {
  const terrainValidation = validateTerrainGrid(write.grid);
  if (!terrainValidation.ok) {
    throw new DatabaseError(terrainValidation.reason);
  }
  const rules = getSimulationRules(write.simulation.biomeId ?? 'temperate_forest');
  const simulationIssue = validateSimulation(write.simulation, rules);
  if (simulationIssue !== null) {
    throw new DatabaseError(simulationIssue);
  }
  if (
    write.vegetation.width !== write.grid.width ||
    write.vegetation.height !== write.grid.height
  ) {
    throw new DatabaseError('Vegetation state does not match the terrain.');
  }
  const vegetationIssue = validateVegetation(write.vegetation);
  if (vegetationIssue !== null) {
    throw new DatabaseError(vegetationIssue);
  }
  const vegetationBytes = encodeVegetation(write.vegetation);
  if (
    write.organisms.width !== write.grid.width ||
    write.organisms.height !== write.grid.height
  ) {
    throw new DatabaseError('Organism state does not match the terrain.');
  }
  const organismIssue = validateOrganisms(write.organisms);
  if (organismIssue !== null) {
    throw new DatabaseError(organismIssue);
  }
  const organismDocument = encodeOrganisms(write.organisms);

  const simulationColumns = toSimulationColumns({
    ...write.simulation,
    savedAt: write.updatedAt,
  });

  try {
    const database = await getDatabase();
    let applied = false;

    await database.withExclusiveTransactionAsync(async (transaction) => {
      const existing = await transaction.getFirstAsync<SnapshotRow>(
        `SELECT lifecycle_status, terrain_revision, simulation_revision,
                vegetation_revision, organism_revision
         FROM worlds WHERE id = ?;`,
        [write.worldId],
      );
      if (!existing) {
        throw new DatabaseError(SimulationErrorMessages.missing);
      }
      if (
        existing.terrain_revision > write.terrainRevision ||
        existing.simulation_revision > write.simulation.revision ||
        existing.vegetation_revision > write.vegetation.revision ||
        existing.organism_revision > write.organisms.revision
      ) {
        return;
      }

      if (write.terrainRevision > existing.terrain_revision) {
        await transaction.runAsync('DELETE FROM terrain_chunks WHERE world_id = ?;', [
          write.worldId,
        ]);
        await writeTerrainChunks(
          transaction,
          write.worldId,
          write.grid,
          write.terrainRevision,
          write.updatedAt,
        );
      }

      await transaction.runAsync(
        `UPDATE worlds SET
           terrain_revision = ?, preview = ?, preview_revision = ?, updated_at = ?,
           simulation_schema_version = ?, simulation_rules_version = ?,
           simulation_tick = ?, simulation_speed = ?, simulation_status = ?,
           simulation_temperature = ?, simulation_humidity = ?, simulation_rainfall = ?,
           simulation_weather = ?, simulation_state = ?, simulation_revision = ?,
           simulation_saved_at = ?,
           vegetation_schema_version = ?, vegetation_rules_version = ?,
           vegetation_revision = ?, vegetation_initialized = ?, vegetation_population = ?,
           vegetation_state = ?,
           organism_schema_version = ?, organism_rules_version = ?,
           organism_revision = ?, organism_initialized = ?, organism_population = ?,
           organism_state = ?,
           progression_accounted_through = COALESCE(?, progression_accounted_through),
           offline_remainder = COALESCE(?, offline_remainder),
           offline_last_summary = ?
         WHERE id = ?;`,
        [
          write.terrainRevision,
          write.preview,
          write.previewRevision,
          write.updatedAt,
          simulationColumns.simulation_schema_version,
          simulationColumns.simulation_rules_version,
          simulationColumns.simulation_tick,
          simulationColumns.simulation_speed,
          simulationColumns.simulation_status,
          simulationColumns.simulation_temperature,
          simulationColumns.simulation_humidity,
          simulationColumns.simulation_rainfall,
          simulationColumns.simulation_weather,
          simulationColumns.simulation_state,
          simulationColumns.simulation_revision,
          simulationColumns.simulation_saved_at,
          write.vegetation.schemaVersion,
          write.vegetation.rulesVersion,
          write.vegetation.revision,
          write.vegetation.initialized ? 1 : 0,
          write.vegetation.stats.living,
          vegetationBytes,
          write.organisms.schemaVersion,
          write.organisms.rulesVersion,
          write.organisms.revision,
          write.organisms.initialized ? 1 : 0,
          write.organisms.stats.living,
          organismDocument,
          write.progression?.accountedThrough ?? null,
          write.progression?.remainder ?? null,
          write.progression?.lastSummary ?? null,
          write.worldId,
        ],
      );
      if (write.goal?.goalId && write.goal.status !== 'active') {
        await transaction.runAsync(
          `UPDATE worlds SET goal_status = ?, goal_stars = ?, goal_completed_tick = ?
           WHERE id = ? AND goal_id = ? AND goal_status = 'active' AND goal_started_tick = ?;`,
          [write.goal.status, write.goal.stars, write.goal.completedTick, write.worldId,
            write.goal.goalId, write.goal.startedTick],
        );
      }
      applied = true;
    });

    return applied;
  } catch (error) {
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw toDatabaseError(error, SimulationErrorMessages.write);
  }
}
