import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from '@/database/client';
import { toDatabaseError } from '@/database/errors';
import {
  ANALYTICS_DAILY_RETENTION_DAYS,
  ANALYTICS_RETENTION_DAYS,
  ANALYTICS_RULES_VERSION,
  ANALYTICS_SCHEMA_VERSION,
  type AnalyticsEvent,
  type AnalyticsEventCategory,
  type AnalyticsSample,
  type AnalyticsSampleDraft,
  type DailyAggregate,
  type HistorySegment,
  type MetricId,
  type OfflineEvolutionReport,
  type SpeciesSample,
} from '@/domain/analytics/types';
import { parseSpeciesMetric, parseWorldMetrics } from '@/domain/analytics/validation';
import type { OrganismSpeciesId } from '@/domain/organisms/types';
import type { VegetationSpeciesId } from '@/domain/vegetation/types';
import { TICKS_PER_DAY } from '@/domain/simulation/constants';
import { aggregateDay, groupSamplesByDay } from '@/engine/analytics/aggregation';
import { createLocalId } from '@/utils/random';

export type AnalyticsStorageUsage = {
  samples: number;
  speciesRows: number;
  dailyRows: number;
  events: number;
  segments: number;
  estimatedBytes: number;
};

export const AnalyticsErrorMessages = {
  read: 'Observation history could not be read from local storage.',
  write: 'Observation history could not be saved.',
} as const;

interface SegmentRow {
  id: string;
  world_id: string;
  start_tick: number;
  end_tick: number | null;
  reason: string;
  created_at: number;
  ended_at: number | null;
  is_active: number;
}

interface SampleRow {
  id: number;
  world_id: string;
  segment_id: string;
  tick: number;
  simulated_day: number;
  world_revision: number;
  metrics_json: string;
  created_at: number;
}

interface SpeciesRow {
  segment_id: string;
  tick: number;
  category: string;
  species_id: string;
  population: number;
  births: number;
  natural_deaths: number;
  predation_deaths: number;
  introductions: number;
  removals: number;
  average_health_pct: number | null;
  total_biomass: number;
  dead_records: number;
}

interface DailyRow {
  world_id: string;
  segment_id: string;
  simulated_day: number;
  start_tick: number;
  end_tick: number;
  sample_count: number;
  metrics_json: string;
  ranges_json: string;
  species_json: string;
  created_at: number;
}

interface EventRow {
  id: number;
  world_id: string;
  segment_id: string;
  tick: number;
  category: string;
  kind: string;
  species_id: string | null;
  count: number;
  x: number | null;
  y: number | null;
  detail: string | null;
  created_at: number;
}

interface OfflineReportRow {
  id: string;
  world_id: string;
  real_elapsed_ms: number;
  eligible_elapsed_ms: number;
  simulated_ticks: number;
  start_tick: number;
  end_tick: number;
  status: string;
  summary: string;
  created_at: number;
}

const SEGMENT_COLUMNS = `id, world_id, start_tick, end_tick, reason, created_at, ended_at, is_active`;
const SAMPLE_COLUMNS = `id, world_id, segment_id, tick, simulated_day, world_revision, metrics_json, created_at`;
const SPECIES_COLUMNS = `segment_id, tick, category, species_id, population, births,
  natural_deaths, predation_deaths, introductions, removals, average_health_pct,
  total_biomass, dead_records`;
const DAILY_COLUMNS = `world_id, segment_id, simulated_day, start_tick, end_tick,
  sample_count, metrics_json, ranges_json, species_json, created_at`;
const EVENT_COLUMNS = `id, world_id, segment_id, tick, category, kind, species_id,
  count, x, y, detail, created_at`;

const METRIC_COLUMNS: Record<MetricId, string> = {
  temperature: 'temperature_c',
  humidity: 'humidity_pct',
  sunlight: 'sunlight_pct',
  rainfall: 'rainfall_pct',
  waterCoverage: 'water_coverage_pct',
  waterLevel: 'mean_water_level',
  soilMoisture: 'mean_moisture',
  soilNutrients: 'mean_nutrients',
  organicMatter: 'total_organic',
  plantPopulation: 'plant_living',
  organismPopulation: 'organism_living',
  plantHealth: 'plant_health_pct',
  organismHealth: 'organism_health_pct',
  plantBiomass: 'plant_biomass',
  nectar: 'total_nectar',
  aquaticFood: 'total_aquatic_food',
  snowCoverage: "json_extract(metrics_json, '$.environmental.snowCoveragePct')",
  frozenWater: "json_extract(metrics_json, '$.environmental.frozenWaterCoveragePct')",
  liquidHabitat: "json_extract(metrics_json, '$.environmental.availableLiquidHabitatPct')",
};

function mapSegment(row: SegmentRow): HistorySegment {
  const reason =
    row.reason === 'snapshot_restore' ||
    row.reason === 'rules_change' ||
    row.reason === 'manual_reset'
      ? row.reason
      : 'initial';
  return {
    id: row.id,
    worldId: row.world_id,
    startTick: row.start_tick,
    endTick: row.end_tick,
    reason,
    createdAt: row.created_at,
    endedAt: row.ended_at,
    isActive: row.is_active === 1,
  };
}

