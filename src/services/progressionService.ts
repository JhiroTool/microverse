import { saveWorldSnapshot } from '@/database/repositories/simulationRepository';
import {
  finishCatchUpSession,
  saveOfflinePolicy,
  startCatchUpSession,
} from '@/database/repositories/progressionRepository';
import type { OrganismState } from '@/domain/organisms/types';
import {
  OFFLINE_RATES,
  calculateElapsedTime,
  realMsForTicks,
  type ElapsedTimeResult,
  type OfflinePolicy,
  type WorldProgressionState,
} from '@/domain/progression/types';
import type { SimulationRules } from '@/domain/simulation/rules';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { VegetationState } from '@/domain/vegetation/types';
import type { World } from '@/domain/world/types';
import { createSimulationBuffers } from '@/engine/simulation/step';
import { processCatchUp, type CatchUpProgress, type EvolutionSummary } from '@/engine/offline/catchUp';
import { buildPreviewCells, serializePreview } from '@/engine/generation/preview';
import { createLocalId } from '@/utils/random';
import { createRecoveryCheckpoint, createSafetySnapshot } from './worldSnapshotService';
import {
  applyAnalyticsRetention,
  getActiveHistorySegment,
  getLatestSampleInSegment,
  recordOfflineEvolutionReport,
  saveAnalyticsSamples,
} from '@/database/repositories/analyticsRepository';
import type { AnalyticsSampleDraft } from '@/domain/analytics/types';
import {
  createSamplingSession,
  samplingInitialFromSpecies,
} from '@/engine/analytics/sampling';

export interface PendingProgression {
  elapsed: ElapsedTimeResult;
  policy: OfflinePolicy;
  simulatedDays: number;
  rateLabel: string;
}

export function evaluatePendingProgression(
  world: World,
  now = Date.now(),
): PendingProgression {
  const elapsed = calculateElapsedTime({
    now,
    checkpoint: world.progression.accountedThrough,
    policy: world.progression,
    manuallyPaused: world.progression.manuallyPaused,
    remainder: world.progression.remainder,
  });
  return {
    elapsed,
    policy: world.progression,
    simulatedDays: elapsed.simulatedTicks / 144,
    rateLabel: OFFLINE_RATES[world.progression.rate].label,
  };
}

export interface RunOfflineOptions {
  world: World;
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
  rules: SimulationRules;
  now?: number;
  safetySnapshots: boolean;
  shouldCancel: () => boolean;
  cancelBehavior?: 'keep' | 'skip';
  onProgress?: (progress: CatchUpProgress) => void;
}

export interface RunOfflineResult {
  world: World;
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
  completedTicks: number;
  remainingTicks: number;
  status: 'complete' | 'cancelled' | 'failed' | 'none';
  summary: EvolutionSummary | null;
  saved: boolean;
  safetyWarning: string | null;
  pending: PendingProgression;
}

function noWork(options: RunOfflineOptions, pending: PendingProgression): RunOfflineResult {
  return {
    world: options.world,
    grid: options.grid,
    simulation: options.simulation,
    vegetation: options.vegetation,
    organisms: options.organisms,
    completedTicks: 0,
    remainingTicks: 0,
    status: 'none',
    summary: null,
    saved: false,
    safetyWarning: null,
    pending,
  };
}

/**
 * Executes real simulation ticks for eligible absence, then commits the world
 * state and checkpoint together. Nothing is written until the result is valid.
 */
