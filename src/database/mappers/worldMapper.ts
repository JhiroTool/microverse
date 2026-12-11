import { isBiomeId } from '@/domain/biomes';
import { defaultGoalState, isGoalId, type GoalStatus } from '@/domain/challenges/types';
import { SEED_MAX, SEED_MIN } from '@/domain/world/constants';
import type { World, WorldLifecycleStatus } from '@/domain/world/types';
import type { InitialBiodiversity } from '@/domain/organisms/types';
import {
  DEFAULT_OFFLINE_MAX_HOURS,
  isOfflineMaxHours,
  isOfflineRateId,
} from '@/domain/progression/types';

import {
  mapSimulationRow,
  toSimulationColumns,
  type SimulationColumns,
  type SimulationRow,
} from './simulationMapper';

export interface WorldRow extends SimulationRow {
  id: string;
  name: string;
  biome_id: string;
  seed: number;
  width: number;
  height: number;
  initial_temperature: number;
  initial_humidity: number;
  initial_water_coverage: number;
  initial_vegetation_density: number;
  initial_biodiversity: string;
  lifecycle_status: string;
  schema_version: number;
  created_at: number;
  updated_at: number;
  last_opened_at: number | null;
  generation_version: number;
  terrain_revision: number;
  generated_at: number | null;
  preview_revision: number;
  preview: string | null;
  offline_enabled: number | null;
  offline_rate: string | null;
  offline_max_hours: number | null;
  offline_allow_manually_paused: number | null;
  progression_accounted_through: number | null;
  offline_remainder: number | null;
  offline_last_summary: string | null;
  manually_paused: number | null;
  goal_id: string | null;
  goal_status: string | null;
  goal_started_tick: number | null;
  goal_stars: number | null;
  goal_completed_tick: number | null;
}

const LIFECYCLE_STATUSES: readonly WorldLifecycleStatus[] = [
  'configured',
  'generating',
  'ready',
  'generation_failed',
];

function isFiniteInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function isPercent(value: unknown): value is number {
  return isFiniteInteger(value) && value >= 0 && value <= 100;
}

function isNonNegativeInteger(value: unknown): value is number {
  return isFiniteInteger(value) && value >= 0;
}

function isLifecycleStatus(value: unknown): value is WorldLifecycleStatus {
  return typeof value === 'string' && LIFECYCLE_STATUSES.includes(value as WorldLifecycleStatus);
}

function mapInitialBiodiversity(value: unknown): InitialBiodiversity {
  return value === 'low' || value === 'balanced' ? value : 'none';
}

const GOAL_STATUSES: readonly GoalStatus[] = ['active', 'won', 'lost'];

function isGoalStatus(value: unknown): value is GoalStatus {
  return typeof value === 'string' && GOAL_STATUSES.includes(value as GoalStatus);
}

/**
 * Converts a stored row into a domain world, or `null` when the row is
 * malformed. Callers drop malformed rows rather than crashing the library, so a
 * single corrupt record cannot make the application unusable.
 */