function mapSpecies(row: SpeciesRow): SpeciesSample | null {
  const parsed = parseSpeciesMetric({
    category: row.category,
    speciesId: row.species_id,
    population: row.population,
    births: row.births,
    naturalDeaths: row.natural_deaths,
    predationDeaths: row.predation_deaths,
    introductions: row.introductions,
    removals: row.removals,
    averageHealthPct: row.average_health_pct,
    totalBiomass: row.total_biomass,
    deadRecords: row.dead_records,
  });
  if (!parsed) {
    return null;
  }
  return {
    ...parsed,
    segmentId: row.segment_id,
    tick: row.tick,
  };
}

function mapSample(row: SampleRow, species: SpeciesSample[]): AnalyticsSample | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.metrics_json);
  } catch {
    return null;
  }
  const metrics = parseWorldMetrics(parsed);
  if (!metrics) {
    return null;
  }
  return {
    id: row.id,
    worldId: row.world_id,
    segmentId: row.segment_id,
    tick: row.tick,
    simulatedDay: row.simulated_day,
    worldRevision: row.world_revision,
    capturedAt: row.created_at,
    metrics,
    species,
  };
}

function mapEvent(row: EventRow): AnalyticsEvent | null {
  const categories: AnalyticsEventCategory[] = [
    'biological',
    'environment',
    'user',
    'world',
    'offline',
  ];
  if (!categories.includes(row.category as AnalyticsEventCategory)) {
    return null;
  }
  return {
    id: row.id,
    worldId: row.world_id,
    segmentId: row.segment_id,
    tick: row.tick,
    category: row.category as AnalyticsEventCategory,
    kind: row.kind as AnalyticsEvent['kind'],
    speciesId: row.species_id,
    count: row.count,
    x: row.x,
    y: row.y,
    detail: row.detail,
    createdAt: row.created_at,
  };
}

function mapDaily(row: DailyRow): DailyAggregate | null {
  let metricsRaw: unknown;
  let rangesRaw: unknown;
  let speciesRaw: unknown;
  try {
    metricsRaw = JSON.parse(row.metrics_json);
    rangesRaw = JSON.parse(row.ranges_json);
    speciesRaw = JSON.parse(row.species_json);
  } catch {
    return null;
  }
  const metrics = parseWorldMetrics(metricsRaw);
  if (!metrics || typeof rangesRaw !== 'object' || rangesRaw === null) {
    return null;
  }
  const species: DailyAggregate['species'] = [];
  if (Array.isArray(speciesRaw)) {
    for (const entry of speciesRaw) {
      if (typeof entry !== 'object' || entry === null) {
        continue;
      }
      const record = entry as Record<string, unknown>;
      if (
        (record.category !== 'vegetation' && record.category !== 'organism') ||
        typeof record.speciesId !== 'string'
      ) {
        continue;
      }
      species.push({
        category: record.category,
        speciesId: record.speciesId as VegetationSpeciesId | OrganismSpeciesId,
        startPopulation: Number(record.startPopulation) || 0,
        endPopulation: Number(record.endPopulation) || 0,
        minPopulation: Number(record.minPopulation) || 0,
        maxPopulation: Number(record.maxPopulation) || 0,
        births: Number(record.births) || 0,
        naturalDeaths: Number(record.naturalDeaths) || 0,
        predationDeaths: Number(record.predationDeaths) || 0,
        introductions: Number(record.introductions) || 0,
        removals: Number(record.removals) || 0,
      });
    }
  }
  return {
    worldId: row.world_id,
    segmentId: row.segment_id,
    simulatedDay: row.simulated_day,
    startTick: row.start_tick,
    endTick: row.end_tick,
    sampleCount: row.sample_count,
    metrics,
    ranges: rangesRaw as DailyAggregate['ranges'],
    species,
    createdAt: row.created_at,
  };
}

function mapReport(row: OfflineReportRow): OfflineEvolutionReport {
  const status =
    row.status === 'completed' ||
    row.status === 'partial' ||
    row.status === 'interrupted'
      ? row.status
      : 'skipped';
  return {
    id: row.id,
    worldId: row.world_id,
    realElapsedMs: row.real_elapsed_ms,
    eligibleElapsedMs: row.eligible_elapsed_ms,
    simulatedTicks: row.simulated_ticks,
    startTick: row.start_tick,
    endTick: row.end_tick,
    status,
    summary: row.summary,
    createdAt: row.created_at,
  };
}

async function readActiveSegment(
  database: SQLiteDatabase,
  worldId: string,
): Promise<HistorySegment | null> {
  const row = await database.getFirstAsync<SegmentRow>(
    `SELECT ${SEGMENT_COLUMNS} FROM history_segments
     WHERE world_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1;`,
    [worldId],
  );
  return row ? mapSegment(row) : null;
}