export async function runOfflineProgression(
  options: RunOfflineOptions,
): Promise<RunOfflineResult> {
  const now = options.now ?? Date.now();
  const pending = evaluatePendingProgression(options.world, now);
  if (pending.elapsed.simulatedTicks <= 0) {
    return noWork(options, pending);
  }

  let safetyWarning: string | null = null;
  if (options.safetySnapshots && pending.elapsed.simulatedTicks > 144) {
    try {
      await createSafetySnapshot(options.world.id, 'offline evolution');
    } catch (error) {
      safetyWarning =
        error instanceof Error
          ? `No safety snapshot was created: ${error.message}`
          : 'No safety snapshot was created.';
    }
  }
  await createRecoveryCheckpoint(options.world.id);

  const sessionId = createLocalId();
  await startCatchUpSession({
    id: sessionId,
    worldId: options.world.id,
    requestedTicks: pending.elapsed.simulatedTicks,
    completedTicks: 0,
    status: 'running',
    accountedThrough: options.world.progression.accountedThrough ?? now,
    createdAt: now,
  });

  const segment = await getActiveHistorySegment(options.world.id);
  const latestSample = segment
    ? await getLatestSampleInSegment(options.world.id, segment.id)
    : null;
  const sampling = createSamplingSession(
    latestSample
      ? samplingInitialFromSpecies(latestSample.tick, latestSample.species)
      : { lastTick: options.simulation.tick > 0 ? options.simulation.tick - 1 : -1 },
  );
  const analyticsDrafts: AnalyticsSampleDraft[] = [];
  if (!latestSample) {
    const baseline = sampling.capture(
      options.grid,
      options.simulation,
      options.vegetation,
      options.organisms,
    );
    if (baseline) {
      analyticsDrafts.push(baseline);
    }
  }

  const result = await processCatchUp({
    grid: options.grid,
    simulation: options.simulation,
    vegetation: options.vegetation,
    organisms: options.organisms,
    buffers: createSimulationBuffers(options.grid.width, options.grid.height),
    rules: options.rules,
    requestedTicks: pending.elapsed.simulatedTicks,
    shouldCancel: options.shouldCancel,
    onProgress: options.onProgress,
    onSampleBoundary: ({ grid, simulation, vegetation, organisms }) => {
      const sample = sampling.capture(grid, simulation, vegetation, organisms);
      if (sample) {
        analyticsDrafts.push(sample);
      }
    },
  });

  if (result.status === 'failed') {
    await finishCatchUpSession(
      sessionId,
      result.completedTicks,
      'failed',
      options.world.progression.accountedThrough ?? now,
    );
    try {
      await recordOfflineEvolutionReport({
        worldId: options.world.id,
        realElapsedMs: pending.elapsed.actualElapsedMs,
        eligibleElapsedMs: pending.elapsed.eligibleElapsedMs,
        simulatedTicks: result.completedTicks,
        startTick: options.simulation.tick,
        endTick: result.simulation.tick,
        status: 'interrupted',
        summary: result.error ?? 'Offline evolution was interrupted.',
      });
    } catch {
      // Reporting must never hide the simulation failure.
    }
    return {
      world: options.world,
      grid: options.grid,
      simulation: options.simulation,
      vegetation: options.vegetation,
      organisms: options.organisms,
      completedTicks: result.completedTicks,
      remainingTicks: result.remainingTicks,
      status: 'failed',
      summary: result.summary,
      saved: false,
      safetyWarning,
      pending,
    };
  }

  if (result.completedTicks === 0) {
    await finishCatchUpSession(
      sessionId,
      0,
      'cancelled',
      options.world.progression.accountedThrough ?? now,
    );
    try {
      await recordOfflineEvolutionReport({
        worldId: options.world.id,
        realElapsedMs: pending.elapsed.actualElapsedMs,
        eligibleElapsedMs: pending.elapsed.eligibleElapsedMs,
        simulatedTicks: 0,
        startTick: options.simulation.tick,
        endTick: options.simulation.tick,
        status: options.cancelBehavior === 'skip' ? 'skipped' : 'interrupted',
        summary:
          options.cancelBehavior === 'skip'
            ? 'Offline progression was explicitly skipped.'
            : 'Offline evolution was interrupted before any tick completed.',
      });
    } catch {
      // Reporting is secondary to the returned world state.
    }
    return {
      world: options.world,
      grid: options.grid,
      simulation: options.simulation,
      vegetation: options.vegetation,
      organisms: options.organisms,
      completedTicks: 0,
      remainingTicks: result.remainingTicks,
      status: 'cancelled',
      summary: result.summary,
      saved: false,
      safetyWarning,
      pending,
    };
  }

  // "Stop and keep progress" leaves the unprocessed interval pending; "skip"
  // is represented by the caller setting a sentinel cancel mode. The default
  // (cancelled) preserves remaining work.
  const nextAccountedThrough =
    result.status === 'cancelled' && options.cancelBehavior !== 'skip'
      ? Math.max(
          options.world.progression.accountedThrough ?? options.world.updatedAt,
          now - realMsForTicks(result.remainingTicks, options.world.progression),
        )
      : now;
  const progression: WorldProgressionState = {
    ...options.world.progression,
    accountedThrough: nextAccountedThrough,
    remainder: pending.elapsed.remainder,
    lastSummary:
      result.completedTicks > 0 ? JSON.stringify(result.summary) : options.world.progression.lastSummary,
  };

  const terrainRevision = options.world.terrainRevision + 1;
  const savedAt = Date.now();
  const applied = await saveWorldSnapshot({
    worldId: options.world.id,
    grid: result.grid,
    terrainRevision,
    simulation: result.simulation,
    vegetation: result.vegetation,
    organisms: result.organisms,
    updatedAt: savedAt,
    preview: serializePreview(buildPreviewCells(result.grid)),
    previewRevision: options.world.previewRevision + 1,
    progression,
  });
  if (!applied) {
    await finishCatchUpSession(sessionId, result.completedTicks, 'failed', nextAccountedThrough);
    throw new Error('A newer save replaced this world while offline evolution was running.');
  }
  await finishCatchUpSession(
    sessionId,
    result.completedTicks,
    result.status === 'complete' ? 'complete' : 'cancelled',
    nextAccountedThrough,
  );

  const committedDrafts = analyticsDrafts.filter(
    (sample) => sample.tick <= result.simulation.tick,
  );
  if (committedDrafts.length > 0) {
    try {
      await saveAnalyticsSamples(options.world.id, committedDrafts, savedAt);
      await applyAnalyticsRetention(options.world.id, result.simulation.tick, savedAt);
    } catch (error) {
      console.warn('[microverse] Offline observation samples were not saved.', error);
    }
  }
  try {
    await recordOfflineEvolutionReport({
      worldId: options.world.id,
      realElapsedMs: pending.elapsed.actualElapsedMs,
      eligibleElapsedMs: pending.elapsed.eligibleElapsedMs,
      simulatedTicks: result.completedTicks,
      startTick: options.simulation.tick,
      endTick: result.simulation.tick,
      status: result.status === 'complete' ? 'completed' : 'partial',
      summary: result.summary ? summaryLines(result.summary).join(' ') : 'Offline evolution completed.',
      createdAt: savedAt,
    });
  } catch (error) {
    console.warn('[microverse] Offline evolution report was not saved.', error);
  }

  const updatedWorld: World = {
    ...options.world,
    terrainRevision,
    previewRevision: options.world.previewRevision + 1,
    simulation: result.simulation,
    updatedAt: savedAt,
    progression,
    preview: serializePreview(buildPreviewCells(result.grid)),
  };

  return {
    world: updatedWorld,
    grid: result.grid,
    simulation: result.simulation,
    vegetation: result.vegetation,
    organisms: result.organisms,
    completedTicks: result.completedTicks,
    remainingTicks: result.remainingTicks,
    status: result.status,
    summary: result.summary,
    saved: true,
    safetyWarning,
    pending,
  };
}

