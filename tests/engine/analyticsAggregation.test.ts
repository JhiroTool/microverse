import { describe, expect, it } from 'vitest';

import type { AnalyticsSample, SpeciesMetricValues } from '@/domain/analytics/types';
import {
  aggregateDay,
  downsamplePoints,
  groupSamplesByDay,
} from '@/engine/analytics/aggregation';
import { makeMetrics } from '../helpers/analyticsFixtures';

function species(population: number, births: number): SpeciesMetricValues {
  return {
    category: 'vegetation',
    speciesId: 'grass',
    population,
    births,
    naturalDeaths: 1,
    predationDeaths: 0,
    introductions: 2,
    removals: 1,
    averageHealthPct: 80,
    totalBiomass: population,
    deadRecords: 0,
  };
}

function sample(tick: number, temperature: number, population: number, births: number): AnalyticsSample {
  return {
    id: tick + 1,
    worldId: 'world-a',
    segmentId: 'segment-a',
    tick,
    simulatedDay: 1,
    worldRevision: tick,
    capturedAt: 1000 + tick,
    metrics: makeMetrics({ tick, simulatedDay: 1, environmental: { temperatureC: temperature }, vegetation: { living: population } }),
    species: [species(population, births)],
  };
}

describe('daily metric aggregation', () => {
  it('groups samples by simulated day and keeps tick order', () => {
    const groups = groupSamplesByDay([
      sample(72, 15, 2, 0),
      sample(0, 10, 1, 1),
      sample(36, 20, 3, 2),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.samples.map((entry) => entry.tick)).toEqual([0, 36, 72]);
  });

  it('preserves min, max, mean, start and end without summing populations', () => {
    const aggregate = aggregateDay(
      'world-a',
      'segment-a',
      {
        simulatedDay: 1,
        samples: [sample(0, 10, 1, 1), sample(36, 20, 3, 2), sample(72, 15, 2, 0)],
      },
      5000,
    );

    expect(aggregate).not.toBeNull();
    expect(aggregate?.ranges.temperature).toMatchObject({
      min: 10,
      max: 20,
      mean: 15,
      start: 10,
      end: 15,
      count: 3,
    });
    expect(aggregate?.ranges.plantPopulation).toMatchObject({
      min: 1,
      max: 3,
      start: 1,
      end: 2,
      count: 3,
    });
    expect(aggregate?.ranges.plantPopulation?.mean).toBeCloseTo(2, 12);
    expect(aggregate?.metrics.vegetation.living).toBe(2);
    expect(aggregate?.startTick).toBe(0);
    expect(aggregate?.endTick).toBe(72);
    expect(aggregate?.sampleCount).toBe(3);
  });

  it('sums non-overlapping event counters and keeps population ranges', () => {
    const aggregate = aggregateDay(
      'world-a',
      'segment-a',
      {
        simulatedDay: 1,
        samples: [sample(0, 10, 1, 1), sample(36, 12, 4, 2), sample(72, 11, 2, 0)],
      },
      5000,
    );
    expect(aggregate?.species).toEqual([
      expect.objectContaining({
        category: 'vegetation',
        speciesId: 'grass',
        startPopulation: 1,
        endPopulation: 2,
        minPopulation: 1,
        maxPopulation: 4,
        births: 3,
        naturalDeaths: 3,
        introductions: 6,
        removals: 3,
      }),
    ]);
  });

  it('returns null for an empty group rather than fabricating a record', () => {
    expect(aggregateDay('world-a', 'segment-a', { simulatedDay: 1, samples: [] }, 1)).toBeNull();
  });
});

describe('chart downsampling', () => {
  const points = Array.from({ length: 100 }, (_, index) => ({
    tick: index,
    value: index === 40 ? 1000 : index === 70 ? -1000 : index,
  }));

  it('never returns more than the requested limit', () => {
    for (const limit of [2, 3, 4, 7, 25]) {
      expect(downsamplePoints(points, limit).length).toBeLessThanOrEqual(limit);
    }
  });

  it('retains first, last, global minimum and global maximum', () => {
    const result = downsamplePoints(points, 8);
    expect(result[0]).toMatchObject({ tick: 0 });
    expect(result[result.length - 1]).toMatchObject({ tick: 99 });
    expect(result.some((point) => point.tick === 40 && point.value === 1000)).toBe(true);
    expect(result.some((point) => point.tick === 70 && point.value === -1000)).toBe(true);
    expect(result.every((point) => Number.isFinite(point.value))).toBe(true);
  });

  it('returns all points when fewer than the limit and one point at limit one', () => {
    expect(downsamplePoints(points.slice(0, 4), 10)).toEqual(points.slice(0, 4));
    expect(downsamplePoints(points, 1)).toEqual([points[points.length - 1]]);
  });
});