export async function getActiveHistorySegment(worldId: string): Promise<HistorySegment | null> {
  try {
    const database = await getDatabase();
    return await readActiveSegment(database, worldId);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function listHistorySegments(worldId: string): Promise<HistorySegment[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<SegmentRow>(
      `SELECT ${SEGMENT_COLUMNS} FROM history_segments
       WHERE world_id = ? ORDER BY created_at DESC;`,
      [worldId],
    );
    return rows.map(mapSegment);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

async function endSegment(
  database: SQLiteDatabase,
  segmentId: string,
  requestedEndTick: number,
  now: number,
): Promise<void> {
  const observed = await database.getFirstAsync<{ tick: number | null }>(
    'SELECT MAX(tick) AS tick FROM analytics_samples WHERE segment_id = ?;',
    [segmentId],
  );
  const endTick = Math.max(requestedEndTick, observed?.tick ?? 0);
  await database.runAsync(
    `UPDATE history_segments
     SET is_active = 0, end_tick = MAX(start_tick, ?), ended_at = ?
     WHERE id = ? AND is_active = 1;`,
    [endTick, now, segmentId],
  );
}

export async function ensureHistorySegment(
  worldId: string,
  startTick: number,
  now: number,
): Promise<HistorySegment> {
  try {
    const database = await getDatabase();
    const active = await readActiveSegment(database, worldId);
    if (active && active.startTick <= startTick) {
      return active;
    }
    if (active) {
      await endSegment(database, active.id, startTick, now);
    }
    const id = createLocalId();
    await database.runAsync(
      `INSERT OR IGNORE INTO history_segments
       (id, world_id, start_tick, end_tick, reason, created_at, ended_at, is_active)
       VALUES (?, ?, ?, NULL, ?, ?, NULL, 1);`,
      [id, worldId, Math.max(0, Math.floor(startTick)), active ? 'snapshot_restore' : 'initial', now],
    );
    const created = await readActiveSegment(database, worldId);
    if (created) {
      return created;
    }
    throw new Error('History segment could not be created.');
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.write);
  }
}

/** Exposed for snapshot restoration, which already owns a transaction. */
export async function endHistorySegmentInTransaction(
  database: SQLiteDatabase,
  worldId: string,
  endTick: number,
  now: number,
): Promise<void> {
  const active = await readActiveSegment(database, worldId);
  if (active) {
    await endSegment(database, active.id, endTick, now);
  }
}

/** Exposed for snapshot restoration, which already owns a transaction. */
export async function startHistorySegmentInTransaction(
  database: SQLiteDatabase,
  worldId: string,
  startTick: number,
  now: number,
  reason: HistorySegment['reason'],
): Promise<string> {
  const active = await readActiveSegment(database, worldId);
  if (active) {
    await endSegment(database, active.id, startTick, now);
  }
  const id = createLocalId();
  await database.runAsync(
    `INSERT INTO history_segments
     (id, world_id, start_tick, end_tick, reason, created_at, ended_at, is_active)
     VALUES (?, ?, ?, NULL, ?, ?, NULL, 1);`,
    [id, worldId, Math.max(0, Math.floor(startTick)), reason, now],
  );
  return id;
}

/** Exposed for snapshot restoration, which already owns a transaction. */
export async function insertAnalyticsEventInTransaction(
  database: SQLiteDatabase,
  input: {
    worldId: string;
    segmentId: string;
    tick: number;
    category: AnalyticsEventCategory;
    kind: AnalyticsEvent['kind'];
    speciesId?: string | null;
    count?: number;
    x?: number | null;
    y?: number | null;
    detail?: string | null;
    createdAt: number;
  },
): Promise<void> {
  await database.runAsync(
    `INSERT INTO analytics_events
     (world_id, segment_id, tick, category, kind, species_id, count, x, y, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      input.worldId,
      input.segmentId,
      Math.max(0, Math.floor(input.tick)),
      input.category,
      input.kind,
      input.speciesId ?? null,
      Math.max(1, Math.floor(input.count ?? 1)),
      input.x ?? null,
      input.y ?? null,
      input.detail ?? null,
      input.createdAt,
    ],
  );
}

const SAMPLE_INSERT_COLUMNS = [
  'world_id',
  'segment_id',
  'tick',
  'simulated_day',
  'world_revision',
  'rules_version',
  'schema_version',
  'temperature_c',
  'humidity_pct',
  'sunlight_pct',
  'rainfall_pct',
  'water_coverage_pct',
  'mean_water_level',
  'mean_moisture',
  'mean_nutrients',
  'total_organic',
  'plant_living',
  'plant_dead',
  'plant_coverage_pct',
  'plant_species',
  'plant_health_pct',
  'plant_biomass',
  'mature_plants',
  'stressed_plants',
  'organism_living',
  'organism_species',
  'organism_health_pct',
  'organism_energy_pct',
  'organism_hunger_pct',
  'hungry_organisms',
  'stressed_organisms',
  'immature_organisms',
  'plant_richness',
  'organism_richness',
  'combined_richness',
  'shannon_plants',
  'shannon_organisms',
  'total_nectar',
  'total_aquatic_food',
  'aquatic_tiles',
  'flowering_plants',
  'metrics_json',
  'created_at',
] as const;

function sampleValues(
  worldId: string,
  segmentId: string,
  draft: AnalyticsSampleDraft,
  now: number,
): SQLiteBindValue[] {
  const metrics = draft.metrics;
  return [
    worldId,
    segmentId,
    draft.tick,
    draft.simulatedDay,
    draft.worldRevision,
    metrics.simulationRulesVersion,
    ANALYTICS_SCHEMA_VERSION,
    metrics.environmental.temperatureC,
    metrics.environmental.humidityPct,
    metrics.environmental.sunlightPct,
    metrics.environmental.rainfallPct,
    metrics.environmental.waterCoveragePct,
    metrics.environmental.meanWaterLevel,
    metrics.environmental.meanSoilMoisture,
    metrics.environmental.meanSoilNutrients,
    metrics.resources.totalOrganicMatter,
    metrics.vegetation.living,
    metrics.vegetation.deadRecords,
    metrics.vegetation.coveragePct,
    metrics.vegetation.speciesRichness,
    metrics.vegetation.averageHealthPct,
    metrics.vegetation.totalBiomass,
    metrics.vegetation.mature,
    metrics.vegetation.stressed,
    metrics.organisms.living,
    metrics.organisms.speciesRichness,
    metrics.organisms.averageHealthPct,
    metrics.organisms.averageEnergyPct,
    metrics.organisms.averageHungerPct,
    metrics.organisms.criticallyHungry,
    metrics.organisms.stressed,
    metrics.organisms.immature,
    metrics.vegetationSpeciesRichness,
    metrics.organismSpeciesRichness,
    metrics.combinedSpeciesRichness,
    metrics.shannonVegetation,
    metrics.shannonOrganisms,
    metrics.resources.totalNectar,
    metrics.resources.totalAquaticFood,
    metrics.resources.aquaticTiles,
    metrics.resources.floweringPlants,
    JSON.stringify(metrics),
    now,
  ];
}

async function insertDraft(
  database: SQLiteDatabase,
  worldId: string,
  segmentId: string,
  draft: AnalyticsSampleDraft,
  now: number,
): Promise<boolean> {
  const values = sampleValues(worldId, segmentId, draft, now);
  const inserted = await database.runAsync(
    `INSERT OR IGNORE INTO analytics_samples
     (${SAMPLE_INSERT_COLUMNS.join(', ')})
     VALUES (${SAMPLE_INSERT_COLUMNS.map(() => '?').join(', ')});`,
    values,
  );
  if (inserted.changes === 0) {
    return false;
  }

  for (const entry of draft.species) {
    await database.runAsync(
      `INSERT OR REPLACE INTO species_metric_samples
       (world_id, segment_id, tick, category, species_id, population, births,
        natural_deaths, predation_deaths, introductions, removals,
        average_health_pct, total_biomass, dead_records)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        worldId,
        segmentId,
        draft.tick,
        entry.category,
        entry.speciesId,
        entry.population,
        entry.births,
        entry.naturalDeaths,
        entry.predationDeaths,
        entry.introductions,
        entry.removals,
        entry.averageHealthPct,
        entry.totalBiomass,
        entry.deadRecords,
      ],
    );
  }

  for (const event of draft.events) {
    if (event.count <= 0) {
      continue;
    }
    await insertAnalyticsEventInTransaction(database, {
      worldId,
      segmentId,
      tick: draft.tick,
      category: event.category,
      kind: event.kind,
      speciesId: event.speciesId,
      count: event.count,
      x: event.x,
      y: event.y,
      detail: event.detail,
      createdAt: now,
    });
  }
  return true;
}