export async function persistOfflinePolicy(
  world: World,
  policy: OfflinePolicy,
  current: WorldProgressionState | null = null,
): Promise<WorldProgressionState> {
  // Use the live checkpoint rather than the possibly older world record, so
  // changing a policy cannot rewind accounted time and replay offline ticks.
  const progression: WorldProgressionState = {
    ...(current ?? world.progression),
    ...policy,
  };
  await saveOfflinePolicy(world.id, policy);
  return progression;
}

export function parseStoredSummary(value: string | null): EvolutionSummary | null {
  if (!value) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    return parsed as EvolutionSummary;
  } catch {
    return null;
  }
}

export function summaryLines(summary: EvolutionSummary): string[] {
  const lines: string[] = [];
  const days = summary.ticks / 144;
  lines.push(
    days >= 1
      ? `${days.toFixed(days >= 10 ? 0 : 1)} simulated days passed.`
      : `${summary.ticks} simulation steps passed.`,
  );
  if (summary.organismBirths > 0) {
    lines.push(`${summary.organismBirths} organisms were born.`);
  }
  if (summary.organismDeaths > 0) {
    lines.push(`${summary.organismDeaths} organisms died.`);
  }
  if (summary.plantBirths > 0) {
    lines.push(`${summary.plantBirths} new plants appeared.`);
  }
  if (summary.plantDeaths > 0) {
    lines.push(`${summary.plantDeaths} plants died.`);
  }
  const matureDifference = summary.maturePlantsAfter - summary.maturePlantsBefore;
  if (matureDifference > 0) {
    lines.push(`${matureDifference} plants reached maturity.`);
  }
  if (summary.pollinationEvents > 0) {
    lines.push(`${summary.pollinationEvents} pollination events occurred.`);
  }
  if (summary.newSpecies.length > 0) {
    lines.push(
      `New species: ${summary.newSpecies
        .map((species) => species.replace(/^(plant|organism):/, ''))
        .join(', ')}.`,
    );
  }
  if (summary.plantsAfter !== summary.plantsBefore) {
    const difference = summary.plantsAfter - summary.plantsBefore;
    lines.push(
      difference > 0
        ? `${difference} more plants are growing.`
        : `${Math.abs(difference)} fewer plants remain.`,
    );
  }
  if (summary.waterTilesAfter !== summary.waterTilesBefore) {
    lines.push(
      summary.waterTilesAfter < summary.waterTilesBefore
        ? 'Surface water decreased.'
        : 'Surface water increased.',
    );
  }
  if (summary.locallyExtinctSpecies.length > 0) {
    lines.push(
      `Local extinction: ${summary.locallyExtinctSpecies
        .map((species) => species.replace(/^(plant|organism):/, ''))
        .join(', ')}.`,
    );
  }
  return lines;
}
