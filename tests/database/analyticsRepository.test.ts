import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AnalyticsSampleDraft } from '@/domain/analytics/types';
import { runMigrations } from '@/database/migrations';
import {
  applyAnalyticsRetention,
  clearArchivedAnalytics,
  clearWorldAnalytics,
  endHistorySegmentInTransaction,
  ensureHistorySegment,
  getActiveHistorySegment,
  getAnalyticsUsage,
  getEarliestTick,
  getLatestSampleInSegment,
  getMetricSeries,
  listAnalyticsEvents,
  listHistorySegments,
  listSamplesInRange,
  saveAnalyticsSamples,
  startHistorySegmentInTransaction,
} from '@/database/repositories/analyticsRepository';
import { makeMetrics } from '../helpers/analyticsFixtures';
import { createTestDatabase, WORLD_INSERT, type TestDatabase } from '../helpers/sqlite';

let database: TestDatabase;

vi.mock('@/database/client', () => ({
  getDatabase: async () => database,
}));

function draft(tick: number, living = 10): AnalyticsSampleDraft {
  return {
    tick,
    simulatedDay: Math.floor(tick / 144) + 1,
    worldRevision: tick + 1,
    metrics: makeMetrics({
      tick,
      simulatedDay: Math.floor(tick / 144) + 1,
      vegetation: { living },
    }),
    species: [
      {
        category: 'vegetation',
        speciesId: 'grass',
        population: living,
        births: 1,
        naturalDeaths: 0,
        predationDeaths: 0,
        introductions: 0,
        removals: 0,
        averageHealthPct: 80,
        totalBiomass: living,
        deadRecords: 0,
      },
    ],
    events: [
      {
        kind: 'plant_birth',
        category: 'biological',
        count: 1,
        speciesId: 'grass',
      },
    ],
  };
}

async function seedWorld(id: string) {
  await database.runAsync(WORLD_INSERT, [id, `World ${id}`]);
}

beforeEach(async () => {
  database = createTestDatabase();
  await runMigrations(database as never);
  await seedWorld('world-a');
  await seedWorld('world-b');
});

afterEach(() => {
  database.raw.close();
});