export async function saveAnalyticsSamples(
  worldId: string,
  drafts: readonly AnalyticsSampleDraft[],
  now = Date.now(),
): Promise<{ segmentId: string; inserted: number }> {
  if (drafts.length === 0) {
    throw new Error('No analytics samples were supplied.');
  }
  const sorted = [...drafts].sort((left, right) => left.tick - right.tick);
  const segment = await ensureHistorySegment(worldId, sorted[0]?.tick ?? 0, now);
  try {
    const database = await getDatabase();
    let inserted = 0;
    await database.withExclusiveTransactionAsync(async (transaction) => {
      for (const draft of sorted) {
        if (draft.tick < segment.startTick) {
          continue;
        }
        const saved = await insertDraft(transaction, worldId, segment.id, draft, now);
        if (saved) {
          inserted += 1;
        }
      }
    });
    return { segmentId: segment.id, inserted };
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.write);
  }
}

async function readSpeciesForSample(
  database: SQLiteDatabase,
  segmentId: string,
  tick: number,
): Promise<SpeciesSample[]> {
  const rows = await database.getAllAsync<SpeciesRow>(
    `SELECT ${SPECIES_COLUMNS} FROM species_metric_samples
     WHERE segment_id = ? AND tick = ? ORDER BY category, species_id;`,
    [segmentId, tick],
  );
  return rows.map(mapSpecies).filter((entry): entry is SpeciesSample => entry !== null);
}

