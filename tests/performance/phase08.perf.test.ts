import { describe, expect, it, vi } from 'vitest';

import { ANALYTICS_SAMPLE_INTERVAL_TICKS, type AnalyticsSampleDraft } from '@/domain/analytics/types';
import { runMigrations } from '@/database/migrations';
import {
  getAnalyticsUsage,
  getActiveHistorySegment,
  getMetricSeries,
  saveAnalyticsSamples,
} from '@/database/repositories/analyticsRepository';
import { computeWorldMetrics } from '@/engine/analytics/metrics';
import { downsamplePoints } from '@/engine/analytics/aggregation';
import { TICKS_PER_DAY } from '@/domain/simulation/constants';
import { createTerrainGrid } from '@/domain/terrain/grid';
import { createEmptyVegetation } from '@/domain/vegetation/types';
import { createEmptyOrganisms } from '@/domain/organisms/types';
import { makeSimulation, makeMetrics, plant } from '../helpers/analyticsFixtures';
import { createTestDatabase, WORLD_INSERT, type TestDatabase } from '../helpers/sqlite';

let database: TestDatabase;
vi.mock('@/database/client', () => ({
  getDatabase: async () => database,
}));

function makeLargeWorld() {
  const grid = createTerrainGrid(64, 64);
  grid.moisture.fill(120);
  grid.fertility.fill(100);
  const vegetation = createEmptyVegetation(64, 64);
  vegetation.initialized = true;
  vegetation.entities = Array.from({ length: 400 }, (_, index) =>
    plant(index % 2 === 0 ? 'grass' : 'wildflower', {
      id: index + 1,
      x: index % 64,
      y: Math.floor(index / 64),
      birthTick: index,
    }),
  );
  const organisms = createEmptyOrganisms(64, 64);
  organisms.initialized = true;
  return { grid, simulation: makeSimulation(36), vegetation, organisms };
}

function draft(tick: number): AnalyticsSampleDraft {
  return {
    tick,
    simulatedDay: Math.floor(tick / TICKS_PER_DAY) + 1,
    worldRevision: tick + 1,
    metrics: makeMetrics({ tick, simulatedDay: Math.floor(tick / TICKS_PER_DAY) + 1 }),
    species: [
      {
        category: 'vegetation',
        speciesId: 'grass',
        population: 10,
        births: 1,
        naturalDeaths: 0,
        predationDeaths: 0,
        introductions: 0,
        removals: 0,
        averageHealthPct: 80,
        totalBiomass: 10,
        deadRecords: 0,
      },
    ],
    events: [{ kind: 'plant_birth', category: 'biological', count: 1, speciesId: 'grass' }],
  };
}

describe('phase 08 analytics workload measurements', () => {
  it('measures metric collection, persistence, query and downsampling on a 64 x 64 world', async () => {
    const world = makeLargeWorld();
    const metricStart = performance.now();
    for (let index = 0; index < 50; index += 1) {
      computeWorldMetrics(world.grid, world.simulation, world.vegetation, world.organisms);
    }
    const metricMs = performance.now() - metricStart;
    const oneMetrics = computeWorldMetrics(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    );
    expect(oneMetrics.vegetation.living).toBe(400);

    database = createTestDatabase();
    await runMigrations(database as never);
    await database.runAsync(WORLD_INSERT, ['world-perf', 'Perf world']);
    const samples = Array.from(
      { length: 120 },
      (_, index) => draft(36 + index * ANALYTICS_SAMPLE_INTERVAL_TICKS),
    );
    const saveStart = performance.now();
    const saved = await saveAnalyticsSamples('world-perf', samples, 1000);
    const saveMs = performance.now() - saveStart;
    expect(saved.inserted).toBe(120);

    const segment = await getActiveHistorySegment('world-perf');
    const queryStart = performance.now();
    const points = await getMetricSeries({
      worldId: 'world-perf',
      segmentId: segment?.id as string,
      metric: 'temperature',
      fromTick: 0,
      toTick: 36 + 120 * ANALYTICS_SAMPLE_INTERVAL_TICKS,
      dailyBeforeDay: 1,
    });
    const queryMs = performance.now() - queryStart;
    expect(points).toHaveLength(120);

    const dense = Array.from({ length: 5000 }, (_, index) => ({
      tick: index,
      day: Math.floor(index / 4) + 1,
      value: Math.sin(index / 20) * 100,
    }));
    const downsampleStart = performance.now();
    const reduced = downsamplePoints(dense, 90);
    const downsampleMs = performance.now() - downsampleStart;
    expect(reduced.length).toBeLessThanOrEqual(90);

    const usage = await getAnalyticsUsage('world-perf');
    const report = {
      metricCollectionMsPer1000Tiles: Number(((metricMs / 50 / 4096) * 1000).toFixed(3)),
      metricCollectionMsPerCall64x64: Number((metricMs / 50).toFixed(3)),
      persist120SamplesMs: Number(saveMs.toFixed(2)),
      query120SamplesMs: Number(queryMs.toFixed(2)),
      downsample5000To90Ms: Number(downsampleMs.toFixed(3)),
      estimatedBytesFor120Samples: usage.estimatedBytes,
      samples: usage.samples,
      speciesRows: usage.speciesRows,
    };
    console.info(JSON.stringify(report));
    expect(Number.isFinite(metricMs)).toBe(true);
    expect(usage.samples).toBe(120);
    database.raw.close();
  });
});
