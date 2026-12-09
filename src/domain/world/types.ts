import type { BiomeId } from '@/domain/biomes';
import type { WorldGoalState } from '@/domain/challenges/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { InitialBiodiversity } from '@/domain/organisms/types';
import type { WorldProgressionState } from '@/domain/progression/types';

/**
 * Lifecycle of a saved world.
 *
 * - `configured`      a validated configuration exists, no terrain yet
 * - `generating`      terrain generation is in flight (recovered on next open)
 * - `ready`           validated terrain is persisted and editable
 * - `generation_failed` generation failed; the configuration is preserved
 */
export type WorldLifecycleStatus = 'configured' | 'generating' | 'ready' | 'generation_failed';

/**
 * Persisted schema version of a world record.
 * Version 2 added generation state; version 3 added environmental simulation;
 * version 4 added living vegetation; version 5 added autonomous organisms;
 * version 6 added snapshots; version 7 added offline progression checkpoints;
 * version 8 added optional world goals. Goal columns are defaulted, so version
 * 6 and 7 rows load unchanged.
 */
export const WORLD_SCHEMA_VERSION = 8;

export interface WorldConfig {
  name: string;
  biomeId: BiomeId;
  seed: number;
  width: number;
  height: number;
  /** Degrees Celsius. */
  initialTemperature: number;
  /** Relative humidity, 0–100. */
  initialHumidity: number;
  /** Share of the map covered by water, 0–60. */
  initialWaterCoverage: number;
  /** Relative starting vegetation density, 0–100. */
  initialVegetationDensity: number;
  /** Optional starting organisms; existing and default worlds use none. */
  initialBiodiversity: InitialBiodiversity;
}

/** Everything about the generated terrain, kept separate from the configuration. */
export interface WorldGenerationState {
  /** Procedural generator version the terrain was produced with. 0 = none yet. */
  generationVersion: number;
  /** Monotonic terrain revision, incremented once per committed edit. */
  terrainRevision: number;
  /** When generation completed, or null if it never has. */
  generatedAt: number | null;
  /** Bumped whenever the stored preview is rebuilt. */
  previewRevision: number;
  /** Serialized low-resolution preview cells, or null for ungenerated worlds. */
  preview: string | null;
}

/** How a stored simulation row was interpreted when the world was read. */
export type SimulationLoadState = 'none' | 'ok' | 'corrupt' | 'unsupported';

/**
 * Environmental simulation attached to a world.
 *
 * `simulationSchemaVersion` 0 means the world has never been initialized
 * (a Phase 02 world); `simulationLoadState` distinguishes that from a record
 * that exists but could not be read, so corrupt state is never silently
 * replaced with a fresh simulation.
 */
export interface WorldSimulationState {
  simulationSchemaVersion: number;
  simulation: WorldSimulation | null;
  simulationLoadState: SimulationLoadState;
}

export interface World extends WorldConfig, WorldGenerationState, WorldSimulationState {
  id: string;
  lifecycleStatus: WorldLifecycleStatus;
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number | null;
  progression: WorldProgressionState;
  /** Sandbox worlds carry the default state with `goalId: null`. */
  goal: WorldGoalState;
}

/** The editable subset presented by the World Creator. */
export type WorldDraft = WorldConfig;

export function hasTerrain(world: World): boolean {
  return world.lifecycleStatus === 'ready' && world.generationVersion > 0;
}

export function defaultGenerationState(): WorldGenerationState {
  return {
    generationVersion: 0,
    terrainRevision: 0,
    generatedAt: null,
    previewRevision: 0,
    preview: null,
  };
}

export function defaultSimulationState(): WorldSimulationState {
  return {
    simulationSchemaVersion: 0,
    simulation: null,
    simulationLoadState: 'none',
  };
}

export function hasSimulation(world: World): boolean {
  return world.simulationSchemaVersion > 0;
}