export function mapWorldRow(row: WorldRow): World | null {
  if (typeof row.id !== 'string' || row.id.length === 0) {
    return null;
  }
  if (typeof row.name !== 'string' || row.name.trim().length === 0) {
    return null;
  }
  if (typeof row.biome_id !== 'string' || !isBiomeId(row.biome_id)) {
    return null;
  }
  if (!isFiniteInteger(row.seed) || row.seed < SEED_MIN || row.seed > SEED_MAX) {
    return null;
  }
  if (!isFiniteInteger(row.width) || !isFiniteInteger(row.height)) {
    return null;
  }
  if (row.width < 8 || row.width > 512 || row.height < 8 || row.height > 512) {
    return null;
  }
  if (!isFiniteInteger(row.initial_temperature) || row.initial_temperature < -100 || row.initial_temperature > 100) {
    return null;
  }
  if (
    !isPercent(row.initial_humidity) ||
    !isPercent(row.initial_vegetation_density) ||
    !isFiniteInteger(row.initial_water_coverage) ||
    row.initial_water_coverage < 0 ||
    row.initial_water_coverage > 100
  ) {
    return null;
  }
  if (!isLifecycleStatus(row.lifecycle_status)) {
    return null;
  }
  if (!isFiniteInteger(row.created_at) || !isFiniteInteger(row.updated_at)) {
    return null;
  }
  // `generating` is a transient state; a stored one means generation was
  // interrupted, so the world is treated as failed and can be retried.
  const lifecycleStatus: WorldLifecycleStatus =
    row.lifecycle_status === 'generating' ? 'generation_failed' : row.lifecycle_status;

  const simulation = mapSimulationRow(row);
  if (simulation.simulation) {
    simulation.simulation = { ...simulation.simulation, biomeId: row.biome_id };
  }

  return {
    id: row.id,
    name: row.name,
    biomeId: row.biome_id,
    seed: row.seed,
    width: row.width,
    height: row.height,
    initialTemperature: row.initial_temperature,
    initialHumidity: row.initial_humidity,
    initialWaterCoverage: row.initial_water_coverage,
    initialVegetationDensity: row.initial_vegetation_density,
    initialBiodiversity: mapInitialBiodiversity(row.initial_biodiversity),
    lifecycleStatus,
    generationVersion: isNonNegativeInteger(row.generation_version) ? row.generation_version : 0,
    terrainRevision: isNonNegativeInteger(row.terrain_revision) ? row.terrain_revision : 0,
    generatedAt: isFiniteInteger(row.generated_at) ? row.generated_at : null,
    previewRevision: isNonNegativeInteger(row.preview_revision) ? row.preview_revision : 0,
    preview: typeof row.preview === 'string' ? row.preview : null,
    schemaVersion: isFiniteInteger(row.schema_version) ? row.schema_version : 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastOpenedAt: isFiniteInteger(row.last_opened_at) ? row.last_opened_at : null,
    simulationSchemaVersion: simulation.schemaVersion,
    simulation: simulation.simulation,
    simulationLoadState: simulation.loadState,
    progression: {
      enabled: row.offline_enabled === 1,
      rate: isOfflineRateId(row.offline_rate) ? row.offline_rate : 'natural',
      maxHours: isOfflineMaxHours(row.offline_max_hours)
        ? row.offline_max_hours
        : DEFAULT_OFFLINE_MAX_HOURS,
      allowWhilePaused: row.offline_allow_manually_paused === 1,
      accountedThrough:
        isFiniteInteger(row.progression_accounted_through)
          ? row.progression_accounted_through
          : null,
      remainder:
        typeof row.offline_remainder === 'number' &&
        Number.isFinite(row.offline_remainder) &&
        row.offline_remainder >= 0
          ? row.offline_remainder
          : 0,
      lastSummary: typeof row.offline_last_summary === 'string' ? row.offline_last_summary : null,
      manuallyPaused: row.manually_paused === 1,
    },
    goal:
      isGoalId(row.goal_id) && isGoalStatus(row.goal_status)
        ? {
            goalId: row.goal_id,
            status: row.goal_status,
            startedTick: typeof row.goal_started_tick === 'number' && Number.isSafeInteger(row.goal_started_tick)
              ? row.goal_started_tick
              : 0,
            stars: isFiniteInteger(row.goal_stars) && row.goal_stars >= 0 && row.goal_stars <= 3
              ? row.goal_stars
              : 0,
            completedTick: isFiniteInteger(row.goal_completed_tick)
              ? row.goal_completed_tick
              : null,
          }
        : defaultGoalState(),
  };
}

export function toWorldRow(world: World): WorldRow & SimulationColumns {
  return {
    id: world.id,
    name: world.name,
    biome_id: world.biomeId,
    seed: world.seed,
    width: world.width,
    height: world.height,
    initial_temperature: world.initialTemperature,
    initial_humidity: world.initialHumidity,
    initial_water_coverage: world.initialWaterCoverage,
    initial_vegetation_density: world.initialVegetationDensity,
    initial_biodiversity: world.initialBiodiversity,
    lifecycle_status: world.lifecycleStatus,
    schema_version: world.schemaVersion,
    created_at: world.createdAt,
    updated_at: world.updatedAt,
    last_opened_at: world.lastOpenedAt,
    generation_version: world.generationVersion,
    terrain_revision: world.terrainRevision,
    generated_at: world.generatedAt,
    preview_revision: world.previewRevision,
    preview: world.preview,
    offline_enabled: world.progression.enabled ? 1 : 0,
    offline_rate: world.progression.rate,
    offline_max_hours: world.progression.maxHours,
    offline_allow_manually_paused: world.progression.allowWhilePaused ? 1 : 0,
    progression_accounted_through: world.progression.accountedThrough,
    offline_remainder: world.progression.remainder,
    offline_last_summary: world.progression.lastSummary,
    manually_paused: world.progression.manuallyPaused ? 1 : 0,
    goal_id: world.goal.goalId,
    goal_status: world.goal.status,
    goal_started_tick: world.goal.startedTick,
    goal_stars: world.goal.stars,
    goal_completed_tick: world.goal.completedTick,
    ...toSimulationColumns(world.simulation),
  };
}
