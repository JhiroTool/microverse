import {
  buildObservationCsv,
  buildObservationJson,
  type ExportData,
} from '@/engine/analytics/report';
import { getWorld } from '@/database/repositories/worldsRepository';
import { loadWorldTerrain } from '@/database/repositories/terrainRepository';
import { loadWorldSimulation } from '@/database/repositories/simulationRepository';
import { loadWorldVegetation } from '@/database/repositories/vegetationRepository';
import { loadWorldOrganisms } from '@/database/repositories/organismRepository';
import {
  applyAnalyticsRetention,
  clearArchivedAnalytics,
  clearWorldAnalytics,
  getActiveHistorySegment,
  getAnalyticsUsage,
  getEarliestTick,
  getMetricSeries,
  getSpeciesSeries,
  listAnalyticsEvents,
  listDailyInRange,
  listHistorySegments,
  listOfflineEvolutionReports,
  listRecentSamples,
  listSamplesInRange,
  listSpeciesSamplesInRange,
  type AnalyticsStorageUsage,
} from '@/database/repositories/analyticsRepository';
import {
  ANALYTICS_EXPORT_MAX_BYTES,
  ANALYTICS_RETENTION_DAYS,
  getMetricDefinition,
  type AnalyticsEvent,
  type AnalyticsEventCategory,
  type AnalyticsSample,
  type HistorySegment,
  type MetricId,
  type OfflineEvolutionReport,
} from '@/domain/analytics/types';
import type { OrganismState } from '@/domain/organisms/types';
import { TICKS_PER_DAY, TICKS_PER_HOUR } from '@/domain/simulation/constants';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { SnapshotMetadata } from '@/domain/snapshots/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { VegetationState } from '@/domain/vegetation/types';
import type { World } from '@/domain/world/types';
import { computeWorldMetrics } from '@/engine/analytics/metrics';
import { compareMetrics } from '@/engine/analytics/comparison';
import { buildFoodWeb } from '@/engine/analytics/foodWeb';
import {
  buildConditionDimensions,
  buildStressObservations,
  buildTrendObservations,
} from '@/engine/analytics/observations';
import type {
  ConditionDimension,
  FoodWebGraph,
  RelationshipActivity,
  SnapshotComparison,
  StressObservation,
  TrendObservation,
} from '@/domain/observations/types';
import { listSnapshots, readSnapshotState } from '@/database/repositories/snapshotRepository';

export class ObservatoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ObservatoryError';
  }
}

export interface ObservatoryWorldState {
  world: World;
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
}

export interface ObservatoryData {
  state: ObservatoryWorldState;
  segment: HistorySegment | null;
  segments: HistorySegment[];
  metrics: ReturnType<typeof computeWorldMetrics>;
  previous: AnalyticsSample | null;
  latest: AnalyticsSample | null;
  conditions: ConditionDimension[];
  stress: StressObservation[];
  trends: TrendObservation[];
  foodWeb: FoodWebGraph;
  activity: RelationshipActivity;
  events: AnalyticsEvent[];
  reports: OfflineEvolutionReport[];
  snapshots: SnapshotMetadata[];
  usage: AnalyticsStorageUsage;
  earliestTick: number | null;
  rangeDays: number;
  availableDays: number;
  truncated: boolean;
  series: Record<'plantPopulation' | 'organismPopulation' | 'temperature' | 'waterCoverage' | 'soilMoisture', { tick: number; day: number; value: number }[]>;
  sampleCount: number;
}

