import { integrityDigest } from '@/domain/archives/types';
import type { SnapshotMetadata } from '@/domain/snapshots/types';
import { SNAPSHOT_SCHEMA_VERSION } from '@/domain/snapshots/types';
import { SIMULATION_RULES_VERSION } from '@/domain/simulation/types';
import { VEGETATION_RULES_VERSION } from '@/domain/vegetation/types';
import { ORGANISM_RULES_VERSION } from '@/domain/organisms/types';
import type { World } from '@/domain/world/types';
import type { BiomeId } from '@/domain/biomes';
import {
  copySnapshotAsExperimentBaseline,
  createSnapshot,
  readSnapshotState,
  SnapshotLoadError,
} from '@/database/repositories/snapshotRepository';
import { hashTerrainGrid } from '@/domain/terrain/grid';
import { createLocalId } from '@/utils/random';
import {
  decodeExperimentState,
  encodeExperimentState,
  ExperimentStateError,
  type ExperimentState,
} from '@/engine/experiments/state';

export interface ExperimentBaselineInfo {
  snapshotId: string;
  sourceWorldId: string;
  biomeId: BiomeId;
  tick: number;
  rulesVersion: number;
  digest: string;
  width: number;
  height: number;
  preview: string | null;
  plants: number;
  organisms: number;
  createdAt: number;
}

export class ExperimentBaselineError extends Error {
  readonly code: 'invalid' | 'unsupported' | 'missing';
  constructor(code: 'invalid' | 'unsupported' | 'missing', message: string) {
    super(message);
    this.name = 'ExperimentBaselineError';
    this.code = code;
  }
}

function digestOf(
  snapshotId: string,
  metadata: SnapshotMetadata,
  state: ExperimentState,
): string {
  return integrityDigest(
    JSON.stringify({
      snapshotId,
      tick: state.simulation.tick,
      terrain: hashTerrainGrid(state.grid),
      simulationRevision: state.simulation.revision,
      vegetationRevision: state.vegetation.revision,
      organismRevision: state.organisms.revision,
      rules: metadata.simulationRulesVersion,
      schema: metadata.snapshotSchemaVersion,
      width: state.grid.width,
      height: state.grid.height,
    }),
  );
}

function assertCompatible(metadata: SnapshotMetadata): void {
  if (metadata.snapshotSchemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    throw new ExperimentBaselineError(
      'unsupported',
      'This snapshot was created by an unsupported app version.',
    );
  }
  if (
    metadata.simulationRulesVersion !== SIMULATION_RULES_VERSION ||
    metadata.simulationRulesVersion !== VEGETATION_RULES_VERSION ||
    metadata.simulationRulesVersion !== ORGANISM_RULES_VERSION
  ) {
    throw new ExperimentBaselineError(
      'unsupported',
      'This snapshot was created with incompatible simulation rules.',
    );
  }
}

/** Captures the current authoritative world rows without mutating the world. */
export async function captureWorldBaseline(world: World): Promise<ExperimentBaselineInfo> {
  if (world.lifecycleStatus !== 'ready' || world.generationVersion <= 0) {
    throw new ExperimentBaselineError('invalid', 'This world is not fully generated yet.');
  }
  const now = Date.now();
  const snapshotId = createLocalId();
  try {
    const metadata = await createSnapshot({
      world,
      snapshotId,
      name: `Experiment baseline — ${world.name}`.slice(0, 60),
      description: 'Immutable baseline captured for an experiment.',
      type: 'experiment',
      createdAt: now,
    });
    return await describeBaseline(snapshotId, metadata);
  } catch (error) {
    if (error instanceof ExperimentBaselineError) {
      throw error;
    }
    throw new ExperimentBaselineError(
      'invalid',
      error instanceof Error ? error.message : 'The baseline could not be captured.',
    );
  }
}

/** Copies an existing snapshot so later snapshot deletion cannot affect the experiment. */
export async function captureSnapshotBaseline(
  snapshotId: string,
): Promise<ExperimentBaselineInfo> {
  const now = Date.now();
  const baselineId = createLocalId();
  try {
    const metadata = await copySnapshotAsExperimentBaseline(
      snapshotId,
      baselineId,
      'Experiment baseline',
      'Immutable copy of a snapshot for an experiment.',
      now,
    );
    return await describeBaseline(baselineId, metadata);
  } catch (error) {
    if (error instanceof SnapshotLoadError) {
      throw new ExperimentBaselineError(
        error.kind === 'missing' ? 'missing' : error.kind === 'unsupported' ? 'unsupported' : 'invalid',
        error.message,
      );
    }
    throw new ExperimentBaselineError(
      'invalid',
      error instanceof Error ? error.message : 'The baseline copy could not be created.',
    );
  }
}

async function describeBaseline(
  snapshotId: string,
  metadata: SnapshotMetadata,
): Promise<ExperimentBaselineInfo> {
  assertCompatible(metadata);
  const source = await readSnapshotState(snapshotId);
  const state: ExperimentState = {
    grid: source.grid,
    simulation: source.simulation,
    vegetation: source.vegetation,
    organisms: source.organisms,
  };
  return {
    snapshotId,
    sourceWorldId: metadata.worldId,
    biomeId: (source.simulation.biomeId ?? 'temperate_forest') as BiomeId,
    tick: source.simulation.tick,
    rulesVersion: metadata.simulationRulesVersion,
    digest: digestOf(snapshotId, metadata, state),
    width: source.grid.width,
    height: source.grid.height,
    preview: metadata.preview,
    plants: source.vegetation.stats.living,
    organisms: source.organisms.stats.living,
    createdAt: metadata.createdAt,
  };
}

export async function loadBaselineState(
  baselineSnapshotId: string,
  expectedDigest?: string,
): Promise<{ state: ExperimentState; info: ExperimentBaselineInfo }> {
  const metadata = await readSnapshotState(baselineSnapshotId);
  assertCompatible(metadata.metadata);
  const state: ExperimentState = {
    grid: metadata.grid,
    simulation: metadata.simulation,
    vegetation: metadata.vegetation,
    organisms: metadata.organisms,
  };
  const info = await describeBaseline(baselineSnapshotId, metadata.metadata);
  if (expectedDigest && info.digest !== expectedDigest) {
    throw new ExperimentBaselineError(
      'invalid',
      'This experiment baseline no longer matches its recorded integrity digest.',
    );
  }
  return { state, info };
}

/** Encodes a scenario state for durable checkpoint storage. */
export function encodeBaselineState(state: ExperimentState): string {
  try {
    return encodeExperimentState(state);
  } catch (error) {
    throw new ExperimentBaselineError(
      'invalid',
      error instanceof Error ? error.message : 'The scenario state could not be encoded.',
    );
  }
}

export function decodeScenarioState(
  text: string,
  biomeId: BiomeId,
): ExperimentState {
  try {
    return decodeExperimentState(text, biomeId);
  } catch (error) {
    throw new ExperimentBaselineError(
      'invalid',
      error instanceof ExperimentStateError
        ? error.message
        : 'The scenario checkpoint could not be read.',
    );
  }
}