export async function getLatestSample(worldId: string): Promise<AnalyticsSample | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<SampleRow>(
      `SELECT ${SAMPLE_COLUMNS} FROM analytics_samples
       WHERE world_id = ? ORDER BY tick DESC, id DESC LIMIT 1;`,
      [worldId],
    );
    if (!row) {
      return null;
    }
    return mapSample(row, await readSpeciesForSample(database, row.segment_id, row.tick));
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function getLatestSampleInSegment(
  worldId: string,
  segmentId: string,
): Promise<AnalyticsSample | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<SampleRow>(
      `SELECT ${SAMPLE_COLUMNS} FROM analytics_samples
       WHERE world_id = ? AND segment_id = ? ORDER BY tick DESC LIMIT 1;`,
      [worldId, segmentId],
    );
    if (!row) {
      return null;
    }
    return mapSample(row, await readSpeciesForSample(database, row.segment_id, row.tick));
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function listRecentSamples(
  worldId: string,
  segmentId: string,
  limit = 32,
): Promise<AnalyticsSample[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<SampleRow>(
      `SELECT ${SAMPLE_COLUMNS} FROM analytics_samples
       WHERE world_id = ? AND segment_id = ? ORDER BY tick DESC LIMIT ?;`,
      [worldId, segmentId, Math.max(1, Math.min(500, Math.floor(limit)))],
    );
    const samples: AnalyticsSample[] = [];
    for (const row of rows) {
      const sample = mapSample(
        row,
        await readSpeciesForSample(database, row.segment_id, row.tick),
      );
      if (sample) {
        samples.push(sample);
      }
    }
    return samples.sort((left, right) => left.tick - right.tick);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function listSamplesInRange(input: {
  worldId: string;
  segmentId: string;
  fromTick: number;
  toTick: number;
  limit?: number;
}): Promise<AnalyticsSample[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<SampleRow>(
      `SELECT ${SAMPLE_COLUMNS} FROM analytics_samples
       WHERE world_id = ? AND segment_id = ? AND tick >= ? AND tick <= ?
       ORDER BY tick ASC LIMIT ?;`,
      [
        input.worldId,
        input.segmentId,
        Math.max(0, input.fromTick),
        input.toTick,
        Math.max(1, Math.min(5000, Math.floor(input.limit ?? 5000))),
      ],
    );
    return rows
      .map((row) => mapSample(row, []))
      .filter((sample): sample is AnalyticsSample => sample !== null);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function listDailyInRange(input: {
  worldId: string;
  segmentId: string;
  fromDay: number;
  toDay: number;
  beforeDay: number;
}): Promise<DailyAggregate[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<DailyRow>(
      `SELECT ${DAILY_COLUMNS} FROM analytics_daily
       WHERE world_id = ? AND segment_id = ? AND simulated_day >= ?
         AND simulated_day <= ? AND simulated_day < ?
       ORDER BY simulated_day ASC;`,
      [
        input.worldId,
        input.segmentId,
        Math.max(1, input.fromDay),
        input.toDay,
        Math.max(1, input.beforeDay),
      ],
    );
    return rows
      .map(mapDaily)
      .filter((aggregate): aggregate is DailyAggregate => aggregate !== null);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function listSpeciesSamplesInRange(input: {
  worldId: string;
  segmentId: string;
  fromTick: number;
  toTick: number;
}): Promise<(SpeciesSample & { tick: number })[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<SpeciesRow & { tick: number }>(
      `SELECT ${SPECIES_COLUMNS} FROM species_metric_samples
       WHERE world_id = ? AND segment_id = ? AND tick >= ? AND tick <= ?
       ORDER BY tick ASC, category ASC, species_id ASC;`,
      [input.worldId, input.segmentId, input.fromTick, input.toTick],
    );
    return rows
      .map((row) => {
        const parsed = mapSpecies(row);
        return parsed ? { ...parsed, tick: row.tick } : null;
      })
      .filter((entry): entry is SpeciesSample & { tick: number } => entry !== null);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function getEarliestTick(
  worldId: string,
  segmentId: string,
): Promise<number | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<{ tick: number | null }>(
      `SELECT MIN(tick) AS tick FROM analytics_samples WHERE world_id = ? AND segment_id = ?;`,
      [worldId, segmentId],
    );
    return row?.tick ?? null;
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export interface SeriesQuery {
  worldId: string;
  segmentId: string;
  metric: MetricId;
  fromTick: number;
  toTick: number;
  /** Daily rows are used only for days older than this cutoff. */
  dailyBeforeDay: number;
}

export async function getMetricSeries(
  query: SeriesQuery,
): Promise<{ tick: number; day: number; value: number }[]> {
  const column = METRIC_COLUMNS[query.metric];
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<{
      tick: number;
      simulated_day: number;
      value: number | null;
    }>(
      `SELECT tick, simulated_day, ${column} AS value FROM analytics_samples
       WHERE world_id = ? AND segment_id = ? AND tick >= ? AND tick <= ?
       ORDER BY tick ASC;`,
      [query.worldId, query.segmentId, Math.max(0, query.fromTick), query.toTick],
    );
    const points = rows
      .filter((row) => row.value !== null && Number.isFinite(row.value))
      .map((row) => ({
        tick: row.tick,
        day: row.simulated_day,
        value: row.value as number,
      }));

    if (query.dailyBeforeDay > 1) {
      const daily = await database.getAllAsync<DailyRow>(
        `SELECT ${DAILY_COLUMNS} FROM analytics_daily
         WHERE world_id = ? AND segment_id = ? AND simulated_day < ? AND simulated_day >= ?
         ORDER BY simulated_day ASC;`,
        [
          query.worldId,
          query.segmentId,
          query.dailyBeforeDay,
          Math.max(1, Math.floor(query.fromTick / TICKS_PER_DAY) + 1),
        ],
      );
      for (const row of daily) {
        const aggregate = mapDaily(row);
        const range = aggregate?.ranges[query.metric];
        if (range && Number.isFinite(range.mean)) {
          points.push({ tick: row.end_tick, day: row.simulated_day, value: range.mean });
        }
      }
    }

    return points
      .filter((point) => point.tick >= query.fromTick && point.tick <= query.toTick)
      .sort((left, right) => left.tick - right.tick);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function getSpeciesSeries(input: {
  worldId: string;
  segmentId: string;
  speciesId: string;
  fromTick: number;
  toTick: number;
  dailyBeforeDay: number;
}): Promise<{ tick: number; day: number; value: number }[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<{
      tick: number;
      simulated_day: number;
      population: number;
    }>(
      `SELECT s.tick, a.simulated_day, s.population
       FROM species_metric_samples s
       JOIN analytics_samples a
         ON a.segment_id = s.segment_id AND a.tick = s.tick
       WHERE s.world_id = ? AND s.segment_id = ? AND s.species_id = ?
         AND s.tick >= ? AND s.tick <= ?
       ORDER BY s.tick ASC;`,
      [
        input.worldId,
        input.segmentId,
        input.speciesId,
        Math.max(0, input.fromTick),
        input.toTick,
      ],
    );
    const points = rows.map((row) => ({
      tick: row.tick,
      day: row.simulated_day,
      value: row.population,
    }));

    if (input.dailyBeforeDay > 1) {
      const daily = await database.getAllAsync<DailyRow>(
        `SELECT ${DAILY_COLUMNS} FROM analytics_daily
         WHERE world_id = ? AND segment_id = ? AND simulated_day < ?
         ORDER BY simulated_day ASC;`,
        [input.worldId, input.segmentId, input.dailyBeforeDay],
      );
      for (const row of daily) {
        const aggregate = mapDaily(row);
        const entry = aggregate?.species.find((item) => item.speciesId === input.speciesId);
        if (entry) {
          points.push({
            tick: row.end_tick,
            day: row.simulated_day,
            value: entry.endPopulation,
          });
        }
      }
    }

    return points
      .filter((point) => point.tick >= input.fromTick && point.tick <= input.toTick)
      .sort((left, right) => left.tick - right.tick);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function listAnalyticsEvents(
  worldId: string,
  segmentId: string,
  limit = 120,
  category?: AnalyticsEventCategory | 'all',
  speciesId?: string | null,
): Promise<AnalyticsEvent[]> {
  try {
    const database = await getDatabase();
    const clauses = ['world_id = ?', 'segment_id = ?'];
    const params: SQLiteBindValue[] = [worldId, segmentId];
    if (category && category !== 'all') {
      clauses.push('category = ?');
      params.push(category);
    }
    if (speciesId) {
      clauses.push('species_id = ?');
      params.push(speciesId);
    }
    params.push(Math.max(1, Math.min(500, Math.floor(limit))));
    const rows = await database.getAllAsync<EventRow>(
      `SELECT ${EVENT_COLUMNS} FROM analytics_events
       WHERE ${clauses.join(' AND ')} ORDER BY tick DESC, id DESC LIMIT ?;`,
      params,
    );
    return rows.map(mapEvent).filter((event): event is AnalyticsEvent => event !== null);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function recordAnalyticsEvent(input: {
  worldId: string;
  tick: number;
  category: AnalyticsEventCategory;
  kind: AnalyticsEvent['kind'];
  speciesId?: string | null;
  count?: number;
  x?: number | null;
  y?: number | null;
  detail?: string | null;
}): Promise<void> {
  try {
    const segment = await getActiveHistorySegment(input.worldId);
    if (!segment) {
      return;
    }
    const database = await getDatabase();
    await insertAnalyticsEventInTransaction(database, {
      ...input,
      segmentId: segment.id,
      createdAt: Date.now(),
    });
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.write);
  }
}

async function upsertDaily(
  database: SQLiteDatabase,
  aggregate: DailyAggregate,
): Promise<void> {
  await database.runAsync(
    `INSERT INTO analytics_daily
     (world_id, segment_id, simulated_day, start_tick, end_tick, sample_count,
      metrics_json, ranges_json, species_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(segment_id, simulated_day) DO UPDATE SET
       start_tick = MIN(start_tick, excluded.start_tick),
       end_tick = MAX(end_tick, excluded.end_tick),
       sample_count = MAX(sample_count, excluded.sample_count),
       metrics_json = excluded.metrics_json,
       ranges_json = excluded.ranges_json,
       species_json = excluded.species_json,
       created_at = excluded.created_at;`,
    [
      aggregate.worldId,
      aggregate.segmentId,
      aggregate.simulatedDay,
      aggregate.startTick,
      aggregate.endTick,
      aggregate.sampleCount,
      JSON.stringify(aggregate.metrics),
      JSON.stringify(aggregate.ranges),
      JSON.stringify(aggregate.species),
      aggregate.createdAt,
    ],
  );
}

export async function applyAnalyticsRetention(
  worldId: string,
  currentTick: number,
  now = Date.now(),
): Promise<{ aggregatedDays: number; deletedSamples: number; deletedDaily: number }> {
  // Archive only whole simulated days. A mid-day cutoff would aggregate part
  // of a day, then delete the rest of it later and lose the earlier extremes.
  const retentionStart = Math.max(
    0,
    currentTick - ANALYTICS_RETENTION_DAYS * TICKS_PER_DAY,
  );
  const cutoffTick = Math.max(
    0,
    Math.floor(retentionStart / TICKS_PER_DAY) * TICKS_PER_DAY,
  );
  const currentDay = Math.floor(Math.max(0, currentTick) / TICKS_PER_DAY) + 1;
  const dailyCutoffDay = currentDay - ANALYTICS_DAILY_RETENTION_DAYS;
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<SampleRow>(
      `SELECT ${SAMPLE_COLUMNS} FROM analytics_samples
       WHERE world_id = ? AND tick < ? ORDER BY segment_id, simulated_day, tick;`,
      [worldId, cutoffTick],
    );
    const samples: AnalyticsSample[] = [];
    for (const row of rows) {
      const sample = mapSample(
        row,
        await readSpeciesForSample(database, row.segment_id, row.tick),
      );
      if (sample) {
        samples.push(sample);
      }
    }

    const bySegment = new Map<string, AnalyticsSample[]>();
    for (const sample of samples) {
      const list = bySegment.get(sample.segmentId);
      if (list) {
        list.push(sample);
      } else {
        bySegment.set(sample.segmentId, [sample]);
      }
    }

    let aggregatedDays = 0;
    await database.withExclusiveTransactionAsync(async (transaction) => {
      for (const [segmentId, segmentSamples] of bySegment) {
        for (const group of groupSamplesByDay(segmentSamples)) {
          const aggregate = aggregateDay(worldId, segmentId, group, now);
          if (aggregate) {
            await upsertDaily(transaction, aggregate);
            aggregatedDays += 1;
          }
        }
      }
      if (cutoffTick > 0) {
        await transaction.runAsync(
          'DELETE FROM species_metric_samples WHERE world_id = ? AND tick < ?;',
          [worldId, cutoffTick],
        );
        await transaction.runAsync(
          'DELETE FROM analytics_samples WHERE world_id = ? AND tick < ?;',
          [worldId, cutoffTick],
        );
      }
      const eventCutoff = Math.max(0, currentTick - ANALYTICS_DAILY_RETENTION_DAYS * TICKS_PER_DAY);
      await transaction.runAsync(
        'DELETE FROM analytics_events WHERE world_id = ? AND tick < ?;',
        [worldId, eventCutoff],
      );
    });

    let deletedDaily = 0;
    if (dailyCutoffDay > 1) {
      const outcome = await database.runAsync(
        'DELETE FROM analytics_daily WHERE world_id = ? AND simulated_day < ?;',
        [worldId, dailyCutoffDay],
      );
      deletedDaily = outcome.changes;
    }
    return { aggregatedDays, deletedSamples: rows.length, deletedDaily };
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.write);
  }
}

export async function getAnalyticsUsage(worldId: string): Promise<AnalyticsStorageUsage> {
  try {
    const database = await getDatabase();
    const count = async (sql: string) => {
      const row = await database.getFirstAsync<{ count: number }>(sql, [worldId]);
      return row?.count ?? 0;
    };
    const samples = await count('SELECT COUNT(*) AS count FROM analytics_samples WHERE world_id = ?;');
    const speciesRows = await count(
      'SELECT COUNT(*) AS count FROM species_metric_samples WHERE world_id = ?;',
    );
    const dailyRows = await count(
      'SELECT COUNT(*) AS count FROM analytics_daily WHERE world_id = ?;',
    );
    const events = await count(
      'SELECT COUNT(*) AS count FROM analytics_events WHERE world_id = ?;',
    );
    const segments = await count(
      'SELECT COUNT(*) AS count FROM history_segments WHERE world_id = ?;',
    );
    const dailyBytes = await database.getFirstAsync<{ bytes: number | null }>(
      `SELECT SUM(LENGTH(metrics_json) + LENGTH(ranges_json) + LENGTH(species_json)) AS bytes
       FROM analytics_daily WHERE world_id = ?;`,
      [worldId],
    );
    return {
      samples,
      speciesRows,
      dailyRows,
      events,
      segments,
      // Estimated row overheads; values are labelled as estimates in the UI.
      estimatedBytes:
        (samples + speciesRows) * 260 +
        events * 140 +
        (dailyBytes?.bytes ?? 0) +
        segments * 120,
    };
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function clearWorldAnalytics(worldId: string): Promise<number> {
  try {
    const database = await getDatabase();
    const outcome = await database.runAsync('DELETE FROM history_segments WHERE world_id = ?;', [
      worldId,
    ]);
    return outcome.changes;
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.write);
  }
}

export async function clearAllAnalytics(): Promise<number> {
  try {
    const database = await getDatabase();
    const outcome = await database.runAsync('DELETE FROM history_segments;');
    return outcome.changes;
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.write);
  }
}

export async function clearArchivedAnalytics(worldId: string): Promise<number> {
  try {
    const database = await getDatabase();
    const outcome = await database.runAsync(
      'DELETE FROM history_segments WHERE world_id = ? AND is_active = 0;',
      [worldId],
    );
    return outcome.changes;
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.write);
  }
}

export async function countAnalyticsHistoryWorlds(): Promise<number> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<{ count: number }>(
      'SELECT COUNT(DISTINCT world_id) AS count FROM history_segments;',
    );
    return row?.count ?? 0;
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

export async function recordOfflineEvolutionReport(
  report: Omit<OfflineEvolutionReport, 'id' | 'createdAt'> & { createdAt?: number },
): Promise<OfflineEvolutionReport> {
  const id = createLocalId();
  const createdAt = report.createdAt ?? Date.now();
  try {
    const database = await getDatabase();
    await database.runAsync(
      `INSERT INTO offline_evolution_reports
       (id, world_id, real_elapsed_ms, eligible_elapsed_ms, simulated_ticks,
        start_tick, end_tick, status, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        id,
        report.worldId,
        Math.max(0, Math.floor(report.realElapsedMs)),
        Math.max(0, Math.floor(report.eligibleElapsedMs)),
        Math.max(0, Math.floor(report.simulatedTicks)),
        Math.max(0, Math.floor(report.startTick)),
        Math.max(0, Math.floor(report.endTick)),
        report.status,
        report.summary,
        createdAt,
      ],
    );
    await database.runAsync(
      `DELETE FROM offline_evolution_reports
       WHERE world_id = ? AND id NOT IN (
         SELECT id FROM offline_evolution_reports
         WHERE world_id = ? ORDER BY created_at DESC LIMIT 20
       );`,
      [report.worldId, report.worldId],
    );
    await recordAnalyticsEvent({
      worldId: report.worldId,
      tick: report.endTick,
      category: 'offline',
      kind:
        report.status === 'completed'
          ? 'offline_completed'
          : report.status === 'interrupted' || report.status === 'partial'
            ? 'offline_interrupted'
            : 'offline_skipped',
      detail: report.summary,
    });
    return {
      id,
      worldId: report.worldId,
      realElapsedMs: report.realElapsedMs,
      eligibleElapsedMs: report.eligibleElapsedMs,
      simulatedTicks: report.simulatedTicks,
      startTick: report.startTick,
      endTick: report.endTick,
      status: report.status,
      summary: report.summary,
      createdAt,
    };
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.write);
  }
}

export async function listOfflineEvolutionReports(
  worldId: string,
  limit = 20,
): Promise<OfflineEvolutionReport[]> {
  try {
    const database = await getDatabase();
    const rows = await database.getAllAsync<OfflineReportRow>(
      `SELECT id, world_id, real_elapsed_ms, eligible_elapsed_ms, simulated_ticks,
              start_tick, end_tick, status, summary, created_at
       FROM offline_evolution_reports WHERE world_id = ?
       ORDER BY created_at DESC LIMIT ?;`,
      [worldId, Math.max(1, Math.min(50, Math.floor(limit)))],
    );
    return rows.map(mapReport);
  } catch (error) {
    throw toDatabaseError(error, AnalyticsErrorMessages.read);
  }
}

/** Test/import helper; verifies the stored metric/schema versions. */
export function analyticsSchemaSummary(): {
  schema: number;
  rules: number;
  sampleIntervalTicks: number;
} {
  return {
    schema: ANALYTICS_SCHEMA_VERSION,
    rules: ANALYTICS_RULES_VERSION,
    sampleIntervalTicks: 36,
  };
}