async function loadCurrentState(worldId: string): Promise<{ state: ObservatoryWorldState; world: World }> {
  const world = await getWorld(worldId);
  if (!world) {
    throw new ObservatoryError('This world no longer exists.');
  }
  if (world.lifecycleStatus !== 'ready' || world.generationVersion <= 0) {
    throw new ObservatoryError('This world has no generated ecosystem to observe yet.');
  }
  const stored = await loadWorldTerrain(world);
  if (!stored) {
    throw new ObservatoryError('This world has no saved terrain to observe.');
  }
  const simulation = await loadWorldSimulation(world);
  if (!simulation) {
    throw new ObservatoryError('Open this world once in World Studio to initialise environmental state.');
  }
  const vegetation = await loadWorldVegetation(world);
  if (!vegetation) {
    throw new ObservatoryError('Open this world once in World Studio to initialise vegetation state.');
  }
  const organisms = await loadWorldOrganisms(world);
  if (!organisms) {
    throw new ObservatoryError('Open this world once in World Studio to initialise organism state.');
  }
  return {
    world,
    state: {
      world,
      grid: stored.grid,
      simulation,
      vegetation: vegetation.state,
      organisms: organisms.state,
    },
  };
}

async function resolveSegment(worldId: string): Promise<HistorySegment | null> {
  const active = await getActiveHistorySegment(worldId);
  if (active) {
    return active;
  }
  const segments = await listHistorySegments(worldId);
  return segments[0] ?? null;
}

export function rangeTickBounds(
  currentTick: number,
  rangeDays: number | 'all',
  earliestTick: number | null,
): { fromTick: number; days: number; truncated: boolean } {
  if (rangeDays === 'all') {
    const from = earliestTick ?? currentTick;
    return {
      fromTick: from,
      days: Math.max(0, (currentTick - from) / TICKS_PER_DAY),
      truncated: false,
    };
  }
  const requested = Math.max(1, Math.floor(rangeDays));
  const fromTick = Math.max(0, currentTick - requested * TICKS_PER_DAY);
  return {
    fromTick,
    days: requested,
    truncated: earliestTick !== null ? earliestTick > fromTick : true,
  };
}

export async function getObservatoryData(
  worldId: string,
  rangeDays: number | 'all' = 7,
): Promise<ObservatoryData> {
  const { state } = await loadCurrentState(worldId);
  const metrics = computeWorldMetrics(
    state.grid,
    state.simulation,
    state.vegetation,
    state.organisms,
  );
  const segment = await resolveSegment(worldId);
  const samples = segment ? await listRecentSamples(worldId, segment.id, 2) : [];
  const latest = samples[samples.length - 1] ?? null;
  const previous = samples.length > 1 ? (samples[samples.length - 2] ?? null) : null;
  const earliestTick = segment ? await getEarliestTick(worldId, segment.id) : null;
  const bounds = rangeTickBounds(metrics.tick, rangeDays, earliestTick);
  const [conditions, stress, reports, snapshots, usage, events] = await Promise.all([
    Promise.resolve(buildConditionDimensions(metrics)),
    Promise.resolve(
      buildStressObservations({
        grid: state.grid,
        simulation: state.simulation,
        vegetation: state.vegetation,
        organisms: state.organisms,
        metrics,
      }),
    ),
    listOfflineEvolutionReports(worldId),
    listSnapshots(worldId),
    getAnalyticsUsage(worldId),
    segment ? listAnalyticsEvents(worldId, segment.id, 120) : Promise.resolve([]),
  ]);
  const trends = buildTrendObservations(previous?.metrics ?? null, latest?.metrics ?? metrics);
  const activity: RelationshipActivity = {
    pollination: 0,
    predation: 0,
    vegetationDamage: 0,
  };
  const latestEvents = latest ? events.filter((event) => event.tick === latest.tick) : [];
  for (const event of latestEvents) {
    if (event.kind === 'pollination') {
      activity.pollination += event.count;
    } else if (event.kind === 'predation') {
      activity.predation += event.count;
    } else if (event.kind === 'vegetation_damage') {
      activity.vegetationDamage += event.count;
    }
  }

  const series: ObservatoryData['series'] = {
    plantPopulation: [],
    organismPopulation: [],
    temperature: [],
    waterCoverage: [],
    soilMoisture: [],
  };
  if (segment) {
    const keys = Object.keys(series) as (keyof ObservatoryData['series'])[];
    await Promise.all(
      keys.map(async (key) => {
        series[key] = await getMetricSeries({
          worldId,
          segmentId: segment.id,
          metric: key,
          fromTick: bounds.fromTick,
          toTick: metrics.tick,
          dailyBeforeDay: metrics.simulatedDay - ANALYTICS_RETENTION_DAYS,
        });
      }),
    );
  }

  return {
    state,
    segment,
    segments: await listHistorySegments(worldId),
    metrics,
    previous,
    latest,
    conditions,
    stress,
    trends,
    foodWeb: buildFoodWeb(metrics, false),
    activity,
    events,
    reports,
    snapshots,
    usage,
    earliestTick,
    rangeDays: bounds.days,
    availableDays: earliestTick === null ? 0 : (metrics.tick - earliestTick) / TICKS_PER_DAY,
    truncated: bounds.truncated,
    series,
    sampleCount: usage.samples,
  };
}