describe('analytics repository', () => {
  it('persists batched samples, species rows and events exactly once', async () => {
    const first = await saveAnalyticsSamples('world-a', [draft(36), draft(72)], 1000);
    expect(first.inserted).toBe(2);
    const duplicate = await saveAnalyticsSamples('world-a', [draft(72)], 1001);
    expect(duplicate.inserted).toBe(0);

    const segment = await getActiveHistorySegment('world-a');
    expect(segment).toMatchObject({ startTick: 36, isActive: true, reason: 'initial' });
    const usage = await getAnalyticsUsage('world-a');
    expect(usage.samples).toBe(2);
    expect(usage.speciesRows).toBe(2);
    expect(usage.events).toBe(2);
    expect(usage.segments).toBe(1);

    const points = await getMetricSeries({
      worldId: 'world-a',
      segmentId: segment?.id as string,
      metric: 'plantPopulation',
      fromTick: 0,
      toTick: 100,
      dailyBeforeDay: 1,
    });
    expect(points.map((point) => point.value)).toEqual([10, 10]);
    expect(await getEarliestTick('world-a', segment?.id as string)).toBe(36);
  });

  it('isolates all history queries by world and segment', async () => {
    await saveAnalyticsSamples('world-a', [draft(36), draft(72)], 1000);
    await saveAnalyticsSamples('world-b', [draft(36, 3)], 1000);
    const segments = await listHistorySegments('world-a');
    const segment = segments[0];
    expect(segment).toBeDefined();

    const points = await getMetricSeries({
      worldId: 'world-b',
      segmentId: segment?.id as string,
      metric: 'plantPopulation',
      fromTick: 0,
      toTick: 200,
      dailyBeforeDay: 1,
    });
    expect(points).toEqual([]);

    const events = await listAnalyticsEvents('world-a', segment?.id as string);
    expect(events).toHaveLength(2);
    expect(events.every((event) => event.worldId === 'world-a')).toBe(true);
    const filtered = await listAnalyticsEvents('world-a', segment?.id as string, 20, 'user');
    expect(filtered).toEqual([]);
  });

  it('starts a new active segment after restoration and retains the archived one', async () => {
    await saveAnalyticsSamples('world-a', [draft(36), draft(72)], 1000);
    const initial = await getActiveHistorySegment('world-a');
    expect(initial).not.toBeNull();

    await endHistorySegmentInTransaction(database as never, 'world-a', 72, 2000);
    const restoredId = await startHistorySegmentInTransaction(
      database as never,
      'world-a',
      36,
      2000,
      'snapshot_restore',
    );
    await saveAnalyticsSamples('world-a', [draft(36, 4)], 2001);

    const segments = await listHistorySegments('world-a');
    expect(segments).toHaveLength(2);
    expect(segments.filter((segment) => segment.isActive)).toHaveLength(1);
    expect(segments.find((segment) => segment.id === initial?.id)?.endTick).toBe(72);
    expect(segments.find((segment) => segment.id === restoredId)).toMatchObject({
      startTick: 36,
      reason: 'snapshot_restore',
      isActive: true,
    });

    const restoredLatest = await getLatestSampleInSegment('world-a', restoredId);
    expect(restoredLatest?.tick).toBe(36);
    expect(restoredLatest?.metrics.vegetation.living).toBe(4);
    const restoredSamples = await listSamplesInRange({
      worldId: 'world-a',
      segmentId: restoredId,
      fromTick: 0,
      toTick: 100,
    });
    expect(restoredSamples).toHaveLength(1);

    await clearArchivedAnalytics('world-a');
    const remaining = await listHistorySegments('world-a');
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.id).toBe(restoredId);
    expect(remaining[0]?.isActive).toBe(true);
  });

  it('aggregates old samples into daily records and applies bounded retention', async () => {
    const oldTick = 36;
    const recentTick = 32 * 144;
    await saveAnalyticsSamples('world-a', [draft(oldTick), draft(recentTick)], 1000);

    const result = await applyAnalyticsRetention('world-a', recentTick, 2000);
    expect(result.deletedSamples).toBe(1);
    expect(result.aggregatedDays).toBe(1);
    expect(result.deletedDaily).toBe(0);

    const usage = await getAnalyticsUsage('world-a');
    expect(usage.samples).toBe(1);
    expect(usage.dailyRows).toBe(1);
    const daily = await database.getFirstAsync<{ simulated_day: number; sample_count: number }>(
      'SELECT simulated_day, sample_count FROM analytics_daily WHERE world_id = ?;',
      ['world-a'],
    );
    expect(daily).toMatchObject({ simulated_day: 1, sample_count: 1 });

    const segment = await getActiveHistorySegment('world-a');
    const points = await getMetricSeries({
      worldId: 'world-a',
      segmentId: segment?.id as string,
      metric: 'plantPopulation',
      fromTick: 0,
      toTick: recentTick,
      dailyBeforeDay: 31,
    });
    expect(points.map((point) => point.value)).toEqual([10, 10]);
  });

  it('archives only complete simulated days so daily extrema are not lost', async () => {
    await saveAnalyticsSamples(
      'world-a',
      [0, 36, 72, 108, 144, 180].map((tick) => draft(tick)),
      1000,
    );
    const result = await applyAnalyticsRetention('world-a', 31 * 144, 2000);
    expect(result.deletedSamples).toBe(4);
    expect(result.aggregatedDays).toBe(1);

    const daily = await database.getFirstAsync<{ simulated_day: number; sample_count: number; start_tick: number; end_tick: number }>(
      'SELECT simulated_day, sample_count, start_tick, end_tick FROM analytics_daily WHERE world_id = ?;',
      ['world-a'],
    );
    expect(daily).toMatchObject({
      simulated_day: 1,
      sample_count: 4,
      start_tick: 0,
      end_tick: 108,
    });
    const usage = await getAnalyticsUsage('world-a');
    expect(usage.samples).toBe(2);
  });

  it('clears only observation history, leaving the world and snapshots untouched', async () => {
    await saveAnalyticsSamples('world-a', [draft(36), draft(72)], 1000);
    const snapshotsBefore = await database.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM world_snapshots;',
    );
    await clearWorldAnalytics('world-a');
    const usage = await getAnalyticsUsage('world-a');
    expect(usage.samples).toBe(0);
    expect(usage.segments).toBe(0);
    expect(usage.events).toBe(0);

    const world = await database.getFirstAsync<{ id: string; lifecycle_status: string }>(
      'SELECT id, lifecycle_status FROM worlds WHERE id = ?;',
      ['world-a'],
    );
    expect(world).toMatchObject({ id: 'world-a', lifecycle_status: 'ready' });
    const snapshotsAfter = await database.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM world_snapshots;',
    );
    expect(snapshotsAfter?.count).toBe(snapshotsBefore?.count);

    await expect(ensureHistorySegment('world-a', 36, 3000)).resolves.toMatchObject({
      startTick: 36,
      isActive: true,
    });
  });

  it('rejects empty batches instead of creating a segment with no data', async () => {
    await expect(saveAnalyticsSamples('world-a', [], 1000)).rejects.toThrow();
    expect(await listHistorySegments('world-a')).toEqual([]);
  });
});