export async function getObservatorySeries(input: {
  worldId: string;
  metric: MetricId;
  rangeDays: number | 'all';
}): Promise<{
  points: { tick: number; day: number; value: number }[];
  truncated: boolean;
  availableDays: number;
  unit: string;
  label: string;
}> {
  const world = await getWorld(input.worldId);
  if (!world?.simulation) {
    throw new ObservatoryError('This world has no environmental state to chart.');
  }
  const currentTick = world.simulation.tick;
  const segment = await resolveSegment(input.worldId);
  if (!segment) {
    return {
      points: [],
      truncated: true,
      availableDays: 0,
      unit: getMetricDefinition(input.metric).unit,
      label: getMetricDefinition(input.metric).label,
    };
  }
  const earliest = await getEarliestTick(input.worldId, segment.id);
  const bounds = rangeTickBounds(currentTick, input.rangeDays, earliest);
  const points = await getMetricSeries({
    worldId: input.worldId,
    segmentId: segment.id,
    metric: input.metric,
    fromTick: bounds.fromTick,
    toTick: currentTick,
    dailyBeforeDay: Math.floor(currentTick / TICKS_PER_DAY) + 1 - ANALYTICS_RETENTION_DAYS,
  });
  const definition = getMetricDefinition(input.metric);
  return {
    points,
    truncated: bounds.truncated,
    availableDays: earliest === null ? 0 : (currentTick - earliest) / TICKS_PER_DAY,
    unit: definition.unit,
    label: definition.label,
  };
}

export async function getObservatorySpeciesHistory(input: {
  worldId: string;
  speciesId: string;
  rangeDays: number | 'all';
}): Promise<{ points: { tick: number; day: number; value: number }[]; truncated: boolean }> {
  const world = await getWorld(input.worldId);
  if (!world?.simulation) {
    return { points: [], truncated: true };
  }
  const currentTick = world.simulation.tick;
  const segment = await resolveSegment(input.worldId);
  if (!segment) {
    return { points: [], truncated: true };
  }
  const earliest = await getEarliestTick(input.worldId, segment.id);
  const bounds = rangeTickBounds(currentTick, input.rangeDays, earliest);
  return {
    points: await getSpeciesSeries({
      worldId: input.worldId,
      segmentId: segment.id,
      speciesId: input.speciesId,
      fromTick: bounds.fromTick,
      toTick: currentTick,
      dailyBeforeDay: Math.floor(currentTick / TICKS_PER_DAY) + 1 - ANALYTICS_RETENTION_DAYS,
    }),
    truncated: bounds.truncated,
  };
}

export interface SnapshotComparisonResult {
  comparison: SnapshotComparison;
  current: ReturnType<typeof computeWorldMetrics>;
  baseline: ReturnType<typeof computeWorldMetrics>;
  snapshot: SnapshotMetadata;
  currentPreview: string | null;
  baselinePreview: string | null;
  currentWorldName: string;
}

export async function compareWorldWithSnapshot(
  worldId: string,
  snapshotId: string,
): Promise<SnapshotComparisonResult> {
  const { state, world } = await loadCurrentState(worldId);
  const snapshot = await readSnapshotState(snapshotId);
  if (snapshot.metadata.worldId !== worldId) {
    throw new ObservatoryError('That snapshot belongs to a different world.');
  }
  if (
    snapshot.simulation.rulesVersion !== state.simulation.rulesVersion ||
    snapshot.grid.width !== state.grid.width ||
    snapshot.grid.height !== state.grid.height
  ) {
    throw new ObservatoryError('That snapshot is not compatible with the current simulation rules or world size.');
  }
  const current = computeWorldMetrics(
    state.grid,
    state.simulation,
    state.vegetation,
    state.organisms,
  );
  const baseline = computeWorldMetrics(
    snapshot.grid,
    snapshot.simulation,
    snapshot.vegetation,
    snapshot.organisms,
  );
  return {
    comparison: compareMetrics(current, baseline),
    current,
    baseline,
    snapshot: snapshot.metadata,
    currentPreview: world.preview,
    baselinePreview: snapshot.metadata.preview,
    currentWorldName: world.name,
  };
}

export async function compareTwoSnapshots(
  worldId: string,
  currentSnapshotId: string,
  baselineSnapshotId: string,
): Promise<SnapshotComparisonResult> {
  const currentSnapshot = await readSnapshotState(currentSnapshotId);
  const baselineSnapshot = await readSnapshotState(baselineSnapshotId);
  if (
    currentSnapshot.metadata.worldId !== worldId ||
    baselineSnapshot.metadata.worldId !== worldId
  ) {
    throw new ObservatoryError('Both snapshots must belong to this world.');
  }
  if (
    currentSnapshot.simulation.rulesVersion !== baselineSnapshot.simulation.rulesVersion ||
    currentSnapshot.grid.width !== baselineSnapshot.grid.width ||
    currentSnapshot.grid.height !== baselineSnapshot.grid.height
  ) {
    throw new ObservatoryError('Those snapshots use incompatible rules or world dimensions.');
  }
  const current = computeWorldMetrics(
    currentSnapshot.grid,
    currentSnapshot.simulation,
    currentSnapshot.vegetation,
    currentSnapshot.organisms,
  );
  const baseline = computeWorldMetrics(
    baselineSnapshot.grid,
    baselineSnapshot.simulation,
    baselineSnapshot.vegetation,
    baselineSnapshot.organisms,
  );
  return {
    comparison: compareMetrics(current, baseline),
    current,
    baseline,
    snapshot: baselineSnapshot.metadata,
    currentPreview: currentSnapshot.metadata.preview,
    baselinePreview: baselineSnapshot.metadata.preview,
    currentWorldName: (await getWorld(worldId))?.name ?? 'World',
  };
}

export async function getObservatoryStorage(worldId: string): Promise<AnalyticsStorageUsage> {
  return getAnalyticsUsage(worldId);
}

export async function pruneObservatoryHistory(worldId: string): Promise<{
  aggregatedDays: number;
  deletedSamples: number;
  deletedDaily: number;
}> {
  const world = await getWorld(worldId);
  if (!world?.simulation) {
    return { aggregatedDays: 0, deletedSamples: 0, deletedDaily: 0 };
  }
  return applyAnalyticsRetention(worldId, world.simulation.tick);
}

export async function clearObservatoryHistory(worldId: string): Promise<number> {
  return clearWorldAnalytics(worldId);
}

export async function clearObservatoryArchivedHistory(worldId: string): Promise<number> {
  return clearArchivedAnalytics(worldId);
}

export async function loadObservatoryEvents(
  worldId: string,
  category: AnalyticsEventCategory | 'all',
  speciesId?: string | null,
): Promise<AnalyticsEvent[]> {
  const segment = await resolveSegment(worldId);
  if (!segment) {
    return [];
  }
  return listAnalyticsEvents(worldId, segment.id, 200, category, speciesId);
}

// ---------------------------------------------------------------------------
// Local report export
// ---------------------------------------------------------------------------

async function collectExportData(
  worldId: string,
  rangeDays: number | 'all',
): Promise<ExportData> {
  const { state } = await loadCurrentState(worldId);
  const segment = await resolveSegment(worldId);
  if (!segment) {
    throw new ObservatoryError('There is no recorded observation history to export yet.');
  }
  const earliest = await getEarliestTick(worldId, segment.id);
  const bounds = rangeTickBounds(state.simulation.tick, rangeDays, earliest);
  const currentDay = Math.floor(state.simulation.tick / TICKS_PER_DAY) + 1;
  const dailyBeforeDay = currentDay - ANALYTICS_RETENTION_DAYS;
  const [samples, daily, species, events] = await Promise.all([
    listSamplesInRange({
      worldId,
      segmentId: segment.id,
      fromTick: bounds.fromTick,
      toTick: state.simulation.tick,
      limit: 5000,
    }),
    dailyBeforeDay > 1
      ? listDailyInRange({
          worldId,
          segmentId: segment.id,
          fromDay: Math.floor(bounds.fromTick / TICKS_PER_DAY) + 1,
          toDay: currentDay,
          beforeDay: dailyBeforeDay,
        })
      : Promise.resolve([]),
    listSpeciesSamplesInRange({
      worldId,
      segmentId: segment.id,
      fromTick: bounds.fromTick,
      toTick: state.simulation.tick,
    }),
    listAnalyticsEvents(worldId, segment.id, 500).then((events) =>
      events.filter((event) => event.tick >= bounds.fromTick && event.tick <= state.simulation.tick),
    ),
  ]);
  return {
    world: state.world,
    segment,
    fromTick: bounds.fromTick,
    toTick: state.simulation.tick,
    samples,
    daily,
    species,
    events,
  };
}

export interface ObservationExport {
  format: 'csv' | 'json';
  fileName: string;
  text: string;
  rangeFromTick: number;
  rangeToTick: number;
  recordCount: number;
}

function safeFileName(value: string): string {
  const base = value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return base.length > 0 ? base.slice(0, 48) : 'world';
}

export async function buildObservationExport(input: {
  worldId: string;
  rangeDays: number | 'all';
  format: 'csv' | 'json';
}): Promise<ObservationExport> {
  const data = await collectExportData(input.worldId, input.rangeDays);
  const recordCount = data.samples.length + data.daily.length;
  const stamp = new Date().toISOString().slice(0, 10);
  const baseName = `${safeFileName(data.world.name)}-observations-${stamp}`;
  if (input.format === 'csv') {
    const text = buildObservationCsv(data);
    if (text.length > ANALYTICS_EXPORT_MAX_BYTES) {
      throw new ObservatoryError('This selection is too large to export. Choose a shorter history range.');
    }
    return {
      format: 'csv',
      fileName: `${baseName}.csv`,
      text,
      rangeFromTick: data.fromTick,
      rangeToTick: data.toTick,
      recordCount,
    };
  }

  const text = buildObservationJson(data);
  if (text.length > ANALYTICS_EXPORT_MAX_BYTES) {
    throw new ObservatoryError('This selection is too large to export. Choose a shorter history range.');
  }
  return {
    format: 'json',
    fileName: `${baseName}.json`,
    text,
    rangeFromTick: data.fromTick,
    rangeToTick: data.toTick,
    recordCount,
  };
}

export function analyticsBoundaryLabel(tick: number): string {
  const day = Math.floor(tick / TICKS_PER_DAY) + 1;
  const hour = Math.floor((tick % TICKS_PER_DAY) / TICKS_PER_HOUR);
  return `Day ${day}, ${String(hour).padStart(2, '0')}:00`;
}
